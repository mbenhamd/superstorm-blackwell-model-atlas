import type { Lesson } from "../types"
import type { CaseStudy } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"
import { bars, cell, lanes, matrix, python, ref, time } from "../ateliers/hardware-visuals"

const cuda = ref("ACA-EXEC-CUDA-HIERARCHY", "Guide CUDA 12.8.1, §2.2–2.3 et §4.1–4.2. Placement des blocs, formation des warps et ressources par multiprocesseur.")
const norm = ref("ACA-EXEC-VLLM-RESIDUAL-NORM", "vLLM v0.34.0, fused_add_rms_norm_kernel, lignes 176–216. Somme résiduelle, réduction, barrière et relecture.")
const layer = ref("ACA-EXEC-VLLM-ATTN-LAYER", "vLLM v0.34.0, Attention et unified_attention_with_output, lignes 372–442 et 802–829.")
const selector = ref("ACA-EXEC-VLLM-ATTN-SELECTOR", "vLLM v0.34.0, AttentionSelectorConfig et get_attn_backend, lignes 25–43, 109–139 et 194–228.")
const platform = ref("ACA-EXEC-VLLM-CUDA-DISPATCH", "vLLM v0.34.0, priorités CUDA et validation d’un backend automatique ou explicite, lignes 153–178 et 430–526.")
const flash = ref("V034-FA", "vLLM v0.34.0, FlashAttentionBackend, lignes 286–325, 424–505 et 1290–1313. Types, pages du cache et disposition mémoire.")
const sRadix = ref("ACA-EXEC-SGLANG-ATTN-LAYER", "SGLang v1.0.0, RadixAttention.forward, lignes 181–196. Appel du backend dans le chemin ordinaire.")
const sHybrid = ref("ACA-EXEC-SGLANG-HYBRID-DISPATCH", "SGLang v1.0.0, HybridAttnBackend, lignes 66–91 et 202–228. Choix selon la phase et cas de vérification spéculative.")
const sFlash = ref("ACA-EXEC-SGLANG-FLASHINFER-DECODE", "SGLang v1.0.0, FlashInferAttnBackend.forward_decode, lignes 1718–1775. Stockage KV conditionnel puis appel de decode_wrapper.forward.")
const sTriton = ref("ACA-EXEC-SGLANG-TRITON-DECODE", "SGLang v1.0.0, TritonAttnBackend, lignes 208–233 et 2644–2665. Fonction de décodage, indices KV et partitions.")
const sKernel = ref("ACA-EXEC-SGLANG-TRITON-GRID", "SGLang v1.0.0, decode_attention_fwd_normal et ses deux grilles de programmes, lignes 448–474, 1045–1047 et 1073–1124.")
const systems = ref("ACA-EXEC-NSIGHT-SYSTEMS", "NVIDIA Nsight Systems 2024.6, CLI Stats Command Switch Options et rapports cuda_api_trace et cuda_gpu_trace. Entrée SQLite, identifiants de corrélation et flux.")
const compute = ref("ACA-EXEC-NSIGHT-COMPUTE", "NVIDIA Nsight Compute 2024.3, Memory Chart et Memory Workload Analysis. Compteurs par niveau mémoire et limites d’interprétation.")

