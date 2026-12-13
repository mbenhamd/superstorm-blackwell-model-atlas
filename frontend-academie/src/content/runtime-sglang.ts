import type { Citation, Lesson } from "../types"
import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"

const processus = "sglang-processus"
const radix = "sglang-radixattention"
const overlap = "sglang-chevauchement"

const moteur: Citation = { id: "ACA-EXEC-SGL-ENGINE", at: "v1.0.0 · Engine, composants, communication ZeroMQ et _launch_subprocesses." }
const entree: Citation = { id: "ACA-EXEC-SGL-TOKENIZER", at: "v1.0.0 · _tokenize_one_request, _create_tokenized_object, _send_one_request et _handle_batch_output." }
const sortie: Citation = { id: "ACA-EXEC-SGL-DETOKENIZER", at: "v1.0.0 · event_loop et handle_batch_token_id_out, texte et identifiants de requête." }
const worker: Citation = { id: "ACA-EXEC-SGL-WORKER", at: "v1.0.0 · TpModelWorker.forward_batch_generation, appel au ModelRunner et échantillonnage éventuellement différé." }
const boucles: Citation = { id: "ACA-EXEC-SGL-LOOPS", at: "v1.0.0 · event_loop_normal, event_loop_overlap, launch_batch_sample_if_needed et _dispatch_event_loop_once." }
const relais: Citation = { id: "ACA-EXEC-SGL-RELAY", at: "v1.0.0 · resolve_forward_inputs, lecture du dernier identifiant échantillonné pour chaque emplacement du lot." }
const politique: Citation = { id: "ACA-EXEC-SGL-OVERLAP-FIELD", at: "v1.0.0 · champ disable_overlap_schedule, aide et valeur initiale." }
const article: Citation = { id: "AC-SGL-PAPER", at: "Zheng et al., arXiv v2 du 6 juin 2024, §3 et figure 3. Arbre, compteurs de références et éviction du prototype." }
const arbre: Citation = { id: "ACA-EXEC-SGL-RADIX", at: "v1.0.0 · RadixKey, RadixCache.match_prefix, _split_node, evict, inc_lock_ref et dec_lock_ref." }
const testArbre: Citation = { id: "ACA-EXEC-SGL-RADIX-TEST", at: "v1.0.0 · test_advanced_prefix_match_with_node_splits, test_page_alignment_boundary et test_lock_ref_operations." }
const fabrique: Citation = { id: "ACA-EXEC-SGL-CACHE-FACTORY", at: "v1.0.0 · default_radix_cache_factory et create_tree_cache, sélection du cache unifié et chemins spécialisés." }
const limitePrefixe: Citation = { id: "ACA-EXEC-SGL-PREFIX-LIMIT", at: "v1.0.0 · Req._compute_max_prefix_len, limite de longueur avant recherche du préfixe." }

