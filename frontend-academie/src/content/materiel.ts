import type { Citation, DiagramStep, Figure, Lesson, Paper } from "../types"

const ref = (id: string, at: string): Citation => ({ id, at })
const step = (label: string, detail: string, lesson?: string): DiagramStep => ({ label, detail, lesson })

const b300 = ref("FP8H-B300-GUIDE", "DGX B300 Feature Summary · GPU, GPU memory, NVSwitch")
const bandwidth = ref("FP8H-BWULTRA", "Figure 1 et sections High bandwidth memory features, NVLink 5 Specifications")
const units = ref("ACAD-UNITS", "Prefixes for binary multiples · tableau des préfixes et exemples GB/GiB")
const paging = ref("ATTF-PAGEDATTENTION", "Kwon et al., arXiv v1 · figure 1, §3 et §4.1–4.2")
const allocator = ref("RR-ENG-V-STABLE-GPU_WORKER-PIN", "vLLM v0.31.0 · gpu_worker.py · Worker.determine_available_memory, profil des allocations et estimation des graphes")
const gemm = ref("ACAD-GEMM", "§2 et §2.1 GPU Implementation · produit M × K par K × N, intensité arithmétique, tuiles")
const nvfp4 = ref("ATTQ-TE-NV", "NVFP4 Tensor Representation · valeur E2M1, s_block et s_global")
const mxfp4 = ref("ATTQ-OCPMX", "OCP MX v1.0 · tableau 1, §5.3 FP4, §5.4.1 E8M0")
const int4 = ref("ATTQ-INT4", "ONNX QuantizeLinear-24 · Summary, arrondi, saturation et granularité")
const quant = ref("ACAD-QUANT-WORKFLOWS", "Quantization Workflows et Quantization Granularities · PTQ, QAT et nœuds Q/DQ")
const fp8 = ref("ACAD-FP8-FORMATS", "Micikevicius et al., arXiv v2 · §3 tableau 1 et §4.2 tableau 5")
const cutlass = ref("ATTQ-V-NV-CUTLASS-STABLE", "vLLM v0.31.0 · CutlassNvFp4LinearKernel.is_supported, process_weights_after_loading, apply_weights")
const fa = ref("ATTF-FLASHATTENTION", "Dao et al., arXiv v2 · §3.1 algorithme 1, §4.3 figure 3")
const graphs = ref("ACAD-CUDA-GRAPHS", "CUDA Programming Guide · §4.2.2 Building and Running Graphs, Updating Instantiated Graphs")
const collectives = ref("ACAD-NCCL", "Collective Operations · AllReduce, AllGather, ReduceScatter, AlltoAll")
const parallel = ref("ACAD-VLLM-PP", "vLLM v0.34.0 · Parallelism and Scaling, tensor parallel et pipeline parallel")
const dataParallel = ref("TOPR-V-DP", "vLLM v0.31.0 · Data Parallel Deployment, introduction et external load balancing")
const contextParallel = ref("ACAD-VLLM-CP", "vLLM v0.34.0 · Prefill Context Parallel et Decode Context Parallel")
const prefix = ref("ACAD-VLLM-APC", "vLLM v0.34.0 · Example workloads et Limits")
const metric = (at: string) => ref("BI-G-METRICS", "GuideLLM v0.8.1 · " + at)
const timing = (at: string) => ref("BI-G-REQUEST-STATS", "GuideLLM v0.8.1 · " + at)
const objective = ref("BI-G-SLO", "GuideLLM v0.8.1 · Benchmarking Service Level Objectives, clés et cas indéterminés")
const quality = ref("ACAD-MLPERF-QUALITY", "MLPerf Inference Datacenter · Benchmarks et Divisions, jeu de données et cible de qualité")

const rooflineSource = ref("ACAD-ROOFLINE", "Rapport UCB/EECS-2008-134, §3 et figure 1a · plafond en fonction des FLOP par octet")
const roofline: Figure = {
  file: "figures/materiel-roofline.svg",
  alt: "Modèle Roofline fictif. La borne augmente de 2 TFLOP/s par FLOP/octet jusqu’à 32 FLOP/octet, puis plafonne à 64 TFLOP/s.",
  caption: "L’intensité I est le nombre de FLOP divisé par les octets lus ou écrits à l’interface mémoire étudiée. Le débit de calcul est au plus min(C, B × I), où C est le débit de calcul de pointe et B la bande passante de cette interface. À 8 FLOP/octet avec 2 TB/s, on atteint au mieux 16 TFLOP/s. À partir de 32 FLOP/octet, le calcul impose ici le plafond de 64 TFLOP/s.",
  credit: "Tracé original de l’Académie, d’après Williams, Waterman et Patterson, §3. Hypothèses pédagogiques. Les axes sont logarithmiques."
}

const distribution: Figure = {
  file: "figures/materiel-parallelismes.svg",
  alt: "Cinq schémas sur deux GPU. TP partage les poids d’une couche. DP partage les requêtes. EP répartit les experts. PP répartit les couches. CP partage les positions d’une séquence.",
  caption: "Deux GPU, cinq façons de partager le travail. La colonne centrale montre les données ou modules présents sur chaque rang. À droite, les flèches et opérations indiquent comment obtenir le résultat.",
  credit: "Schéma original de l’Académie, d’après les guides vLLM sur le parallélisme distribué, les experts et le contexte. Répartition illustrative sur deux rangs."
}