export const lessons: Lesson[] = [
  {
    id: "hierarchie-cuda", chapter: "materiel", title: "De la grille CUDA aux fils d’un warp",
    question: "Quel fil traite la valeur 999 et où se trouve cette valeur pendant le calcul ?",
    definition: "Au lancement d’un noyau CUDA, le programme décrit une grille de blocs et le nombre de fils d’exécution par bloc. Le GPU attribue chaque bloc à un multiprocesseur de calcul (SM, Streaming Multiprocessor). Sur ce SM, les fils d’un bloc forment des groupes de 32, les warps. Le bloc délimite aussi la coopération par mémoire partagée et par barrière.",
    steps: [
      { label: "Découper le vecteur", detail: "En une dimension, pour un élément par fil, i = blockIdx.x × blockDim.x + threadIdx.x. Le nombre de blocs est le quotient de N par la taille du bloc, arrondi au supérieur. La condition i < N protège les accès à la fin du vecteur.", lesson: "noyau-gpu" },
      { label: "Localiser le fil", detail: "Dans un bloc unidimensionnel, le quotient entier de threadIdx.x par 32 donne le numéro du warp dans le bloc. Le reste donne le rang du fil dans ce warp. Le programme peut ainsi retrouver l’élément même si les blocs s’exécutent dans un autre ordre." },
      { label: "Suivre les octets", detail: "Pour 32 éléments BF16 contigus, les 32 fils d’un warp complet demandent ensemble 64 octets utiles à une lecture. Les données globales peuvent venir des caches ou de la mémoire HBM. Un registre conserve une valeur privée du fil. Une tuile explicitement placée en mémoire partagée peut être relue par les autres fils du bloc après synchronisation.", lesson: "hbm" },
    ],
    example: "Avec 1 000 valeurs et des blocs de 128 fils, i = 999 appartient au bloc 7, au fil 103, donc au warp 3, rang 7. Le fil suivant obtient 1 000 et saute la lecture. Tous les numéros commencent à zéro.",
    caveat: "La grille ne désigne aucun SM particulier. Plusieurs blocs peuvent résider sur un même SM si les registres, la mémoire partagée et les limites matérielles le permettent. La part de fils utiles dans ce calcul ne mesure ni les warps résidents ni la bande passante atteinte.",
    related: ["noyau-gpu", "hbm", "fusion-noyaux"], aliases: ["CUDA", "warp", "thread block", "streaming multiprocessor", "grille", "mémoire partagée"], sources: [cuda, norm],
  },
  {
    id: "fusion-noyaux", chapter: "materiel", title: "Fusion de noyaux et trafic mémoire",
    question: "Que gagne-t-on en calculant une somme résiduelle et son consommateur dans un même noyau ?",
    definition: "La fusion réunit plusieurs opérations dans un lancement. Quand un fil produit une valeur puis la consomme sur place, il peut conserver cette valeur dans un registre. Le programme économise alors l’écriture d’un intermédiaire en mémoire globale et sa relecture. Le gain dépend des sorties dont les couches suivantes ont besoin.",
    steps: [
      { label: "Dessiner les dépendances", detail: "Pour chaque composante i, poser zᵢ = xᵢ + rᵢ, puis yᵢ = zᵢ × gᵢ. Ici g est un vecteur. Le premier noyau lit x et r et écrit z. Le second lit z et g et écrit y. L’unique consommateur de z se trouve dans ce second noyau." },
      { label: "Compter les accès", detail: "Avec des vecteurs BF16 (2 octets par composante), le programme séparé demande six accès par élément. Le programme fusionné lit x, r et g, puis écrit y. Les deux effectuent une addition et une multiplication par élément. On compte les accès logiques aux tableaux et on conserve le même arrondi de z.", lesson: "bf16-fp16" },
      { label: "Rétablir le contrat du modèle", detail: "Si le bloc suivant utilise aussi z comme résidu, le noyau doit le conserver en sortie. Dans RMSNorm, il faut aussi attendre la somme des carrés de toute la ligne pour déterminer le facteur d’échelle. Le noyau vLLM étudié écrit le résidu, réduit les contributions, synchronise le bloc puis relit le résidu pour normaliser.", lesson: "rmsnorm" },
    ],
    example: "Pour 4 096 composantes, les deux expressions font 8 192 opérations flottantes. Les deux lancements demandent 49 152 octets d’accès aux vecteurs. Le noyau fusionné en demande 32 768 si y est l’unique sortie, et 40 960 s’il doit aussi rendre z.",
    caveat: "Ces octets décrivent une convention de comptage. Le cache L2 peut servir une relecture. Des registres insuffisants peuvent provoquer des accès supplémentaires. Pour attribuer une réduction du trafic HBM, examiner les compteurs DRAM du noyau et vérifier les sorties, l’arrondi intermédiaire et la précision d’accumulation.",
    related: ["rmsnorm", "bande-passante", "profilage-gpu", "hierarchie-cuda"], aliases: ["fusion de noyaux", "kernel fusion", "RMSNorm fusionnée", "trafic HBM", "intensité arithmétique"], sources: [norm, compute],
  },
  {
    id: "backend-attention", chapter: "materiel", title: "Du backend d’attention au noyau exécuté",
    question: "À quel moment FlashAttention, FlashInfer ou Triton intervient-il dans un appel d’attention ?",
    definition: "La couche d’attention reçoit les requêtes Q, les clés K et les valeurs V. Pour exécuter cette opération, un backend adapte la disposition des tenseurs et des pages KV à la bibliothèque, prépare les métadonnées et lance le calcul. Une interface d’inférence identique peut donc conduire à des noyaux différents selon le moteur, le matériel et la phase.",
    steps: [
      { label: "Filtrer les implémentations", detail: "Dans vLLM v0.34.0, la couche Attention demande une classe de backend. Le sélecteur CUDA teste la capacité de calcul du GPU, les types des activations et du cache, la largeur des têtes et d’autres contraintes. En sélection automatique, il retient le candidat valide de plus haute priorité. Un backend explicitement demandé et invalide provoque une erreur." },
      { label: "Présenter le cache", detail: "Une page regroupe un nombre fixé de positions KV. Le backend a besoin de la taille des pages, des longueurs et de la table qui relie positions logiques et pages physiques. L’ordre des axes et leurs pas en mémoire comptent également. Le chemin FlashAttention examiné transpose et sépare K et V puis ajuste certains pas pour des dimensions de taille un.", lesson: "cache-pagine" },
      { label: "Identifier la phase et l’appel", detail: "Dans le chemin ordinaire de SGLang v1.0.0, RadixAttention.forward délègue au backend. Si le backend hybride est configuré, un prolongement ordinaire du prompt utilise le backend de préremplissage, et un pas de décodage utilise celui de décodage. Dans ce dernier, le chemin FlashInfer appelle decode_wrapper.forward. Le chemin Triton examiné transmet les indices KV à decode_attention_fwd.", lesson: "decode" },
      { label: "Passer du nom à la preuve", detail: "Dans le service KServe, relever l’image du moteur, le modèle, la forme Q/KV, les types et la phase. Les journaux documentent la sélection. Une trace du processus de calcul relie l’appel au symbole GPU effectivement lancé pour ce lot. La version installée de KServe et son intégration au moteur restent inconnues.", lesson: "profilage-gpu" },
    ],
    example: "Pour le cas SM90, cache KV FP8 et têtes de largeur 512, le backend FlashAttention de vLLM v0.34.0 rejette une taille de page explicitement fixée à 32, car elle doit être divisible par 64. Avec 64, ce test particulier passe. Restent entre autres la version disponible de FlashAttention, la combinaison de types et l’absence de sparsité par blocs sur ce chemin.",
    caveat: "Le mode de vérification spéculative du backend hybride SGLang a sa propre règle. Une priorité du sélecteur vLLM décrit un ordre de tentative. Pour connaître les noyaux utilisés et leur coût sur un service donné, il faut son image exacte, sa configuration et une trace par phase.",
    related: ["flashinfer", "flashattention", "prefill", "decode", "profilage-gpu"], aliases: ["dispatch", "FlashInfer", "Triton", "FlashAttention", "sélection de backend", "disposition KV"], sources: [layer, selector, platform, flash, sRadix, sHybrid, sFlash, sTriton, sKernel],
  },
  {
    id: "profilage-gpu", chapter: "materiel", title: "Lire une trace CPU et GPU",
    question: "Quand le CPU attend, comment distinguer un calcul, une communication et une dépendance entre flux ?",
    definition: "Une trace place sur la même échelle de temps les appels du processeur hôte (CPU) et les activités du processeur graphique (GPU). Un flux CUDA, ou stream, ordonne les opérations qui lui sont soumises. Deux flux peuvent avancer simultanément lorsque les dépendances et les ressources le permettent. Un appel de lancement peut rendre la main avant la fin du noyau.",
    steps: [
      { label: "Relier lancement et exécution", detail: "Dans Nsight Systems, retrouver l’appel CUDA du fil hôte, puis l’activité GPU par son identifiant de corrélation dans le même processus et contexte. Lire le périphérique, le flux, le début et la durée. Pour des lancements ordinaires, le temps entre retour au CPU et début du noyau peut inclure des travaux en attente.", lesson: "noyau-gpu" },
      { label: "Suivre la dernière dépendance", detail: "Une réduction collective répartie telle qu’AllReduce combine les contributions des rangs et rend le résultat à chacun. Un noyau consommateur peut devoir attendre à la fois un calcul local et la collective. Relever les événements CUDA ou annotations qui établissent cette dépendance et examiner les autres rangs.", lesson: "collectives" },
      { label: "Choisir l’outil suivant", detail: "Nsight Systems situe l’attente dans la chronologie. Pour un noyau identifié, Nsight Compute permet ensuite d’examiner l’utilisation des pipelines et le trafic par niveau mémoire. Un blanc sur un flux demande d’inspecter les autres flux, les transferts, l’activité hôte et le périmètre de capture." },
    ],
    example: "Fenêtre fictive en microsecondes. Le calcul A occupe [2, 10[, la collective B indépendante occupe [6, 12[, puis leur consommateur C occupe [12, 16[. La somme des durées vaut 18 µs. Les quatre microsecondes communes à A et B ramènent l’union des activités GPU représentées à 14 µs. Le retour CPU à 16 µs inclut aussi les deux premières microsecondes.",
    caveat: "La trace porte ici sur trois activités inventées d’un rang et sur un seul pas. L’attente du CPU, la durée de la collective et l’intervalle entre deux tokens d’une requête sont trois mesures différentes. Une capture partielle, un graphe CUDA rejoué ou un rang retardataire demandent d’autres indices avant d’attribuer la cause.",
    related: ["collectives", "cuda-graph", "itl", "backend-attention"], aliases: ["profilage", "Nsight Systems", "Nsight Compute", "timeline CUDA", "CorrID", "chronologie"], sources: [systems, cuda, compute],
  },
]