export const lessons: Lesson[] = [
  {
    id: processus, chapter: "plateforme", title: "SGLang · suivre deux requêtes dans un lot",
    question: "Le GPU exécute un lot entier. Comment chaque client retrouve-t-il ses propres tokens ?",
    definition: "Dans le chemin texte ordinaire de SGLang, un identifiant de requête (rid) relie le texte reçu, la ligne de calcul et la réponse. Le gestionnaire de tokenisation transforme le texte en entiers. L’ordonnanceur regroupe les requêtes. Son exécutant du modèle calcule les scores sur le vocabulaire, puis choisit le token suivant avec les paramètres de chaque requête. Le gestionnaire de détokénisation reconstruit le texte.",
    steps: [
      { label: "Associer texte et identifiants", detail: "TokenizerManager crée un message avec le rid, les identifiants de tokens et les paramètres de génération. Dans le chemin HTTP simple, il partage le processus principal avec le serveur. Il communique avec l’ordonnanceur par messages entre processus via ZeroMQ.", lesson: "tokeniseur" },
      { label: "Choisir les lignes du lot", detail: "Le Scheduler peut admettre A et B ensemble pour leur préremplissage. À l’itération suivante, il forme le lot de décodage avec les séquences qui continuent. L’exécutant appelé par l’ordonnanceur utilise ModelRunner pour le passage avant du réseau, puis pour l’échantillonnage. Ces appels appartiennent au chemin du calcul, à l’intérieur du processus d’ordonnancement dans le cas à un rang.", lesson: "ordonnancement-continu" },
      { label: "Rendre les lignes aux clients", detail: "Le sous-processus DetokenizerManager reçoit les identifiants produits, conserve un état de décodage par requête et renvoie le texte accompagné des rid. TokenizerManager retrouve la requête en attente avec ce rid. La place de B dans le premier lot peut disparaître dès que B se termine." },
    ],
    example: "A contient trois tokens d’entrée et B deux. Le préremplissage traite cinq positions et fournit un premier token à chacun. Si seul A a besoin d’un deuxième token, le lot suivant consomme le premier token généré par A. Au total, six positions ont été traitées et trois tokens ont été produits.",
    caveat: "Le décompte suppose une génération causale ordinaire, un seul rang, aucun préfixe préchargé et une boucle synchrone. Les déploiements à plusieurs rangs, à tokeniseurs multiples ou à préremplissage séparé peuvent avoir d’autres processus. KServe porte le service. Sa version et l’intégration installée restent à identifier.",
    aliases: ["TokenizerManager", "DetokenizerManager", "TpModelWorker", "ModelRunner", "identifiant de requête", "rid"],
    related: ["sglang", "tokeniseur", "ordonnancement-continu", "prefill", "decode", overlap, "kserve"],
    sources: [moteur, entree, worker, sortie, boucles],
  },
  {
    id: radix, chapter: "plateforme", title: "SGLang · partager puis libérer une branche KV",
    question: "Quelles positions d’une nouvelle requête retrouvent leurs clés et valeurs, et quelles feuilles peuvent céder de la mémoire ?",
    definition: "RadixAttention indexe des préfixes de tokens pour retrouver les emplacements des clés et valeurs d’attention (KV) déjà calculées. Deux historiques peuvent partager un tronc, puis diverger. À partir du premier identifiant différent, le nouvel historique exige son propre calcul causal, même si des tokens ultérieurs sont à nouveau identiques.",
    steps: [
      { label: "Former la clé", detail: "Partir des identifiants dans l’ordre exact, avec le même modèle, le même adaptateur et le même espace de cache. Dans RadixKey, extra_key et cache_salt peuvent isoler les recherches. Une consigne visuellement identique peut produire un autre début après application du gabarit.", lesson: "cache-prefixe" },
      { label: "Trouver la frontière réutilisable", detail: "La recherche suit les segments du chemin et aligne la longueur sur page_size. Elle peut scinder un segment pour matérialiser le point de divergence. Sur la génération ordinaire étudiée, la requête plafonne sa recherche à la longueur d’entrée moins un afin de calculer les scores à la dernière position.", lesson: "arbre-radix" },
      { label: "Protéger puis évincer", detail: "Dans la classe RadixCache étudiée, prendre une référence sur un nœud incrémente aussi les compteurs de ses ancêtres jusqu’à la racine exclue. Quand la dernière référence est relâchée, le compteur du segment revient à zéro. Pour le retirer, il doit être une feuille éligible. Après le retrait, son parent peut devenir feuille à son tour." },
    ],
    example: "Le test amont insère [1,2,3,4,5,6,7,8] puis [1,2,9,10]. Deux positions coïncident et le cache détient dix positions distinctes. La recherche [1,2,3,4,999,1000] crée une frontière après 4. Le test vérifie les indices KV [10,20,30,40] et un total toujours égal à dix après la recherche. Les deux positions du suffixe restent à calculer.",
    caveat: "L’article de 2024 décrit des pages d’un token et une éviction de la feuille libérable la moins récemment utilisée. Le cas chiffré vient de la classe RadixCache testée en v1.0.0 avec une page synthétique de deux tokens. La fabrique du serveur choisit généralement UnifiedRadixCache et prévoit d’autres chemins pour certains états ou stockages. La politique de remplacement, page_size, l’alignement et la résidence dépendent du moteur réellement sélectionné.",
    aliases: ["RadixKey", "lock_ref", "cache_salt", "RadixAttention SGLang", "éviction des feuilles"],
    related: ["sglang", "arbre-radix", "cache-prefixe", "cache-kv", "cache-pagine", processus],
    sources: [article, testArbre, arbre, fabrique, limitePrefixe],
  },
  {
    id: overlap, chapter: "plateforme", title: "SGLang · chevaucher ordonnanceur CPU et calcul GPU",
    question: "Que peut préparer le CPU pendant que le GPU calcule un token dont la valeur est encore inconnue ?",
    definition: "Le chevauchement d’ordonnancement exploite deux ressources. Le processeur central (CPU) organise le lot et traite les résultats disponibles. Le processeur graphique (GPU) exécute le modèle. Le CPU peut préparer la structure d’un prochain lot avant de connaître tous ses tokens d’entrée. Chaque décodage doit cependant consommer l’identifiant réellement échantillonné à l’étape précédente.",
    steps: [
      { label: "Décaler le traitement des résultats", detail: "Dans la boucle normale, l’ordonnanceur lance le lot courant et traite son résultat dans le même tour. Dans la boucle avec chevauchement, le chemin courant lance le nouveau lot, conserve son résultat dans une file et traite ensuite le lot précédent. Certains tours doivent traiter le précédent plus tôt.", lesson: "ordonnancement-continu" },
      { label: "Retrouver le token sur le GPU", detail: "Pour le décodage ordinaire sans spéculation, le chemin resolve_forward_inputs peut rassembler les tokens produits dans un tampon GPU. Les indices d’emplacements associent chaque ligne du prochain lot à son token. Le CPU peut donc établir l’ordre des lignes pendant le calcul, sans deviner le résultat.", lesson: "decode" },
      { label: "Respecter les dépendances", detail: "Pour une génération avec grammaire sur ce chemin, les scores du modèle peuvent être prêts avant que les tokens autorisés soient connus. Le moteur peut différer l’échantillonnage jusqu’au traitement du résultat précédent. Un masque de vocabulaire périmé pourrait autoriser une continuation invalide." },
    ],
    example: "Trois préparations de 2 ms et trois calculs de 5 ms nécessitent 21 ms en série. Sur un calendrier idéal, les deux préparations suivantes tiennent dans deux calculs déjà en cours. Les calculs GPU restent ordonnés et finissent aux instants 7, 12 et 17 ms.",
    caveat: "Ces durées sont hypothétiques. La condition d’arrêt, les contraintes de grammaire, les transferts et les synchronisations peuvent réduire la portion masquée. En v1.0.0, hors désagrégation et avec un seul étage de calcul sur CUDA, le moteur choisit la boucle normale si le chevauchement est désactivé. Plusieurs étages de parallélisme par pipeline empruntent une boucle dédiée.",
    aliases: ["overlap scheduler", "FutureMap", "disable_overlap_schedule", "échantillonnage différé", "ordonnancement CPU/GPU"],
    related: ["sglang", processus, "ordonnancement-continu", "decode", "file-attente"],
    sources: [boucles, relais, worker, politique],
  },
]