const hardware: Lesson[] = [
  {
    id: "hbm", stepLayout: "facets", chapter: "materiel", title: "Mémoire HBM du B300",
    question: "Où sont les 288 GB d’un B300 pendant un calcul ?",
    definition: "La HBM (High Bandwidth Memory) est la mémoire de grande capacité proche du processeur graphique. Un B300 y conserve les tenseurs dont ses unités de calcul ont besoin. La capacité se compte par GPU.",
    steps: [
      step("Puces empilées", "La description Blackwell Ultra montre huit piles HBM3e et les contrôleurs qui les relient au GPU."),
      step("Mémoire locale", "Les poids, le cache des séquences et les allocations temporaires se partagent cet espace.", "budget-memoire"),
      step("Huit GPU", "Dans le DGX B300 de référence, chaque GPU apporte sa HBM. Les transferts entre GPU empruntent un interconnect.", "nvlink")
    ],
    example: "NVIDIA annonce 8 × 288 GB pour le DGX B300. L’addition donne 2 304 GB de capacité nominale pour le système. Un tenseur affecté à un seul GPU doit tenir sur ce GPU avec les autres allocations.",
    caveat: "Le guide décrit un DGX de référence. Le budget du nœud de l’atlas demande les octets exposés par le pilote, les autres processus et les pics observés sur chacun des huit GPU.",
    aliases: ["mémoire vidéo", "VRAM", "HBM3e", "Blackwell Ultra", "DGX B300"], related: ["gb-gib", "bande-passante", "budget-memoire"], sources: [b300, bandwidth]
  },
  {
    id: "gb-gib", chapter: "materiel", title: "GB et GiB",
    question: "Combien de gibioctets représentent 288 gigaoctets ?",
    definition: "Un gigaoctet (GB ou Go) vaut 10⁹ octets. Un gibioctet (GiB ou Gio) vaut 2³⁰ octets. Les deux unités comptent la même quantité physique à des échelles différentes.",
    steps: [
      step("Valeur publiée", "Partir de 288 GB en posant explicitement une convention décimale."),
      step("En octets", "288 × 1 000 000 000 = 288 000 000 000 octets."),
      step("En GiB", "Diviser par 1 073 741 824. La capacité convertie vaut environ 268,22 GiB.")
    ],
    example: "Sur huit GPU, 2 304 000 000 000 octets valent environ 2 145,77 GiB. Un fichier de 270 GiB contient environ 289,91 GB, ce qui excède déjà une enveloppe de 288 GB décimaux.",
    caveat: "Ce calcul suppose que « GB » désigne exactement 10⁹ octets. Garder la convention du constructeur et les octets visibles du pilote comme deux informations distinctes.",
    aliases: ["gigaoctet", "gibioctet", "Go", "Gio"], related: ["hbm", "budget-memoire"], sources: [units, b300]
  },
  {
    id: "bande-passante", chapter: "materiel", title: "Bande passante mémoire",
    question: "Quelle durée minimale impose la lecture d’un tenseur en HBM ?",
    definition: "La bande passante exprime un volume transférable par unité de temps. Pour un trafic B et un débit maximal D sur cette interface, B/D borne par le bas le temps nécessaire au transfert.",
    steps: [
      step("Compter les octets", "Identifier les lectures et écritures qui passent réellement en HBM. Des données réutilisées sur la puce peuvent éviter une nouvelle lecture."),
      step("Choisir l’interface", "NVIDIA indique jusqu’à 8 TB/s de HBM par GPU Blackwell Ultra. Un transfert vers un GPU voisin relève d’une autre interface.", "nvlink"),
      step("Borner", "Comparer aussi le calcul requis et les synchronisations. Le goulot peut changer avec la taille du lot.", "gemm")
    ],
    example: "Dans l’hypothèse d’une lecture unique de 40 GB décimaux sur un B300, le plancher au débit de pointe est 40/8 000 s = 5 ms. Si le transfert n’atteignait que 4 TB/s, la même lecture prendrait 10 ms.",
    caveat: "Il s’agit d’un plancher de transfert. Les formes des matrices, les caches, la concurrence et les autres étapes du moteur déterminent la durée d’une requête.",
    figures: [roofline], aliases: ["Roofline", "HBM bandwidth", "intensité arithmétique", "TB/s", "bande passante HBM"], related: ["gemm", "hbm", "nvlink"], sources: [bandwidth, gemm, rooflineSource]
  },
  {
    id: "budget-memoire", stepLayout: "facets", chapter: "materiel", title: "Budget mémoire par GPU",
    question: "Pourquoi un modèle qui tient sur disque peut-il manquer de mémoire au premier lot ?",
    definition: "À chaque instant, la mémoire requise sur un GPU est la somme de ses allocations vivantes. Chaque rang, c’est-à-dire chaque participant du calcul distribué, doit tenir dans sa propre capacité disponible au chargement et à l’exécution. Le premier à manquer de mémoire est celui dont la marge devient négative.",
    steps: [
      step("Modèle chargé", "Compter les poids, leurs échelles, les copies de réorganisation et les éventuels poids du modèle de brouillon.", "poids-residents"),
      step("Requêtes en cours", "Ajouter les pages KV, les index et, pour une architecture hybride, les états récurrents.", "taille-cache-kv"),
      step("Pic du pas", "Compter les activations, espaces de travail, communications et graphes qui coexistent à cet instant.", "workspace")
    ],
    example: "Exemple construit sur un rang disposant de 250 GiB. Avec 170 GiB de poids, 45 GiB de cache et 28 GiB d’autres allocations simultanées, il reste 7 GiB. Un pic supplémentaire de 10 GiB excède le budget de 3 GiB.",
    caveat: "Additionner des maxima mesurés à des instants différents surestime parfois le pic. Avec 20 GiB libres sur le rang A et un déficit de 3 GiB sur B, le nœud a encore 17 GiB de marge en somme. L’allocation sur B échoue si le moteur ne peut déplacer aucun tenseur.",
    aliases: ["OOM", "résidence", "pic HBM", "mémoire disponible"], related: ["poids-residents", "activations", "workspace", "taille-cache-kv"], sources: [paging, allocator]
  },
  {
    id: "poids-residents", chapter: "materiel", title: "Poids résidents",
    question: "Quelle part des octets de poids doit rester accessible au GPU ?",
    definition: "Les poids sont les paramètres appris réutilisés d’une requête à l’autre. Pour un tenseur uniforme de P éléments sur b bits, les codes représentent P × b bits. Leur stockage compact occupe au minimum plafond(P × b/8) octets. Trois codes de quatre bits exigent déjà deux octets.",
    steps: [
      step("Compter", "Relever les dimensions et le type de chaque tenseur de l’export. Des modules peuvent rester en précision élevée."),
      step("Placer", "Repérer les paramètres répartis, dupliqués ou déportés. Les experts disponibles en mémoire peuvent être beaucoup plus nombreux que les experts activés pour un jeton.", "ep"),
      step("Représenter", "Ajouter les échelles et le remplissage du format. Certains chargeurs réorganisent les données après lecture.", "echelle")
    ],
    example: "Un milliard de paramètres uniformes en BF16 occupe 2 GB décimaux de données. À quatre bits compacts, les codes seuls occupent 0,5 GB. Les échelles, les tenseurs exclus et le remplissage modifient ensuite le total.",
    caveat: "La taille de l’archive, la somme des octets de tenseurs, le pic pendant le chargement et la résidence finale sont quatre observations différentes.",
    related: ["budget-memoire", "nvfp4", "tp"], sources: [paging, cutlass, nvfp4]
  },
  {
    id: "activations", chapter: "materiel", title: "Activations intermédiaires",
    question: "Pourquoi la taille du lot change-t-elle les besoins temporaires ?",
    definition: "Une activation est un tenseur produit par le calcul d’une couche pour les entrées courantes. Sa durée de vie dépend de ses consommateurs. À l’inférence, un moteur peut réutiliser son emplacement après la dernière lecture.",
    steps: [
      step("Jetons du pas", "Le moteur place T positions du lot dans une matrice de T lignes."),
      step("Vecteurs cachés", "Pour une largeur H, la représentation intermédiaire compte T × H éléments."),
      step("Consommation", "La projection suivante utilise ces vecteurs. Une fusion de noyaux peut éviter d’inscrire un résultat intermédiaire complet en HBM.", "noyau-gpu")
    ],
    example: "Un tenseur dense de 2 048 positions × 4 096 composantes en BF16 représente 16 MiB. À 4 096 positions, ce même tenseur représente 32 MiB. Les autres intermédiaires du modèle restent à comptabiliser.",
    caveat: "Cette charge utile concerne un seul tenseur. Le pic dépend de la simultanéité des tenseurs, des types intermédiaires, des découpages et du moteur.",
    related: ["budget-memoire", "gemm", "flashattention"], sources: [paging, gemm, fa]
  },
  {
    id: "taille-cache-kv", chapter: "materiel", title: "Octets du cache KV",
    question: "Combien coûte une position conservée dans un cache K et V ordinaire ?",
    definition: "Pour L couches identiques d’attention complète à Hkv têtes de clés/valeurs, de dimension d chacune et b octets par composante, une position coûte 2 × L × Hkv × d × b octets. Le facteur deux compte une clé et une valeur.",
    steps: [
      step("Une couche", "Une position conserve Hkv vecteurs de clé et autant de vecteurs de valeur. Utiliser le nombre de têtes KV."),
      step("Toutes les couches", "Additionner les géométries couche par couche si elles diffèrent."),
      step("Historiques actifs", "Multiplier par le nombre de positions effectivement conservées. Appliquer ensuite le placement, l’arrondi en pages et les éventuels préfixes partagés.")
    ],
    example: "Exemple GQA homogène. Pour 32 couches, 8 têtes KV, d = 128 et b = 2, une position exige 131 072 octets, soit 128 KiB. À 8 192 positions, une séquence représente 1 GiB de charge utile avant métadonnées.",
    caveat: "La formule suppose des K et V séparés, non comprimés, de même dimension et conservés partout. Une fenêtre glissante, un cache latent ou un état récurrent demande un autre calcul. Le type des poids et celui du cache sont indépendants.",
    demo: "kv-budget", aliases: ["taille KV", "capacité en jetons", "mémoire GQA"], related: ["cache-kv", "gqa", "budget-memoire", "cp", "fp8"], sources: [paging, contextParallel, ref("FP8H-MISTRAL-CFG", "text_config · num_hidden_layers, num_key_value_heads, head_dim et sliding_window, exemple de champs à relever")]
  },
  {
    id: "workspace", chapter: "materiel", title: "Espaces de travail",
    question: "À quoi servent les octets réservés au-delà des poids et du cache ?",
    definition: "Un espace de travail est un tampon auxiliaire utilisé pour exécuter un algorithme. Il peut servir à réordonner des données, à réunir des contributions ou à stocker un résultat partiel avant la sortie définitive.",
    steps: [
      step("Préparer", "Par exemple, la préparation d’un produit quantifié peut requérir la quantification dynamique de son entrée et le rangement des échelles.", "noyau-gpu"),
      step("Calculer", "Des allocations de calcul et de communication peuvent être vivantes en même temps que les données du lot."),
      step("Réutiliser", "L’allocateur peut conserver de la mémoire entre deux pas. Un moteur peut également réserver de l’espace pour rejouer certains graphes.", "cuda-graph")
    ],
    example: "Deux tampons temporaires de 3 et 5 GiB coûtent 8 GiB au même instant si leurs durées de vie se chevauchent. Si un même espace correctement dimensionné est réutilisable en séquence, 5 GiB peuvent suffire.",
    caveat: "Un journal qui donne déjà le pic hors cache peut inclure ces tampons. Il faut connaître la définition du compteur avant de les lui ajouter.",
    aliases: ["tampon temporaire", "workspace", "scratch buffer"], related: ["cuda-graph", "activations", "budget-memoire"], sources: [allocator, cutlass]
  },
  {
    id: "bf16-fp16", stepLayout: "facets", chapter: "materiel", title: "BF16 et FP16",
    question: "Pourquoi deux nombres sur seize bits ont-ils des erreurs différentes ?",
    definition: "Un flottant partage ses bits entre signe, exposant et fraction. L’exposant détermine en grande partie la plage de magnitudes. La fraction règle l’écart entre nombres successifs à une magnitude donnée.",
    steps: [
      step("FP16", "1 bit de signe, 5 d’exposant, 10 de fraction. Le maximum fini positif vaut 65 504."),
      step("BF16", "1 bit de signe, 8 d’exposant, 7 de fraction. La plage est bien plus large et les niveaux sont plus espacés autour de 1."),
      step("Accumuler", "Le type de stockage des entrées et le type qui accumule les produits sont deux choix du noyau.", "gemm")
    ],
    example: "Juste au-dessus de 1, le prochain FP16 vaut 1 + 2⁻¹⁰ ≈ 1,00098. En BF16 il vaut 1 + 2⁻⁷ = 1,0078125. Les deux éléments occupent pourtant deux octets.",
    caveat: "Comparer la plage de valeurs ou la distance entre deux niveaux ne permet pas de déduire la qualité d’une tâche complète. Les arrondis et les débordements se propagent selon les opérations exécutées.",
    aliases: ["bfloat16", "binary16", "demi-précision", "FP16", "BF16"], related: ["fp8", "gemm"], sources: [ref("ACAD-BF16", "Reduced Precision Data Types, Impact of ULP on Large-Magnitude Values, FP16 Overflow"), gemm]
  },
  {
    id: "fp8", chapter: "materiel", title: "Flottants FP8",
    question: "Que désignent E4M3 et E5M2 dans un tenseur FP8 ?",
    definition: "Ces formats utilisent un bit de signe et sept bits partagés entre exposant et fraction. E4M3 offre trois bits de fraction, E5M2 en offre deux et dispose d’un bit supplémentaire pour l’exposant.",
    steps: [
      step("Coder", "Dans les formats de Micikevicius et al., E4M3 atteint 448 et E5M2 atteint 57 344 avant application d’une échelle."),
      step("Mettre à l’échelle", "Le tenseur réel peut utiliser une échelle par tenseur, canal ou bloc selon la recette.", "echelle"),
      step("Localiser", "Identifier séparément les poids, les activations, l’accumulateur et le cache KV que la recette traite en basse précision.")
    ],
    example: "Si l’échelle de reconstruction vaut 0,5, le code E4M3 de valeur 448 représente 224 dans les unités du tenseur. Pour une activation de 300, il faudrait coder 300/0,5 = 600. Une conversion saturante la ramènerait à 224, soit une erreur absolue de 76.",
    caveat: "Le nom « FP8 » seul laisse ouverts la variante, la gestion des valeurs spéciales, les échelles et les modules concernés. Déduire la mémoire totale ou la précision du cache exige ces informations.",
    aliases: ["E4M3", "E5M2", "W8A8"], related: ["bf16-fp16", "echelle", "taille-cache-kv"], sources: [fp8, quant]
  },
  {
    id: "int4", chapter: "materiel", title: "Quantification INT4",
    question: "Comment un entier sur quatre bits représente-t-il un poids réel ?",
    definition: "Dans un schéma linéaire signé, un code q varie de −8 à 7. Avec une échelle s positive et un point zéro z, on approxime le poids réel par s × (q − z). Les valeurs de reconstruction sont régulièrement espacées.",
    steps: [
      step("Normaliser", "Diviser la valeur réelle par l’échelle choisie pour le groupe.", "echelle"),
      step("Arrondir", "Dans QuantizeLinear, arrondir au plus proche avec égalités vers l’entier pair, ajouter le point zéro puis saturer dans la plage."),
      step("Reconstituer", "Décoder la valeur selon l’échelle et le point zéro conservés avec les codes.")
    ],
    example: "Avec s = 0,2 et z = 0, le poids 0,52 donne 2,6 puis q = 3, soit 0,6 à la reconstruction. Pour 1,8, le résultat 9 sature à 7 et reconstruit 1,4.",
    caveat: "Un schéma non signé, symétrique restreint ou doté de tables de codes change les niveaux disponibles. Un format entier partageant la largeur d’un FP4 requiert son propre décodeur.",
    demo: "quantification", aliases: ["W4A16", "entier 4 bits", "point zéro"], related: ["echelle", "nvfp4", "mxfp4"], sources: [int4, mxfp4]
  },
  {
    id: "nvfp4", chapter: "materiel", title: "Blocs NVFP4",
    question: "Comment deux échelles décrivent-elles un bloc NVFP4 ?",
    definition: "Dans la représentation NVFP4 unidimensionnelle décrite par NVIDIA, chaque code local E2M1 utilise quatre bits. Une échelle E4M3 accompagne 16 valeurs et une échelle FP32 s’applique au tenseur entier.",
    steps: [
      step("Valeur locale", "Les magnitudes E2M1 possibles sont 0, 0,5, 1, 1,5, 2, 3, 4 et 6."),
      step("Échelle de bloc", "Multiplier le code décodé par le facteur E4M3 des 16 éléments.", "echelle"),
      step("Échelle globale", "Multiplier aussi par le facteur FP32 du tenseur pour retrouver la valeur approchée.")
    ],
    example: "Les bits 0101 codent +3 en E2M1. Avec une échelle locale de 0,5 et une échelle globale de 2, la reconstruction donne 3 × 0,5 × 2 = 3. Un bloc compact occupe 16 × 4 bits + 8 bits = 9 octets, soit 4,5 bits par valeur avant le scalaire global et le remplissage.",
    caveat: "La granularité de stockage, les modules exclus, le réagencement des échelles et les formes acceptées par les noyaux déterminent le coût de l’export chargé. Les bits par valeur ne prédisent ni qualité ni latence.",
    aliases: ["NVIDIA FP4", "E2M1", "W4A4", "microscaling"], related: ["mxfp4", "echelle", "noyau-gpu"], sources: [nvfp4, mxfp4, cutlass]
  },
  {
    id: "mxfp4", chapter: "materiel", title: "Blocs MXFP4",
    question: "Quel contrat faut-il pour décoder un bloc MXFP4 ?",
    definition: "Le standard OCP MX v1.0 spécifie pour MXFP4 un groupe de 32 éléments flottants E2M1 et une échelle commune E8M0 sur huit bits. Une échelle finie de ce type représente une puissance de deux.",
    steps: [
      step("32 éléments", "Chaque élément stocke le signe, deux bits d’exposant et un bit de fraction."),
      step("1 facteur", "L’exposant E8M0 ajuste le groupe entier. Sa valeur spéciale NaN a une signification distincte."),
      step("Reconstruire", "Multiplier le flottant local par la puissance de deux du bloc.")
    ],
    example: "Au stockage compact, 32 × 4 bits + 8 bits = 17 octets, soit 4,25 bits/valeur. Avec une échelle de 4, la valeur locale 1,5 représente 6. NVFP4 utilise des groupes de 16 et une autre représentation des facteurs.",
    caveat: "Les deux formats partagent la grille locale E2M1. Les tailles de blocs et échelles différentes imposent des contrats distincts au chargeur et aux noyaux.",
    aliases: ["OCP MX", "E8M0", "microscaling"], related: ["nvfp4", "int4", "echelle"], sources: [mxfp4, nvfp4]
  },
  {
    id: "echelle", chapter: "materiel", title: "Échelle de quantification",
    question: "Pourquoi un seul poids extrême peut-il dégrader les petits poids d’un groupe ?",
    definition: "Une échelle associe les valeurs codables d’un petit format aux amplitudes du tenseur. Si une valeur extrême agrandit la plage couverte, les petites valeurs disposent parfois de moins de niveaux distincts.",
    steps: [
      step("Définir un groupe", "Choisir l’ensemble qui partage son facteur, par exemple un tenseur entier, un canal ou un bloc."),
      step("Couvrir la plage", "Dans l’exemple signé limité à −7…7, une règle simple utilise s = max(|x|)/7."),
      step("Observer l’erreur", "Une échelle plus petite raffine la grille mais peut saturer les extrêmes. Des groupes plus petits demandent davantage d’échelles.")
    ],
    example: "Dans un groupe de maximum 7, s = 1 ramène 0,2 à zéro. Si les petites valeurs appartiennent à un autre groupe de maximum 0,7, s = 0,1 représente 0,2 avec le code 2.",
    caveat: "La règle donnée illustre une quantification entière symétrique. Les formats flottants par blocs ont des niveaux non uniformes et peuvent stocker les inverses des échelles selon la convention de l’implémentation.",
    aliases: ["scale", "calibrage", "par bloc", "par canal", "écrêtage"], related: ["int4", "ptq", "nvfp4"], sources: [quant, int4, nvfp4]
  },
  {
    id: "ptq", chapter: "materiel", title: "Quantification après entraînement",
    question: "Que détermine une calibration après l’apprentissage ?",
    definition: "La PTQ (post-training quantization) produit une représentation quantifiée à partir d’un modèle déjà entraîné. Une recette à échelles statiques peut estimer les plages des activations sur des entrées représentatives.",
    steps: [
      step("Choisir les couches", "Identifier les tenseurs convertis, les exclusions et la granularité des échelles."),
      step("Calibrer", "Observer les amplitudes ou les erreurs de reconstruction selon la méthode. La composition des entrées de calibration influence ces observations."),
      step("Évaluer à part", "Comparer l’export à la référence sur des exemples distincts, avec les mêmes entrées et critères.", "qualite")
    ],
    example: "La recette NVFP4 de LLM Compressor pour Gemma 4 tronque puis écarte les textes trop courts. Elle sélectionne ainsi 32 séquences de 2 048 jetons. Avant d’enregistrer le modèle, le script demande une description d’image. Le guide montre le code de cet essai sans publier la réponse produite ni un score de vision.",
    caveat: "Il s’agit du script d’exemple cité. Les données réellement utilisées pour un export distribué demandent la provenance propre à cet artefact. Certaines recettes de poids seuls calculent leurs échelles directement à partir des poids.",
    aliases: ["PTQ", "calibration", "post-training quantization"], related: ["qat", "echelle", "qualite"], sources: [quant, ref("R20-LC-GEMMA", "Exemple Gemma 4 · paramètres NUM_CALIBRATION_SAMPLES et MAX_SEQUENCE_LENGTH, troncature et filtrage §3, génération illustrée §5, enregistrement §6"), fp8]
  },
  {
    id: "qat", chapter: "materiel", title: "Entraînement conscient de la quantification",
    question: "Comment les poids apprennent-ils à tolérer des arrondis futurs ?",
    definition: "En QAT (quantization-aware training), le passage avant simule la quantification des tenseurs concernés. La fonction de perte voit l’effet des arrondis et l’optimiseur ajuste les poids entraînables dans ces conditions.",
    steps: [
      step("Simuler", "Une opération de fausse quantification quantifie puis reconstruit les valeurs lors du passage avant."),
      step("Ajuster", "L’arrondi reste constant à l’intérieur de chaque palier. Pour ajuster les poids maîtres, une recette peut laisser passer un gradient de substitution dans cette zone. Leur valeur précise évolue alors jusqu’à franchir un seuil."),
      step("Convertir", "Exporter les valeurs et échelles dans le format destiné au moteur, puis évaluer cet artefact avec les noyaux qui le liront.", "noyau-gpu")
    ],
    example: "Sur une grille de pas 0,1, une valeur maîtresse de 0,49 apparaît comme 0,5 au passage avant. Si les mises à jour la portent à 0,56, le passage avant voit 0,6. Exemple de seuil d’arrondi, sans hypothèse sur le gain de qualité.",
    caveat: "L’entraînement simulé et la conversion finale sont deux étapes. La mention QAT dans le nom d’un modèle ne renseigne à elle seule ni sur le stockage des poids distribués ni sur la prise en charge par le moteur.",
    aliases: ["QAT", "fake quantization", "quantization-aware training"], related: ["ptq", "int4", "qualite"], sources: [quant, int4]
  },
  {
    id: "gemm", stepLayout: "facets", chapter: "materiel", title: "Produit matriciel GEMM",
    question: "Quel travail effectue la projection linéaire d’un lot de jetons ?",
    definition: "GEMM signifie general matrix multiplication. Pour une projection Y = XW, M lignes de positions de largeur K sont multipliées par une matrice de poids K × N. La sortie contient M × N composantes.",
    steps: [
      step("Une case de Y", "Multiplier terme à terme une ligne de X par une colonne de W puis additionner les K contributions."),
      step("Une tuile", "Sur GPU, un groupe de threads calcule une tuile de sortie et parcourt K en blocs pour réutiliser les données."),
      step("Tout le produit", "La convention usuelle compte deux opérations par multiplication-addition. Le produit dense coûte alors 2MKN opérations.")
    ],
    example: "Pour X = [[1, 2]] et W = [[3, 4], [5, 6]], Y = [[13, 16]]. Avec davantage de lignes dans X, plusieurs positions utilisent le même W. Cela peut amortir la lecture des poids par unité de calcul.",
    caveat: "Le nombre d’opérations ne suffit pas pour déduire une durée. Formes, type, accès mémoire, taille des tuiles et utilisation effective des unités de calcul modifient le temps.",
    figures: [roofline], aliases: ["Roofline", "GEMM", "GEMV", "Tensor Core", "FMA", "FLOP"], related: ["matrice", "bande-passante", "noyau-gpu", "gemm-quantifie", "tp"], sources: [gemm, bandwidth, rooflineSource]
  },
  {
    id: "noyau-gpu", chapter: "materiel", title: "Noyaux GPU",
    question: "Que se passe-t-il entre l’étiquette d’un export et le produit effectivement calculé ?",
    definition: "Un noyau (kernel) est un programme exécuté sur le GPU par de nombreux threads. Le moteur et ses bibliothèques sélectionnent une implémentation en fonction de l’opération, de l’architecture matérielle et des tenseurs.",
    steps: [
      step("Admissibilité", "Vérifier que l’implémentation est disponible pour l’appareil, la représentation des échelles et les formes nécessaires."),
      step("Préparation", "Un chemin CUTLASS de vLLM réordonne les échelles et remplit les poids lors du chargement.", "nvfp4"),
      step("Exécution", "Ce chemin quantifie l’entrée, appelle le produit FP4 à échelles et découpe la sortie à la dimension utile.", "gemm")
    ],
    example: "Dans le code vLLM v0.31.0 cité, apply_weights prend un tenseur x, mémorise x.dtype comme type de sortie et appelle cutlass_scaled_fp4_mm avec les poids et activations au format requis. Le nom NVFP4 de l’export ne décrit donc qu’une partie du chemin.",
    caveat: "Cette lecture établit l’existence d’une implémentation dans une révision. Identifier celle qu’une image sélectionne sur B300 demande le modèle, les formes et une observation à l’exécution.",
    aliases: ["kernel", "backend", "CUTLASS", "dispatch"], related: ["hierarchie-cuda", "fusion-noyaux", "backend-attention", "profilage-gpu", "gemm", "nvfp4", "cuda-graph"], sources: [cutlass, gemm]
  },
  {
    id: "flashattention", chapter: "materiel", title: "FlashAttention",
    question: "Comment calculer l’attention dense sans écrire tous les scores en HBM ?",
    definition: "FlashAttention découpe Q, K et V en tuiles qui tiennent dans la mémoire rapide du GPU. Une normalisation progressive du softmax permet de combiner les contributions locales et de produire la même attention mathématique.",
    steps: [
      step("Scores locaux", "Pour un bloc de requêtes et un bloc de clés, calculer une tuile de produits QKᵀ."),
      step("Softmax progressif", "Conserver par ligne un maximum et une somme normalisée. Un nouveau maximum impose de rééchelonner les sommes précédentes."),
      step("Sortie", "Fusionner les contributions de V et écrire la sortie finale. La matrice complète de probabilités n’a pas à faire un aller-retour en HBM.")
    ],
    example: "Pour 4 096 positions, une seule matrice carrée de scores matérialisée en BF16 représenterait 4 096² × 2 octets = 32 MiB par tête. FlashAttention évite cet intermédiaire complet. L’attention dense continue de calculer les interactions autorisées par le masque.",
    caveat: "L’article de 2022 traite une attention exacte au sens mathématique, avec les arrondis habituels du calcul flottant. Ses temps sur A100 ne donnent pas ceux d’un backend choisi pour B300, et l’algorithme ne supprime pas le cache KV de décodage.",
    aliases: ["Flash Attention", "attention par tuiles", "softmax en ligne", "IO-aware"], related: ["attention-causale", "cache-kv", "taille-cache-kv", "bande-passante", "noyau-gpu"], sources: [fa, paging]
  },
  {
    id: "cuda-graph", chapter: "materiel", title: "Graphes CUDA",
    question: "Pourquoi capturer puis rejouer un pas de décodage ?",
    definition: "Un graphe CUDA décrit des opérations GPU et leurs dépendances. Une instance exécutable permet à l’hôte de soumettre de nouveau ce travail sans répéter toute la préparation de chaque opération.",
    steps: [
      step("Définir", "Construire le graphe explicitement ou capturer une séquence de travail compatible."),
      step("Instancier", "Valider les dépendances et préparer un exécutable. Un moteur peut provisionner des tampons par famille de formes."),
      step("Rejouer", "Soumettre l’instance pour les pas compatibles. Certaines modifications de paramètres sont possibles, une nouvelle topologie peut demander une nouvelle instance.")
    ],
    example: "Si un pas contient 30 lancements et qu’il est rejoué 100 fois, une capture complète peut remplacer 3 000 soumissions individuelles de noyaux par 100 soumissions du graphe, hors capture et instanciation. Le GPU exécute encore les calculs des 30 nœuds à chaque pas.",
    caveat: "Le facteur 30 concerne le nombre de soumissions dans cet exemple. Le gain de temps dépend de la part de la latence imputable à l’hôte. Les coûts de capture et la mémoire réservée peuvent réduire la capacité pour le cache.",
    aliases: ["CUDA Graphs", "capture", "replay"], related: ["noyau-gpu", "compilation-pytorch-triton", "profilage-gpu", "workspace", "budget-memoire"], sources: [graphs, allocator]
  },
  {
    id: "nvlink", chapter: "materiel", title: "NVLink et NVSwitch",
    question: "Comment les GPU d’un nœud échangent-ils leurs résultats ?",
    definition: "NVLink transporte les données entre GPU. NVSwitch est le composant de commutation qui relie plusieurs liaisons et achemine les transferts vers leurs destinations.",
    steps: [
      step("Source", "Une opération de calcul produit des données sur un rang."),
      step("Interconnexion", "Les liens et commutateurs acheminent les octets. NVIDIA publie 1,8 TB/s bidirectionnels par GPU Blackwell Ultra."),
      step("Destination", "Un autre rang utilise le tenseur reçu, parfois après une réduction collective.", "collectives")
    ],
    example: "Pour la puce Blackwell Ultra, NVIDIA compte 18 liens × 100 GB/s bidirectionnels = 1 800 GB/s bidirectionnels. Cela additionne les directions selon la convention de la fiche. La bande passante HBM annoncée atteint 8 TB/s sur une autre interface.",
    caveat: "Aucune paire de GPU n’est assurée de disposer de tout le débit bidirectionnel publié dans un seul sens. Topologie OEM, algorithme collectif, messages et concurrence déterminent le débit observé.",
    aliases: ["NVLink 5", "NVSwitch", "interconnect", "topologie"], related: ["infiniband-nvidia", "rdma-gpudirect", "bande-passante", "collectives", "tp"], sources: [bandwidth, b300]
  },
  {
    id: "collectives", stepLayout: "facets", chapter: "materiel", title: "Communications collectives",
    question: "Que reçoit chaque rang après une communication collective ?",
    definition: "Une collective coordonne les participants d’un groupe. Selon l’opération, elle combine les valeurs, concatène les fragments ou envoie une partie différente à chaque destinataire.",
    steps: [
      step("All-reduce", "Chaque rang contribue des valeurs et retrouve la même réduction, par exemple la somme élément par élément."),
      step("All-gather et reduce-scatter", "Dans NCCL, all-gather concatène les morceaux dans l’ordre des rangs. Reduce-scatter réduit les entrées puis livre à chaque rang le bloc de même taille qui correspond à son indice."),
      step("All-to-all", "Chaque rang prépare un bloc par destination, y compris pour lui-même. Dans le all-to-all de NCCL, chaque destinataire retrouve ses blocs dans l’ordre des rangs sources.", "ep")
    ],
    example: "Avec les entrées [1, 2] et [3, 4], un all-reduce de somme donne [4, 6] aux deux rangs. Un reduce-scatter de somme à deux rangs donne [4] au premier et [6] au second.",
    caveat: "Le nom de la primitive fixe son résultat logique. Le trafic physique et la durée dépendent de la topologie, du nombre de rangs et de l’algorithme de communication choisi.",
    aliases: ["NCCL", "all-reduce", "all-gather", "reduce-scatter", "all-to-all"], related: ["tp", "ep", "nvlink", "infiniband-nvidia"], sources: [collectives]
  },
  {
    id: "tp", chapter: "materiel", title: "Parallélisme tensoriel",
    question: "Comment plusieurs GPU calculent-ils une même projection ?",
    definition: "Le parallélisme tensoriel (TP) découpe une opération et ses tenseurs à l’intérieur d’une couche. Chaque rang traite un sous-problème. La disposition des fragments détermine comment combiner leurs résultats.",
    steps: [
      step("Couper W", "Pour l’exemple, découper la dimension interne K. Chaque GPU reçoit les lignes de W et colonnes de X correspondantes."),
      step("Multiplier", "Chaque rang calcule son produit partiel pour les mêmes positions de sortie.", "gemm"),
      step("Additionner", "Un all-reduce de somme peut rendre le résultat complet à chaque rang. Une partition par colonnes produit au contraire des morceaux de sortie distincts.", "collectives")
    ],
    example: "Pour x = [2, 3] et w = [5, 7]ᵀ, le premier GPU calcule 10, le second 21. Leur réduction donne le produit scalaire 31. TP2 mobilise ici les deux participants pour le même exemple.",
    caveat: "Certaines couches ou têtes KV peuvent être dupliquées et de petites matrices peuvent mal utiliser le GPU. Doubler le degré de TP augmente aussi les communications et ne garantit pas de diviser mémoire et latence par deux.",
    figures: [distribution], aliases: ["tensor parallelism", "TP2", "TP4", "TP8"], related: ["collectives", "dp", "cp"], sources: [parallel, collectives, contextParallel]
  },
  {
    id: "dp", chapter: "materiel", title: "Répliques en parallèle",
    question: "Que change une deuxième réplique pour les requêtes simultanées ?",
    definition: "Pour un modèle dense servi par des répliques indépendantes, le parallélisme de données (DP) distribue les requêtes entre plusieurs copies exécutables du modèle. Chaque copie peut elle-même utiliser plusieurs GPU.",
    steps: [
      step("Répliquer", "Chaque groupe charge les poids et dispose de son propre état de service."),
      step("Répartir", "Le routage affecte les requêtes aux groupes. L’attente et les préfixes présents peuvent orienter l’affectation."),
      step("Agréger", "Mesurer les requêtes terminées sur tout le service, avec le nombre total de GPU participant à la fenêtre.", "debit")
    ],
    example: "Sur huit GPU, deux groupes TP4 indépendants occupent quatre GPU chacun. A et B peuvent être traitées en parallèle par des répliques différentes si chaque groupe contient tout le modèle et son cache.",
    caveat: "Dans certains MoE qui combinent DP pour l’attention et EP pour les experts, les rangs se synchronisent. L’étiquette DP ne suffit donc pas à établir l’indépendance d’une réplique entière.",
    figures: [distribution], aliases: ["data parallelism", "replica", "DP attention"], related: ["tp", "ep", "froid-chaud"], sources: [dataParallel, parallel]
  },
  {
    id: "ep", chapter: "materiel", title: "Parallélisme des experts",
    question: "Où passe un jeton lorsque ses experts sont sur d’autres GPU ?",
    definition: "En parallélisme d’experts (EP), les experts d’une couche MoE sont répartis entre des rangs. Le routeur sélectionne des experts pour chaque jeton et le moteur déplace ses activations vers leurs emplacements.",
    steps: [
      step("Router", "Calculer les experts retenus et leurs coefficients pour chaque position."),
      step("Distribuer", "Regrouper les activations par destination et les envoyer aux rangs responsables. Une implémentation peut employer des échanges de type all-to-all.", "collectives"),
      step("Combiner", "Chaque expert traite ses positions. Les contributions retournent aux rangs d’origine et sont pondérées pour former la sortie.")
    ],
    example: "Quatre rangs abritent chacun deux des huit experts. Si deux experts sélectionnés pour un jeton sont sur les rangs 1 et 3, son activation doit être disponible sur ces deux rangs. Un expert rarement choisi occupe tout de même la mémoire de ses poids.",
    caveat: "Une répartition uniforme des poids laisse possible un trafic très inégal. Le découpage des couches d’attention et l’implémentation des échanges se vérifient séparément.",
    figures: [distribution], aliases: ["expert parallelism", "dispatch", "combine", "MoE"], related: ["moe", "dp", "poids-residents", "collectives"], sources: [ref("ACAD-VLLM-EP", "vLLM v0.34.0 · Backend Selection Guide, Layer Behavior with EP Enabled"), dataParallel, collectives]
  },
  {
    id: "pp", chapter: "materiel", title: "Parallélisme en pipeline",
    question: "Comment répartir un modèle en suivant sa profondeur ?",
    definition: "Le parallélisme en pipeline (PP) place des groupes successifs de couches sur des étapes différentes. Les activations d’un groupe deviennent les entrées du suivant. Des lots distincts peuvent occuper les étapes simultanément.",
    steps: [
      step("Étape A", "Le premier groupe de couches produit la représentation intermédiaire du lot 1."),
      step("Passage", "Transférer cette représentation au groupe suivant.", "activations"),
      step("Recouvrement", "Si l’ordonnanceur le permet, l’étape A commence le lot 2 pendant que l’étape B traite le lot 1.")
    ],
    example: "Deux étapes équilibrées prennent chacune 5 ms, transferts négligés. Le premier lot exige 10 ms pour les traverser. Pour trois lots indépendants déjà prêts, la dernière sortie peut arriver à 20 ms.",
    caveat: "Le remplissage et la vidange du pipeline créent des périodes inoccupées. Un flux autorégressif isolé doit recevoir son jeton précédent avant de former le suivant. L’étape la plus lente borne le débit en régime établi.",
    figures: [distribution], aliases: ["pipeline parallelism", "étages", "micro-lots", "bulle"], related: ["tp", "dp", "activations"], sources: [parallel, paging]
  },
  {
    id: "cp", stepLayout: "facets", chapter: "materiel", title: "Parallélisme de contexte",
    question: "Que partage-t-on lorsque l’axe réparti est celui des positions ?",
    definition: "Le parallélisme de contexte (CP) partage le travail ou les données d’une même séquence selon son axe temporel. Au préremplissage, il peut répartir des positions de requête. Au décodage, il peut distribuer l’historique KV.",
    steps: [
      step("Préremplissage", "Chaque rang peut calculer Q, K et V pour une portion du prompt. Les dépendances causales qui franchissent la coupure doivent être satisfaites."),
      step("Décodage", "Une nouvelle requête d’attention consulte les fragments de l’historique répartis entre les rangs."),
      step("Réunir", "Les résultats d’attention locaux sont combinés en tenant compte de leur normalisation, avec des échanges qui dépendent de l’algorithme.")
    ],
    example: "Dans une répartition équilibrée de 8 192 positions sur deux rangs, chacun conserverait 4 096 positions pour une même tête KV. Le nouveau jeton doit pouvoir tenir compte des deux fragments pour une attention globale exacte.",
    caveat: "Découper le contexte ne change pas la longueur maximale entraînée. Dans le DCP documenté pour vLLM v0.34.0, les rangs appartiennent au groupe TP existant. L’entrelacement des positions répartit aussi les jetons qui s’ajoutent pendant le décodage. Les restrictions de têtes, de backend et de réplication comptent.",
    figures: [distribution], aliases: ["context parallelism", "DCP", "PCP", "decode context parallel"], related: ["taille-cache-kv", "tp", "collectives"], sources: [contextParallel, fa]
  }
]