const grid128 = matrix("1 000 valeurs · 128 fils par bloc", ["Blocs", "Indices réservés", "Fils utiles"],
  ["Corps", "0 à 6", "0 à 895", "7 × 128"],
  ["Dernier bloc", "7", "896 à 1 023", "104 sur 128"],
  ["Dernière valeur", "7", "999", "fil 103"])
const grid192 = matrix("1 000 valeurs · 192 fils par bloc", ["Blocs", "Indices réservés", "Fils utiles"],
  ["Corps", "0 à 4", "0 à 959", "5 × 192"],
  ["Dernier bloc", "5", "960 à 1 151", "40 sur 192"],
  ["Dernière valeur", "5", "999", "fil 39"])

const accesses = (fused: boolean, residual: boolean) => bars("Volumes logiques pour 4 096 composantes", "Kio", 48,
  ["Lire x, r, g", 24], ["Écrire y", 8, "green"],
  ["Écrire z", !fused || residual ? 8 : 0, "amber"], ["Relire z", fused ? 0 : 8, "amber"],
  ["Total", fused ? (residual ? 40 : 32) : 48])

const pageCheck = (page: 32 | 64) => matrix("Une couche · une tête KV · 4 096 positions", ["Valeur", "Calcul"],
  ["Clés et valeurs FP8", "4 Mio", "4 096 × 512 × 2 × 1 octet"],
  ["Pages", String(4096 / page), "4 096 / " + page],
  ["Test du backend", page === 32 ? cell("Rejet", "red") : cell("Test satisfait", "green"), page + " modulo 64 = " + (page % 64)])