function lignesDuLot(deuxContinuations: boolean): Visual {
  return {
    kind: "matrix", title: "Entrées du modèle et identifiants générés par requête",
    columns: ["Entrée au tour 1", "Sortie au tour 1", "Entrée au tour 2", "Sortie au tour 2"],
    rows: [
      { label: "rid A", cells: ["11 · 12 · 13", "41", "41", { text: "42", tone: "green" }] },
      { label: "rid B", cells: ["21 · 22", "51", deuxContinuations ? "51" : "Terminée", deuxContinuations ? { text: "52", tone: "green" } : "—"] },
    ],
  }
}

function recherchePrefixe(second: number, longueur: number): Visual {
  const valeurs = [1, second, 3, 4, 999, 1000]
  return {
    kind: "tokens", title: "Recherche de gauche à droite · pages de deux positions",
    lanes: [
      { label: "Branche longue résidente", cells: ["1", "2", "3", "4", "5", "6", "7", "8"] },
      { label: "Branche courte résidente", cells: ["1", "2", "9", "10"] },
      { label: "Requête de six tokens", cells: valeurs.map((id, i) => ({ text: String(id), tone: i < longueur ? "green" : "amber" })) },
      { label: "Travail sur la requête", cells: valeurs.map((_, i) => i < longueur ? "KV repris" : "À calculer") },
    ],
  }
}