const measurement: Lesson[] = [
  {
    id: "charge-travail", stepLayout: "facets", chapter: "mesure", title: "Profil de charge",
    question: "Quelles requêtes un benchmark représente-t-il ?",
    definition: "Une charge de travail décrit le contenu des requêtes, leurs longueurs, leurs relations temporelles et la manière dont elles arrivent. Un nombre moyen de jetons renseigne sur une seule de ces dimensions.",
    steps: [
      step("Contenu", "Décrire les tâches, les modalités, le gabarit de dialogue et les jetons d’entrée et de sortie.", "isl-osl"),
      step("Dépendances", "Identifier les conversations, les préfixes partagés et les suites d’appels qui dépendent d’une réponse précédente.", "froid-chaud"),
      step("Arrivées", "Déclarer le rythme, les rafales, la concurrence et les règles d’arrêt ou de reprise.", "charge-offerte")
    ],
    example: "Dix requêtes peuvent chacune contenir 8 192 jetons. Si toutes partagent les mêmes 8 000 premiers jetons, un cache de préfixe réutilisable peut économiser du préremplissage. Dix documents indépendants de même longueur offrent une autre charge.",
    caveat: "Une trace enregistrée fixe des entrées et leur calendrier. Dans une tâche interactive réelle, une réponse différente peut modifier l’appel suivant ou le nombre total de tours. Indiquer lequel de ces scénarios a été mesuré.",
    aliases: ["workload", "trace", "replay", "charge synthétique"], related: ["isl-osl", "charge-offerte", "qualite"], sources: [prefix, metric("Applicability of Dispatch Delay and Scheduled Latency, profils trace et multitours"), quality]
  },
  {
    id: "isl-osl", chapter: "mesure", title: "Longueurs d’entrée et de sortie",
    question: "Pourquoi 4 096 jetons d’entrée et 4 096 jetons de sortie diffèrent-ils ?",
    definition: "ISL (input sequence length) compte les jetons d’entrée de la requête préparée. OSL (output sequence length) compte les jetons effectivement produits. Le préremplissage traite les positions déjà connues, le décodage dépend des jetons précédemment générés.",
    steps: [
      step("Sérialiser", "Appliquer le gabarit et le tokenizer exacts. L’historique, les rôles et les définitions d’outils peuvent ajouter des positions."),
      step("Préremplir", "Un préfixe retrouvé dans le cache conserve sa longueur logique, même si certains calculs sont évités.", "froid-chaud"),
      step("Générer", "Compter les jetons observés jusqu’à l’arrêt. Une borne de génération peut dépasser la longueur effectivement produite.")
    ],
    example: "Une requête avec 1 800 jetons de dialogue déjà sérialisé et 248 nouveaux jetons d’entrée a une ISL de 2 048. Si elle s’arrête après 37 jetons avec un plafond de 128, son OSL vaut 37.",
    caveat: "Spécifier la source des comptes, surtout pour les jetons spéciaux, les sorties de raisonnement et les entrées multimodales. Le nombre de fragments HTTP et le nombre de caractères ne donnent pas l’OSL.",
    aliases: ["ISL", "OSL", "prompt tokens", "output tokens", "longueur du prompt"], related: ["debit", "ttft", "taille-cache-kv"], sources: [timing("prompt_tokens, output_tokens, total_tokens"), prefix, paging]
  },
  {
    id: "charge-offerte", stepLayout: "facets", chapter: "mesure", title: "Arrivées et concurrence",
    question: "Que compare-t-on à 20 requêtes par seconde ou à 20 clients en vol ?",
    definition: "Une charge ouverte prévoit des arrivées indépendamment de la fin des requêtes précédentes. Une charge fermée à concurrence fixe libère une place à chaque fin et lance alors du travail supplémentaire.",
    steps: [
      step("Calendrier", "En boucle ouverte, le client prévoit des instants d’arrivée fixes, tirés d’un processus ou issus d’une trace."),
      step("Envoi réel", "Comparer l’instant prévu à celui de l’envoi. Un générateur saturé peut rester en retard sur son calendrier."),
      step("Flux fermés", "À concurrence fixe, si les réponses ralentissent, les prochains envois sont retardés par construction.")
    ],
    example: "Sur une fenêtre de 10 s, un calendrier de 20 arrivées/s prévoit 200 requêtes. En revanche, en régime stationnaire idéal, 20 clients en boucle fermée sans temps de réflexion, servis en moyenne en 2 s, achèvent environ 10 requêtes/s.",
    caveat: "En régime transitoire, les requêtes en vol et les délais de lancement comptent. Indiquer les arrivées prévues, les envois, les fins, la limite de concurrence et la fenêtre avant d’estimer une capacité.",
    aliases: ["open-loop", "closed-loop", "charge ouverte", "offered load", "concurrence", "Poisson", "RPS"], related: ["file-attente", "slo", "debit"], sources: [metric("Dispatch Delay, Scheduled Latency et Applicability of Dispatch Delay and Scheduled Latency")]
  },
  {
    id: "file-attente", stepLayout: "facets", chapter: "mesure", title: "Temps en file d’attente",
    question: "Dans quelle file une requête a-t-elle attendu ?",
    definition: "Une file accumule les requêtes reçues mais encore en attente d’admission ou d’ordonnancement. Le client, le point d’entrée KServe et le moteur peuvent contribuer à des attentes distinctes.",
    steps: [
      step("Avant l’envoi", "Le retard du générateur vaut envoi réel moins arrivée prévue lorsque le profil définit un calendrier."),
      step("Dans le moteur", "Dans la trace vLLM citée, le temps initial en file va de la mise en file au premier ordonnancement. Une attente après préemption est un autre intervalle."),
      step("Au client", "Les temps de transport, de file et de calcul contribuent au TTFT vu depuis l’envoi.", "ttft")
    ],
    example: "Arrivée prévue à 0 ms, envoi à 30, événement moteur « en file » à 50, premier ordonnancement à 110 et premier jeton reçu à 180. Le retard d’envoi vaut 30 ms, l’attente moteur 60 ms et le TTFT client 150 ms.",
    caveat: "Chaque différence doit utiliser des instants d’une même horloge ou des horloges corrélées. Soustraire deux percentiles indépendants ne reconstitue pas le temps de file d’une requête.",
    aliases: ["queueing", "dispatch delay", "ordonnanceur", "scheduler"], related: ["charge-offerte", "ttft", "e2el"], sources: [metric("Dispatch Delay et Scheduled Latency"), ref("BI-V033-STATS", "vLLM v0.33.0 · traitement QUEUED/SCHEDULED et calcul de queued_time")]
  },
  {
    id: "froid-chaud", stepLayout: "facets", chapter: "mesure", title: "À froid et à chaud",
    question: "Qu’est-ce qui a déjà été préparé quand une requête arrive ?",
    definition: "Pour qualifier une mesure à froid ou à chaud, préciser l’état de préparation du service et de ses caches. Un processus peut avoir ses poids chargés, ses noyaux préparés et ses graphes capturés tout en recevant un préfixe absent de son cache.",
    steps: [
      step("Processus", "Définir l’événement de départ et la fin du démarrage, par exemple la disponibilité puis la première réponse."),
      step("Moteur", "Préciser si l’on a déjà exécuté des lots des formes mesurées et si une phase de chauffe est exclue.", "cuda-graph"),
      step("Historique", "Distinguer préfixe unique et préfixe réutilisable sur la réplique effectivement choisie.", "dp")
    ],
    example: "Comparer, sur un moteur déjà disponible, le premier passage d’un document de 4 096 jetons et une autre question reprenant exactement ce document. Un TTFT inférieur au second passage est compatible avec une réutilisation. Les compteurs de blocs trouvés permettent d’en éprouver l’explication.",
    caveat: "Après un routage vers une autre réplique, un préfixe familier au service peut être absent localement. Un démarrage de processus et un défaut de cache de préfixe décrivent deux expériences différentes.",
    aliases: ["cold start", "warmup", "warm cache", "cache froid"], related: ["cache-prefixe", "prefill", "ttft", "dp", "charge-travail"], sources: [prefix, dataParallel, metric("Measurement Window and Warmup/Cooldown"), graphs]
  },
  {
    id: "ttft", chapter: "mesure", title: "Temps au premier jeton",
    question: "À quel instant commence et finit le TTFT ?",
    definition: "Le TTFT (time to first token) côté client mesure l’intervalle entre l’envoi de la requête et la réception du premier événement identifié comme un jeton généré. Il inclut ce que le client attend avant cette première sortie.",
    steps: [
      step("Envoi", "Démarrer sur l’horodatage de la requête. Le retard avant son envoi relève d’une mesure distincte.", "charge-offerte"),
      step("Traitement", "La requête traverse le service, attend éventuellement, puis le moteur traite le prompt et génère une première sortie.", "file-attente"),
      step("Réception", "Identifier le premier jeton selon la convention du client. Le premier texte visible peut arriver après un événement de raisonnement.")
    ],
    example: "Dans la trace « Exemple de la fiche », envoi à 0 ms, jetons reçus à 120, 150, 210 et 240 ms, fin à 250 ms. Le TTFT vaut 120 ms. Si le premier jeton appartient au raisonnement et que le contenu visible débute à 150 ms, le premier contenu arrive en 150 ms.",
    caveat: "Une ouverture de connexion, un en-tête ou un fragment vide ne constitue pas un premier jeton. Sans horodatage de streaming exploitable, cette latence reste inconnue.",
    demo: "timeline", aliases: ["TTFT", "time to first token", "premier contenu"], related: ["prefill", "itl", "tpot", "e2el", "file-attente"], sources: [timing("time_to_first_token_ms et time_to_first_output_token_ms"), metric("Time to First Token")]
  },
  {
    id: "itl", chapter: "mesure", title: "Latence entre jetons",
    question: "Une ITL moyenne peut-elle dissimuler un à-coup dans le flux ?",
    definition: "Si le client horodate chaque jeton, l’ITL individuelle est la différence entre les instants de réception de deux jetons consécutifs. Pour N > 1, la moyenne de ces N − 1 intervalles vaut (t_dernier − t_premier)/(N − 1).",
    steps: [
      step("Quatre jetons", "Relever les réceptions aux instants 120, 150, 210 et 240 ms."),
      step("Trois écarts", "Calculer 30, 60 et 30 ms. Le plus long délai entre deux arrivées vaut 60 ms."),
      step("Moyenne", "GuideLLM peut calculer l’ITL moyenne de cette requête avec les deux bornes et le nombre de jetons.")
    ],
    example: "Avec quatre jetons, (240 − 120)/(4 − 1) = 40 ms par intervalle. Une autre requête aux instants 120, 160, 200 et 240 ms donne la même moyenne et ne présente aucun écart de 60 ms.",
    caveat: "Avec zéro ou un seul jeton, la moyenne est indéfinie. GuideLLM v0.8.1 utilise le nombre de jetons rapporté par le serveur ou, à défaut, le nombre d’itérations de réception en supposant un jeton par itération. Un fragment de plusieurs jetons peut donc fausser N et ses dénominateurs. Les temps individuels à l’intérieur du fragment restent inconnus.",
    aliases: ["ITL", "inter-token latency", "jitter", "temps inter-jetons"], related: ["decode", "ttft", "tpot", "percentiles"], sources: [timing("output_tokens, lignes 237–245, et inter_token_latency_ms"), metric("Inter-Token Latency, agrégation pondérée")]
  },
  {
    id: "tpot", stepLayout: "facets", chapter: "mesure", title: "Temps par jeton de sortie",
    question: "Quelles bornes le libellé TPOT peut-il recouvrir ?",
    definition: "Le sigle TPOT (time per output token) exige une formule. Dans le rapport de GuideLLM v0.8.1, le champ time_per_output_token_ms inclut l’attente initiale. La clé de SLO tpot_ms du même outil contrôle l’ITL moyenne, qui l’exclut.",
    steps: [
      step("Champ du rapport", "Avec un dernier jeton observé, (t_dernier − t_envoi)/N. Ce code utilise l’instant de fin comme repli lorsque le dernier jeton manque."),
      step("Clé SLO", "Pour N > 1, le verdict tpot_ms utilise (t_dernier − t_premier)/(N − 1).", "itl"),
      step("Comparer", "Conserver le nom du champ, sa version, sa formule et sa population avant de comparer deux outils.")
    ],
    example: "Avec un envoi à 0 ms, un premier jeton à 120 ms et le quatrième à 240 ms, le champ du rapport vaut 240/4 = 60 ms. L’objectif tpot_ms utilise (240 − 120)/3 = 40 ms. Un seuil de 50 ms distingue les deux calculs.",
    caveat: "Une fin de protocole peut suivre le dernier jeton. Un outil qui utilise cette fin dans son numérateur produit une troisième valeur. Pour comparer une révision différente, vérifier sa propre implémentation.",
    aliases: ["TPOT", "time per output token", "tpot_ms"], related: ["itl", "ttft", "e2el"], sources: [timing("time_per_output_token_ms, inter_token_latency_ms"), objective, ref("BI-G-METRICS-SOURCE", "GuideLLM v0.8.1 · _compile_goodput, affectation tpot_ms=stats.inter_token_latency_ms")]
  },
  {
    id: "e2el", chapter: "mesure", title: "Latence de bout en bout",
    question: "Quand la requête est-elle vraiment terminée pour le client ?",
    definition: "La latence de bout en bout d’une requête (E2EL) mesure ici t_fin − t_envoi avec deux événements côté client. Le dernier événement de protocole peut arriver après le dernier jeton généré.",
    steps: [
      step("Envoi → premier jeton", "Le premier segment comprend le TTFT.", "ttft"),
      step("Premier → dernier jeton", "Ce segment couvre les intervalles pendant lesquels la sortie est diffusée.", "itl"),
      step("Dernier jeton → fin", "Le client reçoit la fin du flux et les informations terminales avant de clôturer la requête.")
    ],
    example: "Dans une trace avec envoi à 0 ms, premier jeton à 120, dernier à 240 et fin à 250, E2EL = 120 + 120 + 10 = 250 ms. Si l’arrivée était prévue 30 ms avant l’envoi, la latence depuis l’horaire prévu vaut 280 ms.",
    caveat: "Une tâche de plusieurs tours peut inclure appels d’outils, temps de réflexion et nouvelles requêtes. Pour cette tâche, la durée de bout en bout doit utiliser ses propres bornes.",
    aliases: ["E2EL", "end-to-end latency", "latence de complétion", "request latency"], related: ["file-attente", "tpot", "qualite"], sources: [timing("request_latency et request_scheduled_latency"), metric("Request Latency et Scheduled Latency")]
  },
  {
    id: "debit", chapter: "mesure", title: "Débit de génération",
    question: "Que compte le numérateur d’un débit de 1 000 jetons/s ?",
    definition: "Un débit est un compte d’événements divisé par une durée. Requêtes terminées, jetons sortants et jetons d’entrée plus de sortie donnent des mesures différentes. Il faut nommer événements, fenêtre temporelle et périmètre du service.",
    steps: [
      step("Compter", "Fixer les bornes, puis établir combien de requêtes ou de jetons de chaque type sont pris en compte."),
      step("Diviser", "Rapporter le compte à la durée de la même fenêtre. Préciser le traitement des requêtes qui franchissent ses bornes."),
      step("Normaliser", "Pour une valeur par GPU, utiliser l’allocation totale concernée. Une limite de répliques configurée ne donne pas les GPU alloués.")
    ],
    example: "Dans une fenêtre pédagogique de 10 s, les mêmes 20 requêtes complètes portent 16 000 jetons d’entrée et 4 000 de sortie. Cela donne 2 requêtes/s, 400 jetons sortants/s ou 2 000 jetons entrée + sortie/s. Sur 8 GPU alloués pendant toute la fenêtre, le débit sortant vaut 50 jetons/s/GPU.",
    caveat: "L’inverse d’une ITL par requête donne une cadence individuelle dans des conditions précisées. Le débit agrégé dépend des sorties de toutes les requêtes simultanées, des fenêtres et des statuts.",
    aliases: ["throughput", "tokens/s", "tok/s/GPU", "requêtes/s"], related: ["goodput", "charge-offerte", "isl-osl"], sources: [metric("Requests Per Second, Output Tokens Per Second, Total Tokens Per Second et Measurement Window")]
  },
  {
    id: "slo", chapter: "mesure", title: "Objectif de service",
    question: "Comment déterminer si une requête respecte plusieurs objectifs à la fois ?",
    definition: "Un SLO (service level objective) fixe une cible mesurable pour une population et une fenêtre. Un objectif conjoint exige que la même requête réussisse tous les contrôles retenus.",
    steps: [
      step("Énoncer", "Par exemple, viser au moins 95 % des requêtes évaluables de l’heure. Une requête passe si elle réussit, avec un TTFT ≤ 200 ms et une ITL moyenne ≤ 50 ms."),
      step("Tester par requête", "Calculer les deux valeurs sur chaque requête évaluable puis vérifier leur conjonction."),
      step("Dénombrer", "Donner le numérateur, le dénominateur, les erreurs, les requêtes non terminées et celles dont une mesure manque.")
    ],
    example: "Sur 100 réponses complètes de même longueur, 5 ratent seulement le TTFT et 5 autres seulement l’ITL. Chaque seuil pris isolément est respecté par 95 % des réponses. Le critère conjoint en retient 90 sur 100 et manque donc la cible de 95 %.",
    caveat: "Dans GuideLLM v0.8.1, les erreurs comptent comme échecs. Les requêtes incomplètes ou réussies mais impossibles à juger pour les objectifs requis sont exclues du dénominateur natif. Un indicateur sur toutes les arrivées exige une autre politique explicite.",
    aliases: ["service level objective", "attainment", "SLO conjoint"], related: ["goodput", "percentiles", "qualite"], sources: [objective, ref("BI-G-METRICS-SOURCE", "GuideLLM v0.8.1 · _compile_goodput et slo_determined_requests")]
  },
  {
    id: "goodput", chapter: "mesure", title: "Débit sous contrainte",
    question: "Combien de réponses conformes le service livre-t-il par seconde ?",
    definition: "Le goodput de requêtes est le nombre de réponses qui satisfont le critère choisi, divisé par la durée considérée. GuideLLM v0.8.1 calcule ce débit à partir des réponses terminées qui respectent les objectifs de latence configurés et de leur heure de fin.",
    steps: [
      step("Fixer le verdict", "Vérifier ensemble les seuils applicables à chaque requête.", "slo"),
      step("Compter les conformes", "Conserver le nombre de réussites, d’échecs et de cas indéterminés."),
      step("Diviser par le temps", "L’unité est ici la requête conforme par seconde. Un goodput en jetons exigerait de sommer les jetons des requêtes conformes.")
    ],
    example: "Dans une cohorte complète de 100 demandes en 20 s, 90 réussissent tous les objectifs. Le goodput est 4,5 requêtes/s et le taux de conformité est 90 %. Si une vérification métier n’en accepte que 80 parmi ces 90, un indicateur distinct donne 4 tâches correctes et conformes/s.",
    caveat: "Sans objectif configuré, GuideLLM laisse le goodput natif indéfini. En présence de seuils de latence, une réponse fausse peut encore les respecter. Indiquer explicitement si la qualité est jugée, avec quel évaluateur, et si les requêtes sans verdict figurent au dénominateur.",
    aliases: ["request goodput", "débit utile", "tâches/s", "débit conforme"], related: ["debit", "slo", "qualite"], sources: [objective, metric("SLO Attainment et Request Goodput"), quality]
  },
  {
    id: "percentiles", chapter: "mesure", title: "Percentiles de latence",
    question: "À quelle observation correspond un p95 ?",
    definition: "Un quantile situe une valeur dans une distribution ordonnée. Pour N ≥ 1 observations non pondérées et 0 < p ≤ 1, la convention du rang supérieur prend la valeur de rang plafond(p × N). Le rang 1 désigne la plus petite observation.",
    steps: [
      step("Sélectionner", "Choisir les observations éligibles, leur unité et leurs poids. Une requête et un intervalle entre jetons sont deux unités différentes."),
      step("Trier", "Classer les observations par ordre croissant et appliquer la convention annoncée."),
      step("Interpréter", "Inspecter l’effectif et la variabilité. Le p95 est un seuil. Son dépassement peut toucher moins de 5 % des observations, par exemple si de nombreuses durées coïncident au seuil.")
    ],
    example: "Pour 20 durées distinctes de 1, 2, …, 20 ms, le p95 au rang supérieur est la 19e observation, soit 19 ms. Le p99 est la 20e, soit le maximum observé. Un autre logiciel peut interpoler entre deux rangs.",
    caveat: "Le p95 d’ITL de GuideLLM v0.8.1 classe les moyennes par requête, chacune pondérée par ses N − 1 intervalles. Le p95 de tous les écarts individuels exige leurs horodatages. Pour agréger deux répliques, réunir les observations ou des histogrammes compatibles au lieu de moyenner les p95.",
    aliases: ["p50", "p95", "p99", "quantile", "médiane"], related: ["itl", "slo", "file-attente"], sources: [metric("Confidence Intervals et métriques pondérées"), ref("BI-G-METRICS-SOURCE", "GuideLLM v0.8.1 · agrégation des moyennes ITL et TPOT par requête, lignes 1457–1477")]
  },
  {
    id: "qualite", chapter: "mesure", title: "Qualité de tâche",
    question: "Comment savoir si une optimisation conserve la réponse attendue ?",
    definition: "La qualité relie la sortie à un critère propre à la tâche. Une extraction peut demander la valeur exacte, un appel d’outil la bonne action et les bons arguments, une réparation logicielle la réussite d’un ensemble de tests.",
    steps: [
      step("Fixer l’épreuve", "Préciser les entrées, références, règles de notation et marges admises avant la comparaison."),
      step("Comparer à entrées égales", "Conserver tokenizer, gabarit, limites, politiques de génération et évaluateur. Séparer calibration et évaluation."),
      step("Analyser les écarts", "Examiner les décisions qui changent par exemple, le nombre de tâches et l’incertitude avant de conclure à l’équivalence.")
    ],
    example: "Sur un même jeu de 100 extractions, l’export A en réussit 92 et B en réussit 90. Si B gagne 3 cas que A échouait et en perd 5 que A réussissait, le solde de −2 points recouvre 8 décisions différentes.",
    caveat: "Une réponse HTTP réussie établit la complétion du transport. La validité syntaxique d’un JSON, la justesse de son contenu et la réussite d’une tâche entière demandent des contrôles distincts.",
    aliases: ["accuracy", "évaluation", "exact match", "régression", "correctness"], related: ["ptq", "goodput", "provenance"], sources: [quality, fp8, objective]
  },
  {
    id: "provenance", chapter: "mesure", title: "Provenance d’un résultat",
    question: "Quelles identités rendent un résultat de benchmark interprétable ?",
    definition: "La provenance relie une valeur à son origine, à ses conditions et à son périmètre. Une spécification constructeur, un calcul de capacité, un résultat publié par un tiers et une observation locale ont des forces probantes différentes.",
    steps: [
      step("Identifier", "Consigner les révisions du modèle, de l’export, du tokenizer, du moteur et de l’image, puis les GPU, la topologie, les types réellement employés et la route KServe."),
      step("Décrire", "Conserver la charge, les limites, le comptage des jetons, les arrivées, l’état initial, les bornes de mesure et les critères de réussite."),
      step("Relier", "Associer les valeurs rapportées aux observations et aux opérations qui les produisent. Répéter des comparaisons appariées pour connaître la variabilité.")
    ],
    example: "« 8 TB/s » est une spécification de bande passante du constructeur. « Lire 40 GB demanderait au moins 5 ms » est un calcul conditionnel. Une latence mesurée exige en plus un événement de départ, un événement d’arrivée, un système et des observations.",
    caveat: "L’atlas ne fournit pas de classement d’inférence reproduit sur les huit B300. Un résultat extérieur reste attaché à son matériel, ses entrées, sa qualité et son logiciel. La version installée de KServe et son intégration restent à établir pour le nœud cible.",
    aliases: ["preuve", "révision", "reproductibilité", "benchmark publié"], related: ["qualite", "charge-travail", "bande-passante"], sources: [bandwidth, ref("BI-G-OUTPUTS", "GuideLLM v0.8.1 · File-Based Outputs et Controlling Output File Size"), quality]
  }
]