function trace(overlap: boolean) {
  const b = overlap ? 6 : 10
  const c = b + 6
  return time("Un rang · trois activités GPU et un fil hôte", "µs", 20,
    ["CPU · extraits", [0, 1, "Lancer A"], [4, c + 4, "Attendre la fin", "muted"]],
    ["GPU · flux de calcul", [2, 10, "A"], [c, c + 4, "C", "green"]],
    ["GPU · autre flux", [b, c, "B · AllReduce", "amber"]])
}

export const cases: Record<string, CaseStudy> = {
  "hierarchie-cuda": {
    title: "Retrouver la dernière valeur d’un vecteur", simple: "Le numéro de bloc et le numéro du fil suffisent à retrouver une adresse. En modifiant la taille du bloc, on change cette décomposition et le nombre de fils qui échouent au test de borne.",
    real: { title: "Un autre découpage dans le noyau RMSNorm de vLLM", detail: "Le noyau générique met une ligne dans chaque bloc. Le fil commence à threadIdx.x puis avance de blockDim.x composantes à chaque tour. Cette boucle lui permet de traiter une ligne plus large que le bloc. Dans l’exercice ci-dessous, chaque fil prend un seul élément.", source: norm },
    setup: "Vecteur contigu de 1 000 éléments BF16, indexé à partir de zéro. Un bloc unidimensionnel contient 128 ou 192 fils. Chacun traite un élément si son indice est inférieur à 1 000.",
    states: [
      { label: "128 fils", visual: grid128, operation: "Huit blocs réservent 1 024 places, soit 32 warps. Dans le bloc 7, 999 − 7 × 128 = 103. Le quotient et le reste de 103 / 32 valent 3 et 7.", result: "24 des 1 024 fils sautent la lecture. Le dernier warp lit huit valeurs utiles, soit 16 octets BF16." },
      { label: "192 fils", visual: grid192, operation: "Six blocs réservent 1 152 places, soit 36 warps. Dans le bloc 5, 999 − 5 × 192 = 39. Le quotient et le reste de 39 / 32 valent 1 et 7.", result: "152 fils sautent la lecture. Dans le dernier bloc, un warp est complet, le suivant lit huit valeurs et quatre warps n’en lisent aucune." },
    ],
    insight: "Le vecteur garde 2 000 octets utiles dans les deux cas. Déduire l’occupation réelle ou le temps d’exécution demanderait les ressources par bloc et la mesure des warps actifs sur le matériel.",
    challenge: { question: "Quel déplacement en octets sépare la valeur 999 du début du vecteur dans les deux cas ?", answer: "999 × 2 = 1 998 octets. L’adresse de base et le format du tableau fixent ce déplacement. Le découpage change le fil responsable." },
    source: cuda,
    code: python("Décomposer un indice sur CPU", `n = 1000
for taille in (128, 192):
    blocs = (n + taille - 1) // taille
    bloc, fil = divmod(n - 1, taille)
    warp, rang = divmod(fil, 32)
    print(blocs, bloc, warp, rang, blocs * taille - n)`, "8 7 3 7 24\n6 5 1 7 152", "On lit de gauche à droite le nombre de blocs, le bloc de la dernière valeur, son warp, son rang dans le warp et le nombre de fils sans élément. Ce calcul d’indices ne nécessite aucun GPU."),
  },
  "fusion-noyaux": {
    title: "Quelles sorties obligent à conserver le résidu ?", simple: "Une fusion économise des accès quand la somme peut passer directement du producteur au consommateur. Une seconde sortie obligatoire change le budget.",
    real: { title: "Le résidu fait partie du résultat de vLLM", detail: "Le noyau fused_add_rms_norm_kernel écrit z dans le tableau residual. Après une réduction de la ligne et une barrière, il relit z et place la sortie normalisée dans input. La relecture peut être servie par le cache. L’exercice isole la partie point par point avec un facteur g déjà disponible.", source: norm },
    setup: "Trois vecteurs x, r et g de 4 096 composantes BF16. En entrée comme en sortie, une composante occupe deux octets. z reçoit le même arrondi BF16 dans chaque variante. On compte un accès logique par valeur lue ou écrite dans un tableau global, sans arrondi aux transactions matérielles.",
    states: [
      { label: "Deux noyaux", visual: accesses(false, false), operation: "Le premier noyau lit x et r et écrit z. Le second lit z et g et écrit y. Chaque passage sur un tableau représente 8 Kio.", result: "Six passages valent 48 Kio, pour 8 192 opérations flottantes. L’intensité arithmétique selon ce comptage vaut 1/6 opération par octet." },
      { label: "Fusion · sortie y", visual: accesses(true, false), operation: "Le noyau lit x, r et g, conserve z arrondi dans un registre et écrit y. On suppose le registre disponible et l’absence de débordement en mémoire.", result: "Quatre passages valent 32 Kio. Les mêmes 8 192 opérations donnent 1/4 opération par octet. Les 16 Kio économisés correspondent à l’écriture et à la relecture de z." },
      { label: "Fusion · sorties y et z", visual: accesses(true, true), operation: "La branche suivante du réseau demande aussi z. Le noyau rétablit une écriture du vecteur et continue de calculer y avec la valeur déjà disponible.", result: "Cinq passages valent 40 Kio, soit 1/5 opération par octet. L’écriture du résultat supplémentaire explique les 8 Kio qui reviennent au budget." },
    ],
    insight: "L’économie de trafic et l’économie de lancements ont deux causes distinctes. Un noyau fusionné peut rendre un intermédiaire observable, le relire, ou manquer de registres. Les octets réellement transférés en HBM se vérifient avec des compteurs matériels.",
    challenge: { question: "Une fusion qui déplace l’arrondi BF16 de z après la multiplication respecte-t-elle le contrat de cet exercice ?", answer: "Elle modifie l’opération numérique. Pour attribuer une différence à la fusion seule, il faut reproduire le même arrondi de z et comparer les sorties. La précision interne d’une réduction RMSNorm doit aussi être contrôlée." },
    source: norm,
    code: python("Calculer l’intensité arithmétique du cas", `from fractions import Fraction
n = 4096
for passages in (6, 4, 5):
    octets = passages * n * 2
    print(octets, Fraction(2 * n, octets))`, "49152 1/6\n32768 1/4\n40960 1/5", "Une addition et une multiplication comptent pour deux opérations flottantes par composante. Le dénominateur est un nombre d’octets logiques, indépendant de l’état des caches."),
  },
  "backend-attention": {
    title: "Deux tailles de page face au même test FlashAttention", simple: "Le nombre total d’octets KV peut être identique alors qu’un backend refuse l’un des deux découpages.",
    real: { title: "Le filtre SM90 de FlashAttention dans vLLM v0.34.0", detail: "Dans supports_combination, une capacité de calcul 9.0, un cache KV quantifié et une largeur de tête 512 déclenchent un contrôle de divisibilité par 64 de la taille explicitement fournie. D’autres vérifications portent sur la version de FlashAttention et les fonctions demandées.", source: flash },
    setup: "Cas construit sur le test du code. On impose FLASH_ATTN sur SM90 avec dQK = dV = 512, activations BF16, K et V en FP8 et attention causale dense. Une couche possède une tête KV et 4 096 positions pleines. Le comptage exclut tables de pages, échelles et alignement.",
    states: [
      { label: "Pages de 32", visual: pageCheck(32), operation: "Chaque page contient 32 × 512 × 2 = 32 768 octets de données KV. Il en faut 128. Le reste de 32 divisé par 64 vaut 32.", result: "Le backend explicitement demandé échoue sur ce contrôle de configuration. L’indication « 4 Mio de KV » ne contient aucune information sur ce motif de rejet." },
      { label: "Pages de 64", visual: pageCheck(64), operation: "Chaque page contient 65 536 octets, il en faut 64. La taille est divisible par 64. Le cache contient toujours 4 194 304 octets de données KV.", result: "Cette cause de rejet disparaît. Il faut encore le chemin FA4 approprié pour ces dimensions et ce cache sur SM90, une bibliothèque chargeable et une combinaison complète admissible. L’exécution reste à observer." },
    ],
    insight: "Pour comparer deux moteurs sous KServe, conserver aussi la phase, les dimensions, le dtype des activations et du cache, la disposition physique et la taille des pages. La seule chaîne « FlashAttention » perd ces conditions.",
    challenge: { question: "Si une application compatible avec l’API OpenAI renvoie le bon nombre de tokens, comment savoir quel noyau de décodage a tourné ?", answer: "Retrouver le processus moteur et l’image correspondant à la requête, puis rapprocher la configuration de la couche, le backend journalisé et la trace GPU du lot de décodage. Le contrat HTTP expose la sortie et laisse ces détails internes au moteur." },
    source: flash,
    code: python("Reproduire le test de divisibilité et le budget KV", `positions, largeur = 4096, 512
for page in (32, 64):
    pages = (positions + page - 1) // page
    octets = pages * page * largeur * 2  # K et V, 1 octet chacun
    print(page, pages, octets, page % 64 == 0)`, "32 128 4194304 False\n64 64 4194304 True", "La dernière colonne reproduit une seule condition du backend. Le calcul sur CPU ne charge ni modèle ni bibliothèque d’attention."),
  },
  "profilage-gpu": {
    title: "Deux flux produisent le même résultat à des heures différentes", simple: "Une addition de durées compte deux fois chaque intervalle où deux activités avancent ensemble. Le consommateur impose de chercher la branche qui finit la dernière.",
    real: { title: "Deux rapports d’une même capture Nsight Systems", detail: "cuda_api_trace restitue les appels hôtes et leurs identifiants de corrélation. cuda_gpu_trace contient les activités, le contexte, le périphérique, le flux et l’identifiant de corrélation. Une chronologie permet ensuite de retrouver les dépendances, avec les événements ou annotations disponibles.", source: systems },
    setup: "Trace construite d’un rang. A est un calcul de 8 µs. B est une AllReduce de 6 µs sur un résultat antérieur indépendant de A. C (4 µs) a besoin des résultats de A et B. Tous les appels ont été soumis avant l’attente hôte à t = 4 µs. Seuls le lancement de A et l’attente finale sont dessinés côté CPU. Les durées des noyaux sont fixées pour l’exercice.",
    states: [
      { label: "Chevauchement autorisé", visual: trace(true), operation: "B démarre à 6 µs sur un second flux. A finit à 10 et B à 12. L’événement marquant la fin de B libère C à 12. Le CPU attend de 4 à 16.", result: "A et B se chevauchent sur [6, 10[, soit 4 µs. L’union GPU vaut 8 + 6 + 4 − 4 = 14 µs. La fenêtre hôte dure 16 µs dont 12 d’attente." },
      { label: "B attend la fin de A", visual: trace(false), operation: "La dépendance ajoutée retarde le début de B jusqu’à 10 µs. C attend la fin de B à 16 et finit à 20. Les trois activités conservent leurs durées propres.", result: "Le chevauchement tombe à zéro, l’union GPU vaut 18 µs et la fenêtre hôte dure 20 µs dont 16 d’attente. Les 4 µs supplémentaires proviennent de l’ordre imposé." },
    ],
    insight: "Sur une vraie trace, rechercher les événements qui expliquent le départ de C. Le début tardif d’une collective peut venir d’un autre rang ou d’un producteur en retard. Une seule piste temporelle ne suffit pas à départager ces causes.",
    challenge: { question: "Si A raccourcit de 2 µs dans le premier état et que B finit toujours à 12 µs, quand C finira-t-il ?", answer: "A finit à 8, B à 12. Le plus tardif reste B et C finit toujours à 16 µs. Cette conclusion suppose que le changement de A laisse les dépendances et la durée de B intactes." },
    source: systems,
    code: python("Calculer l’union des intervalles sur CPU", `for debut_b in (6, 10):
    debut_c = max(10, debut_b + 6)
    intervalles = [(2, 10), (debut_b, debut_b + 6), (debut_c, debut_c + 4)]
    actif = {t for debut, fin in intervalles for t in range(debut, fin)}
    print(len(actif), debut_c + 4, debut_c + 4 - 4)`, "14 16 12\n18 20 16", "Les bornes de cet exemple sont des microsecondes entières. Les trois colonnes donnent la durée d’activité GPU représentée, la fin du pas depuis l’origine et la durée d’attente du CPU."),
    terminal: { navTitle: "Lire une capture", title: "Lire l’aide puis un export SQLite existant", language: "Shell · Nsight Systems 2024.6",
      snippet: "nsys stats --help-reports cuda_gpu_trace\nnsys stats --report cuda_api_trace --report cuda_gpu_trace capture.sqlite",
      expected: "La première commande décrit les champs du rapport. Avec un export existant contenant la trace CUDA, la seconde affiche les deux rapports dans le terminal. Les identifiants, noms, unités et durées sont ceux de la capture.",
      why: "Nsight Systems doit être installé. Remplacer capture.sqlite par un export Nsight Systems existant. Vérifier les unités des colonnes puis apparier l’identifiant CorrId entre les extraits CPU et GPU du même processus et contexte. Les nombres de l’atelier sont indépendants de ce fichier.", source: systems },
  },
}