function calendrier(chevauche: boolean): Visual {
  const cpu = chevauche ? [0, 2, 7] : [0, 7, 14]
  const gpu = chevauche ? [2, 7, 12] : [2, 9, 16]
  return {
    kind: "timeline", title: chevauche ? "Les calculs GPU s’enchaînent de 2 à 17 ms" : "Deux attentes de 2 ms entre calculs GPU · fin à 21 ms",
    unit: "ms", end: 21,
    lanes: [
      { label: "CPU · préparer", spans: cpu.map((start, i) => ({ start, end: start + 2, label: "Lot " + (i + 1), tone: "amber" })) },
      { label: "GPU · calculer", spans: gpu.map((start, i) => ({ start, end: start + 5, label: "Lot " + (i + 1), tone: "green" })) },
    ],
  }
}

export const cases: Record<string, CaseStudy> = {
  [processus]: {
    title: "Une ligne du lot arrive à sa limite de sortie", simple: "Faire varier le nombre de tokens demandés par B permet de voir où le moteur cesse de lui consacrer une ligne.",
    real: { title: "Les messages de l’Engine en v1.0.0", detail: "Le serveur associe le texte revenu du détokéniseur à l’état en attente correspondant à son rid. Le code de retour peut parcourir plusieurs rid dans un même message.", source: entree },
    setup: "A et B arrivent ensemble dans le même moteur. Les nombres sont des identifiants fictifs. Sans arrêt anticipé, A demande deux tokens. Le maximum de B varie. Aucun préfixe n’est réutilisé. On compte les positions utiles et on omet le remplissage des tenseurs.",
    states: [
      { label: "B demande un token", visual: lignesDuLot(false), operation: "Le lot de préremplissage contient trois positions de A et deux de B. Aux dernières positions respectives, l’échantillonnage donne 41 et 51. B a atteint sa limite. Au tour 2, le réseau lit 41 pour A et produit 42.", result: "A reçoit [41,42] et B [51]. Le modèle a traité 3 + 2 + 1 = 6 positions utiles pour produire trois tokens." },
      { label: "B demande deux tokens", visual: lignesDuLot(true), operation: "Les prompts et les identifiants du premier tour restent les mêmes dans cet exemple. B dispose encore d’une position de sortie. Au deuxième tour, le lot contient une ligne qui consomme 41 pour A et une ligne qui consomme 51 pour B.", result: "A reçoit [41,42] et B [51,52]. Le modèle a traité 3 + 2 + 2 = 7 positions utiles et produit quatre tokens. Les cinq tokens d’entrée sont identiques dans les deux cas." },
    ],
    insight: "Pour expliquer les dimensions d’un lot, compter séparément les requêtes actives, les positions de contexte que le modèle traite et les tokens générés. Pour rattacher une sortie à son client, suivre le rid dans les messages.",
    challenge: { question: "Après le préremplissage, faut-il repasser [11,12,13,41] au réseau pour obtenir le deuxième token de A ?", answer: "Avec le cache KV valide de A, la nouvelle entrée utile est 41. Le modèle consulte les clés et valeurs des trois positions d’entrée, calcule la nouvelle position et échantillonne 42. On compte donc une seule nouvelle position à ce tour." },
    source: moteur,
    code: { title: "Compter les positions utiles de chaque tour", language: "Python 3", snippet: [
      "prompts = {'A': [11, 12, 13], 'B': [21, 22]}", "for limite_b in (1, 2):",
      "    limites = {'A': 2, 'B': limite_b}", "    prefill = sum(len(ids) for ids in prompts.values())",
      "    decode = sum(n - 1 for n in limites.values())", "    print(limite_b, prefill, decode, prefill + decode, sum(limites.values()))",
    ].join("\n"), expected: "1 5 1 6 3\n2 5 2 7 4", why: "Les colonnes donnent la limite de B, les positions de préremplissage, celles de décodage, leur somme, puis le nombre de tokens générés. Le premier token de chaque réponse provient du préremplissage." },
  },
  [radix]: {
    title: "Déplacer la première divergence", simple: "Comparer deux requêtes de même longueur. Un seul identifiant change, mais il détermine quelles pages entières peuvent être reprises depuis le début.",
    real: { title: "Le test de scission de SGLang v1.0.0", detail: "Le test unitaire insère deux historiques dans un RadixCache simulé, vérifie dix positions distinctes puis recherche le plus long préfixe déjà en cache pour la séquence [1, 2, 3, 4, 999, 1000]. Il vérifie également que la recherche préserve le nombre total de positions.", source: testArbre },
    setup: "Même réplique, même espace de cache, pages de deux tokens, pas de spéculation. L’arbre contient les deux branches du test amont. Le premier état reprend sa requête. Le second modifie uniquement le deuxième identifiant. Le modèle est causal et le dernier token d’entrée doit être traité.",
    states: [
      { label: "Divergence à la position 5", visual: recherchePrefixe(2, 4), operation: "Les quatre premiers identifiants coïncident et forment deux pages complètes. Le test représente leurs emplacements KV par les indices 10, 20, 30, 40. Chacun désigne un emplacement, indépendamment de la valeur numérique du token.", result: "4 positions réutilisées sur 6. Le préremplissage traite [999,1000] en consultant le KV du préfixe. Si ce suffixe est ensuite inséré, il ajoute deux positions au total de dix." },
      { label: "Divergence à la position 2", visual: recherchePrefixe(8, 0), operation: "La requête commence maintenant par [1,8]. Les deux branches résidentes commencent par [1,2]. L’unique identifiant commun représente une demi-page. Les tokens 3 et 4 surviennent après la divergence et dépendent désormais d’un autre contexte.", result: "0 position réutilisable sur 6 pour ces pages. Les six positions passent en préremplissage, même si cinq identifiants sur six sont identiques à ceux de la première requête." },
    ],
    insight: "Pour diagnostiquer une faible réutilisation, examiner les identifiants à partir de la première position, la taille de page et la résidence sur la réplique. Le nombre de mots identiques ailleurs dans le prompt ne donne pas la longueur réutilisable.",
    challenge: { question: "Si le moteur passe à des pages d’un token dans le deuxième état, combien de positions faut-il calculer ?", answer: "L’identifiant initial 1 formerait une page entière. Dans les hypothèses du cas, il resterait 6 − 1 = 5 positions à traiter. Une différence d’espace de cache ferait disparaître aussi cette première correspondance." },
    source: testArbre,
    code: { title: "Recalculer la frontière du préfixe sur CPU", language: "Python 3", snippet: [
      "branches = [(1, 2, 3, 4, 5, 6, 7, 8), (1, 2, 9, 10)]", "page = 2", "",
      "def longueur_commune(a, b):", "    for i, (x, y) in enumerate(zip(a, b)):",
      "        if x != y:", "            return i", "    return min(len(a), len(b))", "",
      "for second in (2, 8):", "    requete = (1, second, 3, 4, 999, 1000)",
      "    commun = max(longueur_commune(requete, b) for b in branches)", "    borne = min(commun, len(requete) - 1)",
      "    repris = borne // page * page", "    print(commun, repris, len(requete) - repris)",
    ].join("\n"), expected: "4 4 2\n1 0 6", why: "Les trois nombres comptent le préfixe identique, la partie réutilisable après plafonnement et alignement, puis le travail restant. Le script suppose les deux branches résidentes dans le même espace et reproduit le calcul sur des entiers." },
  },
  [overlap]: {
    title: "Placer trois itérations sur deux ressources", simple: "Les trois calculs GPU exigent toujours quinze millisecondes dans l’exercice. La différence vient des intervalles où le GPU attend les décisions du CPU.",
    real: { title: "L’ordre des appels dans le Scheduler v1.0.0", detail: "La boucle avec chevauchement peut lancer un lot avant de traiter le résultat du précédent. La file de résultats et le relais par emplacement de requête permettent de distinguer la décision CPU sur la composition du lot et la disponibilité de son entrée GPU.", source: boucles },
    setup: "Calendrier construit, pour trois itérations de décodage d’un lot qui reste actif. Chaque préparation CPU dure 2 ms et chaque calcul GPU 5 ms, échantillonnage compris. Les copies, le traitement des résultats et les autres surcoûts ont ici une durée nulle. Les temps commencent à la première préparation.",
    states: [
      { label: "En série", visual: calendrier(false), operation: "Préparer le lot 1 entre 0 et 2, exécuter le calcul de 2 à 7, puis seulement préparer le lot 2 de 7 à 9. On répète cette alternance pour le lot 3.", result: "Les trois sorties sont prêtes à 7, 14 et 21 ms. Le GPU travaille 15 ms sur 21, les six autres millisecondes sont consacrées aux préparations." },
      { label: "Préparation anticipée", visual: calendrier(true), operation: "Pendant le premier calcul, le CPU utilise 2 à 4 ms pour préparer les emplacements du lot 2. À 7 ms, le token produit peut alimenter son calcul. Le CPU prépare le troisième lot entre 7 et 9 ms pendant le deuxième calcul.", result: "Les sorties sont prêtes à 7, 12 et 17 ms. Deux préparations de 2 ms disparaissent du chemin critique. Le premier résultat sort toujours à 7 ms, avec le même travail CPU et GPU total." },
    ],
    insight: "Sur une trace, chercher les intervalles pendant lesquels le GPU attend la préparation CPU et vérifier si les données nécessaires existent déjà. Un pourcentage global d’utilisation ne suffit pas pour attribuer un retard à l’ordonnanceur.",
    challenge: { question: "Si la préparation de chaque lot doit attendre le résultat complet du précédent sur CPU, combien de temps subsiste-t-il à masquer dans ce calendrier ?", answer: "Aucune des deux préparations suivantes ne peut se dérouler pendant le calcul qui la précède. Le calendrier revient à 21 ms. Une dépendance qui ne retarde que l’échantillonnage laisserait une partie de la préparation anticipable." },
    source: boucles,
    code: { title: "Calculer les deux calendriers idéalisés", language: "Python 3", snippet: [
      "cpu, gpu = 2, 5", "for lots in (1, 2, 3):", "    serie = lots * (cpu + gpu)",
      "    pipeline = cpu + gpu + (lots - 1) * max(cpu, gpu)", "    print(lots, serie, pipeline)",
    ].join("\n"), expected: "1 7 7\n2 14 12\n3 21 17", why: "Après une première sortie à 2 + 5 ms, l’exercice idéal ajoute cinq millisecondes par lot. La formule suppose deux ressources, des tâches uniformes et aucune attente supplémentaire. Le terme pipeline désigne ici ce calcul à deux étapes sur CPU et GPU." },
  },
}