export const lessons: Lesson[] = [...hardware, ...measurement]

export const papers: Paper[] = [
  {
    id: "papier-flashattention", title: "FlashAttention", year: "2022",
    question: "Peut-on accélérer l’attention dense exacte en changeant les échanges entre HBM et mémoire locale ?",
    method: "Dao et al. découpent les entrées en tuiles, maintiennent le softmax progressivement et recomputent certains intermédiaires pour la rétropropagation. Ils analysent les transferts mémoire puis comparent des implémentations sur GPU.",
    result: "À la figure 3, les auteurs rapportent jusqu’à 3× d’accélération du passage avant + arrière face à leur référence PyTorch sur A100 40 GB. Ils y utilisent un lot de 16, huit têtes de dimension 64, du dropout et un masque de remplissage. L’empreinte de leur attention croît linéairement avec la longueur de séquence à dimensions restantes fixes.",
    limit: "Pour N requêtes et N clés, l’attention dense traite un nombre de paires quadratique en N. Un pas de décodage à une seule requête lit au contraire une ligne de N scores. L’essai publié concerne les formes, le GPU et les logiciels de l’article. Un gain de service en décodage B300 requiert une mesure distincte.",
    source: ref("ATTF-FLASHATTENTION", "arXiv:2205.14135v2, 23 juin 2022 · §3.1, §4.3 figure 3 et annexe E, protocole"),
    related: ["flashattention", "bande-passante", "noyau-gpu"]
  },
  {
    id: "papier-formats-fp8", title: "FP8 Formats for Deep Learning", year: "2022",
    question: "Quels compromis de plage et de précision permettent à des tenseurs de tenir sur huit bits ?",
    method: "Micikevicius et al. spécifient E4M3 et E5M2. Ils étudient entraînement et inférence sur plusieurs modèles. Pour la PTQ étudiée, les poids utilisent des facteurs par canal et les activations des facteurs par tenseur.",
    result: "Dans le tableau 5, BERT Base sur SQuAD v1.1 obtient un F1 publié de 88,19 en référence 16 bits et de 88,09 avec E4M3. Pour GPT-3 126M sur WikiText-103, la perplexité passe de 19,01 à 19,43 dans les mêmes colonnes.",
    limit: "Ces deux évaluations emploient des métriques et jeux distincts. Elles caractérisent les réseaux et recettes du papier. Une égalité de largeur de stockage ne transfère pas ces résultats aux exports du catalogue.",
    source: ref("ACAD-FP8-FORMATS", "arXiv:2209.05433v2, 29 septembre 2022 · §3 tableau 1 et §4.2 tableau 5"),
    related: ["fp8", "ptq", "echelle", "qualite"]
  }
]