export const guides: Record<string, VisualGuide> = {
  "hierarchie-cuda": {
    title: "De l’indice 999 à sa lecture mémoire", source: cuda,
    steps: [
      { label: "Découper la grille", visual: grid128, explanation: "La grille contient huit blocs. Les sept premiers couvrent chacun 128 éléments. Dans le huitième, seuls les indices de 896 à 999 sont dans le tableau. La taille du bloc se fixe au lancement." },
      { label: "Déplier le dernier bloc", visual: matrix("Bloc 7 · indices globaux traités par warp", ["Indices prévus", "Indices lus", "Fils actifs sur 32"],
        ["Warp 0", "896–927", "896–927", "32"], ["Warp 1", "928–959", "928–959", "32"],
        ["Warp 2", "960–991", "960–991", "32"], ["Warp 3", "992–1 023", "992–999", cell("8", "amber")]),
        explanation: "Avec quatre warps par bloc, le warp 3 reçoit les fils locaux 96 à 127. Ses rangs 0 à 7 passent la garde i < 1 000, les 24 suivants la manquent. Cette divergence est localisée au bord du tableau." },
      { label: "Convertir en adresses", visual: lanes("Dernier warp · quatre rangs à la frontière",
        ["Rang dans le warp", "6", "7", "8", "9"], ["Indice i", "998", "999", "1 000", "1 001"],
        ["Adresse lue", "base + 1 996", "base + 1 998", cell("aucune", "muted"), cell("aucune", "muted")]),
        explanation: "Le tableau est contigu. En BF16, le déplacement depuis la base est de deux fois l’indice, en octets. Une lecture globale peut être servie par un cache. Les 16 octets utiles du dernier warp ne donnent donc ni le nombre de transactions ni le trafic HBM." },
      { label: "Placer la coopération", visual: matrix("Qui peut réutiliser une valeur ?", ["Portée dans cet exemple", "Usage concret"],
        ["Registre", "un fil", "valeur xᵢ et accumulateur privé"],
        ["Mémoire partagée", "fils d’un bloc", "résultats partiels d’une réduction"],
        ["Mémoire globale", "tous les blocs", "vecteur d’entrée et résultats"]),
        explanation: "Dans l’exercice, le fil peut opérer sur sa lecture dans un registre sans partager xᵢ. Dans une normalisation par ligne, chaque fil contribue à une somme commune. Le noyau vLLM cité réserve un espace partagé pour la réduction, publie le facteur calculé puis synchronise le bloc avant la normalisation." },
    ],
  },
  "fusion-noyaux": {
    title: "Retirer une écriture et retrouver sa frontière", source: norm,
    steps: [
      { label: "Matérialiser z", visual: matrix("Deux lancements, six passages de tableaux", ["Lectures globales", "Écritures globales", "Volume"],
        ["1 · addition", "x, r", "z", "24 Kio"], ["2 · multiplication", "z, g", "y", "24 Kio"]),
        explanation: "Chaque tableau contient 4 096 valeurs de deux octets. Produire z en mémoire rend les noyaux indépendants de tout partage de registres. Le second retrouve z à l’adresse convenue." },
      { label: "Suivre une composante", visual: lanes("Exemple sur une composante exactement représentable",
        ["Séparé", "x = 2, r = 3", "écrire z = 5", "relire z = 5", "g = 4 → y = 20"],
        ["Fusionné", "x = 2, r = 3", cell("z = 5 en registre", "green"), cell("garder z", "green"), "g = 4 → y = 20"]),
        explanation: "La valeur de y et le nombre d’opérations sont identiques. La valeur arrondie 5 traverse une frontière entre noyaux dans la première ligne. Dans la seconde ligne, un même fil enchaîne les deux opérations." },
      { label: "Changer les sorties", visual: bars("Mêmes 8 192 opérations · octets logiques par scénario", "Kio", 48,
        ["Deux noyaux", 48], ["Fusion, y seul", 32, "green"], ["Fusion, y et z", 40, "amber"]),
        explanation: "Exiger z en plus de y coûte une écriture de 8 Kio. Les trois intensités correspondent respectivement à 1/6, 1/4 et 1/5 opération par octet. Prédire la durée demanderait aussi les lancements, les caches et les ressources du noyau." },
      { label: "Lire la réduction réelle", visual: matrix("Somme résiduelle et RMSNorm · une ligne complète", ["Données lues", "Résultat disponible"],
        ["Addition", "input et residual", "z écrit dans residual"],
        ["Réduction du bloc", "contributions zᵢ²", "s = 1 / √(moyenne(z²) + ε)"],
        ["Après la barrière", "residual, s, poids w", "inputᵢ ← zᵢ × s × wᵢ"]),
        explanation: "Dans le chemin générique avec poids, le facteur s dépend de toutes les composantes. Il ne peut pas être fixé dès la première addition locale. Le code de vLLM accumule en flottant 32 bits, écrit le résidu, calcule s pour le bloc et relit le résidu. Les volumes du cas point par point ne décrivent donc pas cette RMSNorm." },
    ],
  },
  "backend-attention": {
    title: "Des formes Q et KV au chemin de calcul", source: flash,
    steps: [
      { label: "Identifier le travail", visual: matrix("Une séquence de longueur finale 16 · une tête causale dense", ["Nouvelles lignes Q", "Positions KV visibles", "Paires Q–K utiles"],
        ["Prompt sans préfixe", "16", "1 à 16 par ligne", "1 + … + 16 = 136"],
        ["Décodage sur 15 en cache", "1", "16 pour la ligne", "16"]),
        explanation: "Le prompt et le décodage atteignent tous deux une longueur de 16. Dans cet exemple, chaque cas traite une séquence. Le prefill a 16 lignes de requête Q, une par position, et le décodage en a une. Cela change le nombre de paires Q–K à examiner. Ce comptage ignore le travail éventuel sur des tuiles remplies partiellement et ne donne aucun nombre de lancements." },
      { label: "Appliquer les filtres vLLM", visual: matrix("Sélection explicite de FLASH_ATTN · un contrôle détaillé", ["Cas A", "Cas B"],
        ["Capacité et largeur QK/V", "SM90 · 512/512", "SM90 · 512/512"],
        ["Activations / KV", "BF16 / FP8", "BF16 / FP8"],
        ["Page explicitement fixée", "32 positions", "64 positions"],
        ["Divisibilité requise", cell("32 mod 64 = 32", "red"), cell("64 mod 64 = 0", "green")]),
        explanation: "En sélection automatique vLLM consulte une liste de candidats et vérifie leur configuration. Ici le choix est explicite. Le cas A a un motif de rejet identifiable dans le code. Dans B il reste à contrôler les autres conditions, notamment la version de bibliothèque, et à identifier le code chargé dans l’image." },
      { label: "Distinguer les branches SGLang", visual: matrix("Backend hybride actif · SGLang v1.0.0", ["Délégation", "Un chemin dans les sources"],
        ["Extension ordinaire", "backend de préremplissage", "forward_extend"],
        ["Décodage ordinaire", "backend de décodage", "FlashInfer → decode_wrapper.forward"],
        ["Décodage avec backend Triton", "backend de décodage", "Triton → decode_attention_fwd"],
        ["Vérification spéculative", "selon speculative_attention_mode", "méthode target_verify_backend"]),
        explanation: "Le backend hybride peut recevoir deux implémentations différentes lors de sa construction. La branche dépend du mode du lot. FlashInfer sélectionne une enveloppe et fournit Q et le cache KV. Le chemin Triton illustré transmet aussi les indices de pages et le nombre de partitions. Chaque ligne décrit une possibilité du code versionné." },
      { label: "Lire les deux grilles Triton", visual: matrix("Décodage construit · 2 séquences, 8 têtes Q et 8 têtes KV", ["Axes de la grille", "Programmes Triton"],
        ["Partiels · stage1", "2 séquences × 8 têtes × 4 partitions", "64"],
        ["Réduction · stage2", "2 séquences × 8 têtes", "16"]),
        explanation: "Sur la branche CUDA du décodage Triton ordinaire avec autant de têtes Q que de têtes KV, le premier noyau traite les partitions de l’historique. La grille réserve ici quatre partitions au maximum. Le second combine les partiels par séquence et par tête. Un programme est une instance de noyau dans la grille Triton. Les 80 instances réparties sur deux lancements ne correspondent pas à 80 lancements." },
      { label: "Relier les observations", visual: matrix("Identifier un lancement donné", ["Ce qu’on peut identifier", "Ce qu’il reste à relever"],
        ["Requête HTTP", "modèle demandé, sortie", "processus et image réellement utilisés"],
        ["Initialisation moteur", "classe de backend choisie", "phase et lot qui exécutent l’appel"],
        ["Trace corrélée", "nom du noyau, flux et durée", "formes, types et révision des bibliothèques"]),
        explanation: "Dans vLLM, l’opérateur unifié retrouve la couche et appelle self.impl.forward. Dans SGLang, RadixAttention transmet Q, K, V et les renseignements du lot à son backend. Une attribution reproductible rapproche ce chemin du symbole capturé dans le processus concerné et de la couche réelle." },
    ],
  },
  "profilage-gpu": {
    title: "Du lancement hôte au chemin critique du pas", source: systems,
    steps: [
      { label: "Corréler deux lignes", visual: matrix("Deux extraits fictifs de la même capture · même processus et contexte", ["Identifiant", "Début", "Fin"],
        ["CPU · lancement de A", "41", "0 µs", "1 µs"],
        ["GPU · noyau A, flux calcul", "41", "2 µs", "10 µs"]),
        explanation: "La même corrélation 41 associe ici un lancement ordinaire à son activité GPU. L’appel hôte dure 1 µs, le noyau 8 µs. L’intervalle entre le retour de l’appel et le début du noyau vaut 1 µs. La trace seule n’en explique pas la cause." },
      { label: "Superposer les flux", visual: trace(true),
        explanation: "B utilise un résultat antérieur à A. Ses quatre premières microsecondes recouvrent la fin de A. Dès 10 µs le flux de calcul a terminé A, mais C requiert aussi la fin de B à 12. Le blanc sur ce flux entre 10 et 12 coexiste avec la collective active sur l’autre flux." },
      { label: "Calculer les durées", visual: bars("Quatre frontières temporelles du même pas", "µs", 20,
        ["Somme A + B + C", 18], ["Union des trois activités", 14, "green"], ["Fenêtre depuis t = 0", 16], ["Attente hôte depuis t = 4", 12, "amber"]),
        explanation: "Additionner les durées des noyaux répond à la question du temps cumulé de travail. Pour obtenir la durée avec au moins une activité représentée, retirer le chevauchement. L’attente hôte se déroule pendant l’activité GPU et ne s’ajoute à aucune de ces deux durées." },
      { label: "Introduire une dépendance", visual: trace(false),
        explanation: "En ajoutant une dépendance de B sur A, le début de B passe de 6 à 10. C ne peut plus commencer avant 16. Sur une trace de service, il faudrait des événements de synchronisation ou des annotations pour établir ce lien, puis les durées des autres rangs et les bornes de la requête pour relier ce pas à une latence utilisateur." },
    ],
  },
}