export const guides: Record<string, VisualGuide> = {
  [processus]: {
    title: "De deux textes à deux réponses identifiables", source: moteur,
    steps: [
      { label: "Encoder les deux prompts", visual: {
        kind: "tokens", title: "Un identifiant de requête accompagne chaque séquence",
        lanes: [{ label: "rid A · trois tokens", cells: ["11", "12", "13"] }, { label: "rid B · deux tokens", cells: ["21", "22"] }],
      }, explanation: "Les entiers viennent ici d’un vocabulaire fictif. La tokenisation produit cinq positions au total. L’identifiant rid A ou rid B est une métadonnée de routage qui accompagne la séquence et ne compte pas comme un token de plus." },
      { label: "Former le lot et échantillonner", visual: {
        kind: "matrix", title: "La dernière position de chaque prompt fournit les scores du prochain token",
        columns: ["Positions du prompt", "Dernier identifiant lu", "Identifiant échantillonné"],
        rows: [{ label: "Ligne de A", cells: ["3", "13", "41"] }, { label: "Ligne de B", cells: ["2", "22", "51"] }],
      }, explanation: "L’ordonnanceur transmet le lot au worker. Le passage avant construit le contexte de chaque séquence et produit les scores appelés logits. L’échantillonnage donne un identifiant par séquence active. Les tokens 41 et 51 appartiennent à deux historiques distincts." },
      { label: "Reconstituer les flux", visual: {
        kind: "graph", title: "Le rid relie chaque sortie au bon client",
        nodes: [{ id: "lot", label: "Sorties A et B", row: 0, column: 0 }, { id: "a", label: "État texte A", row: 0, column: 1 }, { id: "b", label: "État texte B", row: 1, column: 1 }, { id: "clientA", label: "Client A", row: 0, column: 2 }, { id: "clientB", label: "Client B", row: 1, column: 2 }],
        edges: [{ from: "lot", to: "a", label: "rid A · token 41" }, { from: "lot", to: "b", label: "rid B · token 51" }, { from: "a", to: "clientA", label: "Fragment associé à A" }, { from: "b", to: "clientB", label: "Fragment associé à B" }],
      }, explanation: "DetokenizerManager décode les sorties en conservant l’état de texte par requête. Le message revient à TokenizerManager, qui réveille le bon destinataire. Un fragment de texte visible peut couvrir plusieurs tokens. Le nombre de fragments HTTP et le nombre de tokens relèvent de compteurs différents." },
    ],
  },
  [radix]: {
    title: "Suivre une scission et les références sur l’arbre", source: testArbre,
    steps: [
      { label: "Insérer deux historiques", visual: {
        kind: "graph", title: "Dix positions KV résidentes pour deux historiques de longueurs huit et quatre",
        nodes: [{ id: "racine", label: "Racine", row: 0, column: 0 }, { id: "tronc", label: "[1,2]", row: 0, column: 1 }, { id: "long", label: "[3,4,5,6,7,8]", row: 0, column: 2 }, { id: "court", label: "[9,10]", row: 1, column: 2 }],
        edges: [{ from: "racine", to: "tronc", label: "Tronc partagé · 2 positions" }, { from: "tronc", to: "long", label: "Suffixe long · 6 positions" }, { from: "tronc", to: "court", label: "Suffixe court · 2 positions" }],
      }, explanation: "Lire du nœud racine vers une feuille et concaténer les segments pour retrouver chaque historique. Les deux premières positions sont partagées. L’arbre détient 2 + 6 + 2 = 10 positions KV distinctes, contre 12 positions en additionnant les longueurs des deux historiques." },
      { label: "Scinder après le token 4", visual: {
        kind: "graph", title: "La recherche matérialise un segment [3,4] et retrouve quatre indices",
        nodes: [{ id: "tronc", label: "[1,2]", row: 0, column: 0, tone: "green" }, { id: "partage", label: "[3,4]", row: 0, column: 1, tone: "green" }, { id: "court", label: "[9,10]", row: 1, column: 1 }, { id: "fin", label: "[5,6,7,8]", row: 0, column: 2 }],
        edges: [{ from: "tronc", to: "partage", label: "Chemin retrouvé · indices KV 10,20 puis 30,40" }, { from: "tronc", to: "court", label: "Autre branche existante" }, { from: "partage", to: "fin", label: "Ancienne continuation" }],
      }, explanation: "Pour [1,2,3,4,999,1000], la recherche s’arrête avant 999. Dans le test, scinder modifie l’index et préserve le total de dix positions KV. Ajouter les deux nouveaux KV de [999,1000] demande un passage avant, puis une insertion sur une nouvelle branche sous [3,4]." },
      { label: "Choisir une feuille libérable", visual: {
        kind: "matrix", title: "Après insertion du suffixe, une requête tient une référence sur [999,1000]",
        columns: ["Références", "Type de nœud", "Éviction immédiate"],
        rows: [
          { label: "[1,2]", cells: ["1", "Interne", "Protégé"] }, { label: "[3,4]", cells: ["1", "Interne", "Protégé"] },
          { label: "[5,6,7,8]", cells: ["0", "Feuille", { text: "Éligible · 4 KV", tone: "green" }] },
          { label: "[9,10]", cells: ["0", "Feuille", { text: "Éligible · 2 KV", tone: "green" }] },
          { label: "[999,1000]", cells: ["1", "Feuille", "Protégé"] },
        ],
      }, explanation: "Cette dernière scène est une extension pédagogique du test, avec une seule référence active. Elle se propage de [999,1000] jusqu’à [1,2]. Pour récupérer des emplacements, l’éviction choisit parmi les deux feuilles libres selon sa politique. Libérer la référence rend aussi [999,1000] éligible. Un nœud interne dont les enfants résident encore attend de devenir feuille." },
    ],
  },
  [overlap]: {
    title: "Localiser le travail indépendant puis la dépendance de token", source: boucles,
    steps: [
      { label: "Voir les bulles GPU", visual: calendrier(false), explanation: "Chaque bande correspond à une ressource et chaque intervalle coloré à son temps d’occupation. Après le premier calcul, le GPU attend de 7 à 9 ms puis de 14 à 16 ms. Ces deux intervalles dépendent uniquement de la préparation du lot dans ce scénario." },
      { label: "Préparer avant la fin du calcul", visual: calendrier(true), explanation: "Le CPU connaît les emplacements du lot suivant. Il prépare ce qui ne dépend pas encore de la valeur du token. Le second calcul GPU démarre quand celui du premier lot a produit son identifiant à 7 ms. Les calculs GPU restent séquentiels." },
      { label: "Relire les bonnes lignes", visual: {
        kind: "matrix", title: "Deux requêtes changent d’ordre · lecture du tampon GPU par emplacement",
        columns: ["Emplacement de requête", "Dernier token publié", "Entrée du prochain calcul"],
        rows: [{ label: "Nouvelle ligne 0 · B", cells: ["8", "51", "51"] }, { label: "Nouvelle ligne 1 · A", cells: ["3", "41", "41"] }],
      }, explanation: "Exemple d’indices. Le premier lot a publié 41 à l’emplacement 3 de A et 51 à l’emplacement 8 de B. Le CPU peut choisir le nouvel ordre [8,3]. La lecture de ces emplacements au moment du passage avant fournit [51,41]. Copier l’ordre du lot précédent inverserait les deux historiques." },
      { label: "Attendre la grammaire", visual: {
        kind: "graph", title: "Deux données doivent être prêtes pour échantillonner sous contrainte",
        nodes: [{ id: "avant", label: "Calcul GPU", row: 0, column: 0 }, { id: "precedent", label: "Token précédent", row: 1, column: 0 }, { id: "scores", label: "Scores du modèle", row: 0, column: 1 }, { id: "masque", label: "Tokens autorisés", row: 1, column: 1 }, { id: "sample", label: "Échantillonner", row: 0, column: 2 }],
        edges: [{ from: "avant", to: "scores", label: "Calcul des logits" }, { from: "precedent", to: "masque", label: "Avancer la grammaire" }, { from: "scores", to: "sample", label: "Pondérations" }, { from: "masque", to: "sample", label: "Contrainte à jour" }],
      }, explanation: "Pour la génération ordinaire avec grammaire, le worker peut rendre les scores et une opération d’échantillonnage différée. La boucle traite le résultat précédent puis lance cette opération. Elle peut anticiper le passage avant tout en attendant le bon ensemble de tokens autorisés." },
    ],
  },
}
