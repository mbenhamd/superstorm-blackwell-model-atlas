import type { CaseStudy } from "./types"
import {
  ask,
  bars,
  cell,
  drawing,
  lanes,
  matrix,
  python,
  real,
  ref,
  state,
  time,
} from "./hardware-visuals"

const gemm = ref(
  "ACAD-GEMM",
  "NVIDIA Matrix Multiplication Background · §2, formule 2MNK et §2.1, tuiles de sortie",
)
const kernel = ref(
  "ATTQ-V-NV-CUTLASS-STABLE",
  "vLLM v0.31.0 · process_weights_after_loading, pad_nvfp4_weight_for_cutlass et slice_nvfp4_output",
)
const flash = ref("ATTF-FLASHATTENTION", "Dao et al., arXiv v2 · §3.1, algorithme 1, calcul par blocs")
const graphs = ref(
  "ACAD-CUDA-GRAPHS",
  "CUDA Programming Guide · §4.2.2, Building and Running Graphs, instanciation et lancement",
)
const links = ref(
  "FP8H-BWULTRA",
  "Inside NVIDIA Blackwell Ultra · NVLink 5 Specifications, convention bidirectionnelle",
)
const nccl = ref(
  "ACAD-NCCL",
  "NCCL Collective Operations · ReduceScatter, AllGather, équivalence avec AllReduce",
)
const parallel = ref(
  "ACAD-VLLM-PP",
  "vLLM v0.34.0 · Single-node deployment, exemples OPT-13B et TP4 / PP2",
)
const dp = ref(
  "TOPR-V-DP",
  "vLLM v0.31.0 · Data Parallel Deployment, independent KV cache et load balancing",
)
const ep = ref(
  "ACAD-VLLM-EP",
  "vLLM v0.34.0 · Layer Behavior with EP Enabled, exemple DeepSeek-V3-0324 à huit rangs",
)
const cp = ref("ACAD-VLLM-CP", "vLLM v0.34.0 · Decode Context Parallel, étude de cas Qwen3-235B-A22B")
export const compute: Record<string, CaseStudy> = {
  gemm: {
    simple:
      "Une matrice est un tableau rectangulaire. Pour calculer une case du produit, on suit une ligne du premier tableau et une colonne du second, on multiplie les nombres qui se font face puis on les additionne.",
    real: real(
      "Les tuiles de sortie dans le guide de NVIDIA",
      "Le guide GEMM décrit comment un groupe de threads calcule un rectangle du résultat en réutilisant des portions des matrices d’entrée. Le petit produit ci-dessous montre quelles cases dépendent du même poids.",
      gemm,
    ),
    title: "Prédire quelles cases changent quand un poids change",
    setup:
      "Deux positions ont pour vecteurs [2, 1] et [0, 3]. Les colonnes de poids sont initialement [1, 4] et [3, 2]. On suit la contribution de la première composante au second canal.",
    states: [
      state(
        "Poids initial 3",
        drawing(
          "gemm-avant",
          "Une ligne rencontre deux colonnes de poids",
          "Les vecteurs 2,1 et 0,3 multipliés par les colonnes 1,4 et 3,2 donnent les sorties 6,8 et 12,6.",
        ),
        "Pour la première position, la deuxième sortie vaut 2 × 3 + 1 × 2 = 8. Pour la seconde position, le même canal donne sa propre sortie, 0 × 3 + 3 × 2 = 6.",
        "La matrice de sortie a pour lignes [6, 8] et [12, 6].",
      ),
      state(
        "Remplacer 3 par 5",
        drawing(
          "gemm-apres",
          "Le poids change une seule valeur de sortie",
          "Un seul poids de la seconde colonne passe à 5. La première sortie du second canal devient 12. La seconde demeure 6.",
        ),
        "L’écart de poids est +2. Son effet vaut l’entrée de la ligne multipliée par +2. Première position, +4. Seconde, 0. La première colonne de poids est intacte.",
        "La sortie devient [6, 12] et [12, 6].",
      ),
    ],
    insight:
      "Toutes les lignes lisent les mêmes colonnes de poids. Une même modification peut avoir des effets très différents suivant l’entrée de chaque position.",
    challenge: ask(
      "Avec une troisième position [−1, 2], de combien changerait son deuxième canal ?",
      "Il baisserait de 2. Seule sa première composante multiplie le poids modifié, donc l’écart vaut −1 × 2.",
    ),
    source: gemm,
    code: python(
      "Multiplier deux matrices sans bibliothèque",
      `entrees = [[2, 1], [0, 3]]
for poids in ([[1, 3], [4, 2]], [[1, 5], [4, 2]]):
    sortie = [[sum(a*b for a, b in zip(ligne, col))
               for col in zip(*poids)] for ligne in entrees]
    print(sortie)`,
      "[[6, 8], [12, 6]]\n[[6, 12], [12, 6]]",
      "zip(*poids) fournit les colonnes. Chaque somme produit une seule case de sortie.",
    ),
  },
  "noyau-gpu": {
    simple:
      "Un noyau est un programme exécuté sur le GPU. Il peut demander que les nombres soient rangés en groupes complets. Le chargeur peut alors ajouter des zéros autour des données utiles.",
    real: real(
      "Le chemin CUTLASS pour NVFP4 dans vLLM",
      "Le code de vLLM v0.31.0 remplit les poids et réorganise les facteurs de bloc au chargement. Lors du calcul il remplit l’entrée quantifiée en conséquence et découpe la sortie aux dimensions utiles.",
      kernel,
    ),
    title: "Remplir une ligne jusqu’au bord d’une tuile",
    setup:
      "Notre noyau pédagogique accepte des groupes de quatre composantes. Il doit calculer le produit de x = [2, 3, 4] et w = [5, 6, 7]. La taille quatre illustre le principe et ne spécifie aucun alignement CUTLASS.",
    states: [
      state(
        "Produit logique à trois composantes",
        lanes(
          "Les trois contributions demandées",
          ["Entrée", "2", "3", "4"],
          ["Poids", "5", "6", "7"],
          ["Produits", "10", "18", "28"],
        ),
        "Le contrat mathématique porte sur trois paires. Leur somme vaut 56. Tel quel, ce rangement ne forme aucun groupe complet de quatre.",
        "3 valeurs utiles sur chaque ligne.",
      ),
      state(
        "Entrée préparée pour le noyau",
        lanes(
          "Même produit avec un groupe physique complet",
          ["Entrée", "2", "3", "4", cell("0", "muted")],
          ["Poids", "5", "6", "7", cell("0", "muted")],
          ["Produits", "10", "18", "28", cell("0", "muted")],
        ),
        "Chaque ligne physique occupe quatre emplacements. Le dernier produit vaut zéro et peut participer au calcul sans modifier la sortie.",
        "56 après remplissage. Une case sur quatre sert uniquement à satisfaire le contrat de rangement.",
      ),
    ],
    insight:
      "Une taille sérialisée ou un type FP4 ne dit pas quel noyau a réellement tourné. Son contrat de forme et la préparation de ses opérandes comptent aussi.",
    challenge: ask(
      "Pour neuf composantes utiles et la même règle de groupes de quatre, combien d’emplacements physiques ?",
      "Trois groupes, donc douze emplacements. Les trois derniers zéros n’ajoutent rien au produit.",
    ),
    source: kernel,
  },
  flashattention: {
    simple:
      "Pour calculer une moyenne pondérée, on n’a pas besoin d’étaler tous les poids sur une immense feuille si l’on sait combiner les résultats de plusieurs petits rectangles.",
    real: real(
      "Les blocs de FlashAttention",
      "L’algorithme 1 de Dao et al. travaille sur des blocs de requêtes et de clés en mémoire locale, puis met à jour les statistiques et les sorties. Le tuilage conserve toutes les interactions permises par le masque.",
      flash,
    ),
    title: "Quelles paires une tuile de 2 × 2 fait-elle disparaître ?",
    setup:
      "Quatre requêtes et quatre clés, sans masque. Les 16 scores valent zéro, donc les poids de chacune des quatre clés sont égaux. Les valeurs sont 2, 6, 4 et 12.",
    states: [
      state(
        "Table complète",
        drawing(
          "attention-entier",
          "Seize interactions matérialisées",
          "Une grille de quatre requêtes par quatre clés contient seize scores nuls. Chaque ligne lit les quatre valeurs.",
        ),
        "Une ligne a quatre exponentielles égales à 1. Son numérateur est 2 + 6 + 4 + 12 = 24, son dénominateur 4. La table complète a 16 cases.",
        "Pour chaque requête, la sortie vaut 24/4 = 6.",
      ),
      state(
        "Table parcourue par quartiers",
        drawing(
          "attention-tuiles",
          "Quatre tuiles couvrent la même grille",
          "Quatre rectangles de deux lignes et deux colonnes couvrent exactement les seize paires. Deux tuiles successives complètent chaque groupe de requêtes.",
        ),
        "Pour les deux premières lignes, la tuile de gauche apporte (8, 2) au couple (numérateur, dénominateur), celle de droite (16, 2). On fait de même sur les deux lignes suivantes.",
        "Toujours 16 paires. Seulement quatre scores dans la tuile locale à un instant donné. (8 + 16)/(2 + 2) = 6.",
      ),
    ],
    insight:
      "L’intérêt porte sur les déplacements et le stockage des intermédiaires. Lorsque les maxima des blocs diffèrent, il faut aussi les remettre à la même échelle avant de les additionner.",
    challenge: ask(
      "Omettre les deux clés de droite donnerait-il encore la sortie exacte ?",
      "Non. Il resterait 8/2 = 4. Le découpage conserve les quatre tuiles, tandis que sauter des tuiles change ici le calcul.",
    ),
    source: flash,
  },
  "cuda-graph": {
    simple:
      "Une même suite d’opérations peut être préparée une fois puis redemandée en une seule soumission. Le gain potentiel apparaît quand le temps économisé à chaque répétition rembourse la préparation.",
    real: real(
      "L’instanciation et le rejeu dans CUDA",
      "Le guide de programmation CUDA sépare la construction du graphe, l’instanciation d’un exécutable et ses lancements. Il décrit aussi les conditions de mise à jour d’un graphe déjà instancié.",
      graphs,
    ),
    title: "Combien de répétitions remboursent la préparation ?",
    setup:
      "Maquette de coût côté CPU uniquement. Trois soumissions individuelles coûtent chacune 2 µs. Préparer l’exécutable coûte 20 µs une fois et le soumettre coûte 2 µs par pas. Le travail GPU reste identique.",
    states: [
      state(
        "Deux pas identiques",
        bars("Coût total de soumission CPU", "µs", 65, ["Appels séparés", 12], ["Graphe", 24, "amber"]),
        "Sans graphe, 2 × 3 × 2 = 12 µs. Avec graphe, 20 + 2 × 2 = 24 µs. La préparation domine encore.",
        "Le graphe coûte ici 12 µs de plus.",
      ),
      state(
        "Dix pas identiques",
        bars(
          "Le coût initial est réparti sur dix pas",
          "µs",
          65,
          ["Appels séparés", 60],
          ["Graphe", 40, "green"],
        ),
        "Le calcul des coûts devient 10 × 6 contre 20 + 10 × 2. Les trente opérations GPU sont toujours requises, seul leur mode de soumission change.",
        "20 µs de CPU économisées dans ce modèle.",
      ),
    ],
    insight:
      "La différence par pas vaut 4 µs. Le point d’équilibre est 20/4 = 5 pas. Une durée de requête demanderait aussi les temps GPU, les synchronisations et les recouvrements.",
    challenge: ask(
      "Et si la forme change toutes les quatre répétitions et force une nouvelle préparation ?",
      "Chaque série coûte 20 + 4 × 2 = 28 µs avec graphe, contre 24 µs sans graphe. Ce modèle ne rembourse pas l’instanciation.",
    ),
    source: graphs,
  },
  nvlink: {
    simple:
      "Une liaison peut transporter des octets dans les deux sens en même temps. Quand une fiche additionne les deux sens, le chiffre obtenu ne décrit pas la vitesse d’un seul envoi.",
    real: real(
      "Les 18 liens de Blackwell Ultra",
      "NVIDIA donne 18 liens de 100 GB/s bidirectionnels et un total de 1,8 TB/s bidirectionnel par GPU. Le cas utilise volontairement une liaison abstraite plus petite pour distinguer temps et volume cumulé.",
      links,
    ),
    title: "Échanger deux messages de 4 GB",
    setup:
      "Deux GPU, un chemin idéal offrant 40 GB/s dans chaque sens simultanément. Latences fixes et contention sont négligées. Chaque GPU doit remettre exactement 4 GB à l’autre.",
    states: [
      state(
        "Le retour attend l’aller",
        time(
          "Deux transferts séquentiels",
          "ms",
          200,
          ["A → B", [0, 100, "4 GB"]],
          ["B → A", [100, 200, "4 GB", "green"]],
        ),
        "Un transfert occupe 4/40 s = 100 ms. Le retour ne commence qu’après la fin du premier.",
        "8 GB échangés en 200 ms, soit 40 GB/s cumulés.",
      ),
      state(
        "Les deux sens se chevauchent",
        time(
          "Chaque direction garde son propre débit",
          "ms",
          200,
          ["A → B", [0, 100, "4 GB"]],
          ["B → A", [0, 100, "4 GB", "green"]],
        ),
        "Les mêmes messages utilisent maintenant leurs sens respectifs sur la même fenêtre. Chaque message met encore 100 ms.",
        "8 GB en 100 ms, soit 80 GB/s cumulés et 40 GB/s par direction.",
      ),
    ],
    insight:
      "Pour un volume qui circule uniquement de A vers B, le plafond pertinent est celui de ce sens. Les chiffres publiés pour la HBM concernent une autre interface.",
    challenge: ask(
      "Si B doit retourner 8 GB et A en envoyer 4, quel temps minimal en duplex dans cette maquette ?",
      "max(4/40, 8/40) = 0,2 s. Les 100 dernières millisecondes n’occupent plus que le retour B → A.",
    ),
    source: links,
    code: {
      title: "Lire la topologie visible entre GPU",
      language: "Shell · hôte NVIDIA",
      snippet: `nvidia-smi topo -m`,
      expected:
        "Sur un hôte NVIDIA doté du pilote et de la commande, la matrice identifie les chemins visibles. Dans sa légende, NV suivi d’un nombre indique des liens NVLink groupés.",
      why: "Inspecter la paire de GPU concernée. La topologie décrit un chemin, mesurer son débit demande un transfert chronométré.",
    },
  },
  collectives: {
    simple:
      "Si deux cartes ont calculé chacune un bout des mêmes sommes, elles doivent convenir de qui recevra quels résultats. Distribuer les sommes entre cartes ou les recopier partout change le volume à conserver.",
    real: real(
      "La décomposition de AllReduce dans NCCL",
      "Le guide NCCL indique que ReduceScatter suivi de AllGather équivaut à AllReduce. Après la première opération chaque rang possède une partie de la réduction. La seconde met les parties bout à bout sur chaque rang.",
      nccl,
    ),
    title: "À quel moment chaque carte possède-t-elle la somme entière ?",
    setup:
      "Les contributions de quatre positions valent [1, 2, 3, 4] sur A et [10, 20, 30, 40] sur B. La réduction demandée est la somme position par position.",
    states: [
      state(
        "S’arrêter après ReduceScatter",
        lanes(
          "Résultat réduit, puis réparti à parts égales",
          ["GPU A", "11", "22"],
          ["GPU B", "33", "44"],
        ),
        "La position 3 vaut 3 + 30 = 33. L’ordre prévu attribue les positions 1 et 2 à A et les positions 3 et 4 à B.",
        "Quatre résultats uniques. Deux emplacements finaux par rang.",
      ),
      state(
        "Ajouter AllGather",
        lanes(
          "Même ordre des positions sur chaque carte",
          ["GPU A", "11", "22", cell("33", "green"), cell("44", "green")],
          ["GPU B", cell("11", "green"), cell("22", "green"), "33", "44"],
        ),
        "A reçoit le morceau de B et B reçoit celui de A. La somme a déjà eu lieu, les valeurs sont seulement rassemblées.",
        "Les deux rangs possèdent maintenant [11, 22, 33, 44], soit quatre emplacements par rang.",
      ),
    ],
    insight:
      "Si la prochaine couche travaille directement sur le morceau local, réunir d’abord tout le tableau peut imposer une communication superflue.",
    challenge: ask(
      "Quel résultat donnerait AllGather directement sur les contributions initiales ?",
      "Huit valeurs par rang, [1, 2, 3, 4, 10, 20, 30, 40]. AllGather concatène les contributions sans les additionner.",
    ),
    source: nccl,
  },
  tp: {
    simple:
      "Deux cartes peuvent calculer une même couche ensemble. Selon l’endroit où l’on coupe le tableau de poids, chacune termine une sortie entière ou fournit une contribution à toutes les sorties.",
    real: real(
      "OPT-13B en parallélisme tensoriel dans vLLM",
      "Le guide vLLM v0.34.0 illustre le paramètre tensor_parallel_size avec OPT-13B sur quatre GPU et cite l’algorithme de Megatron-LM. L’exemple à deux cartes isole la conséquence de l’axe choisi.",
      parallel,
    ),
    title: "Couper exactement les mêmes poids dans deux directions",
    setup:
      "Entrée [2, 3]. La matrice a deux lignes de poids [1, 4] et [5, 2]. La couche attend une paire de sorties dans l’ordre des colonnes.",
    states: [
      state(
        "Une colonne par rang",
        lanes(
          "Chaque carte calcule une sortie complète",
          ["GPU A", "colonne [1, 5]", "2×1 + 3×5 = 17"],
          ["GPU B", "colonne [4, 2]", "2×4 + 3×2 = 14"],
          ["Assemblage", "[17] suivi de [14]"],
        ),
        "Les deux cartes lisent l’entrée entière. Les colonnes correspondent à des sorties différentes, leurs résultats doivent être rangés côte à côte.",
        "Sortie [17, 14].",
      ),
      state(
        "Une ligne par rang",
        lanes(
          "Chaque carte contribue aux deux sorties",
          ["GPU A", "2 × [1, 4]", "[2, 8]"],
          ["GPU B", "3 × [5, 2]", "[15, 6]"],
          ["Réduction", "[2+15, 8+6]", cell("[17, 14]", "green")],
        ),
        "Chaque carte lit une seule composante d’entrée. Les produits touchent désormais les mêmes colonnes, leurs contributions doivent être additionnées.",
        "Même sortie. La communication a changé de sens mathématique.",
      ),
    ],
    insight:
      "Ce que demande la couche suivante décide aussi si la sortie doit déjà être complète sur tous les rangs. Le seul degré TP ne décrit pas tous les échanges.",
    challenge: ask(
      "Si on concatène [2, 8] et [15, 6] dans le second cas, pourquoi le calcul est-il inachevé ?",
      "On conserve quatre termes partiels. La couche demande deux sommes, une par colonne de poids.",
    ),
    source: parallel,
  },
  dp: {
    simple:
      "Deux copies du modèle peuvent répondre à deux questions différentes en même temps. Une copie qui a déjà lu un document peut en garder le début, alors que l’autre copie doit encore le lire.",
    real: real(
      "Le cache par moteur DP dans vLLM",
      "Le guide Data Parallel Deployment précise que chaque moteur DP possède son propre cache KV. Le guide évoque un routage sensible au cache. Dans cette révision, l’équilibreur interne décrit utilise les files de requêtes en cours et en attente. L’atelier compare deux décisions de routage possibles.",
      dp,
    ),
    title: "Envoyer une question à la copie libre ou à la copie préparée",
    setup:
      "Modèle dense, deux répliques indépendantes. La question reprend quatre blocs d’un document connus seulement de A, puis ajoute un bloc. Chaque bloc à lire demande 2 ms dans cette maquette. A finit un autre travail à 3 ms, B est libre à 0.",
    states: [
      state(
        "Envoyer vers B",
        time(
          "Lecture sur la copie libre",
          "ms",
          10,
          ["GPU A", [0, 3, "occupé", "muted"]],
          ["GPU B", [0, 8, "4 anciens blocs"], [8, 10, "+1", "green"]],
        ),
        "B commence sans attendre. Son cache local ne contient aucune page du document. Il doit construire les cinq blocs.",
        "Fin de lecture à 10 ms.",
      ),
      state(
        "Envoyer vers A",
        time(
          "Réutilisation sur la copie occupée",
          "ms",
          10,
          ["GPU A", [0, 3, "occupé", "muted"], [3, 5, "+1", "green"]],
          ["GPU B"],
        ),
        "A commence à 3 ms et retrouve les quatre premiers blocs dans son cache. Il suffit de traiter le cinquième.",
        "Fin de lecture à 5 ms, malgré les 3 ms d’attente.",
      ),
    ],
    insight:
      "A économise 4 × 2 = 8 ms de lecture. À 8 ms d’attente, les deux choix finiraient à 10 ms. En dessous de ce seuil, A termine plus tôt. Un service réel doit encore intégrer la génération et le routage.",
    challenge: ask(
      "Si A reste occupé jusqu’à 9 ms, quel choix termine la lecture le plus tôt ?",
      "B termine à 10 ms. A terminerait à 11 ms. L’affinité de cache cesse ici de compenser la file.",
    ),
    source: dp,
  },
  ep: {
    simple:
      "Une couche peut contenir plusieurs spécialistes. Le routeur choisit lesquels travaillent sur chaque jeton. Si tous les jetons réclament le même spécialiste, une autre carte peut rester libre.",
    real: real(
      "Les experts séparés de DeepSeek-V3-0324",
      "Dans l’exemple du guide vLLM v0.34.0, les poids d’attention sont répliqués et les poids d’experts répartis entre huit GPU. Le mécanisme de distribution envoie les activations vers les experts choisis.",
      ep,
    ),
    title: "Où apparaît le retard lorsque le routage se concentre ?",
    setup:
      "Deux experts A et B, un par GPU. Quatre jetons arrivent ensemble. Pour isoler la répartition, on suppose un seul expert par jeton, 1 ms par jeton traité en série sur son expert, communications négligées.",
    states: [
      state(
        "Deux jetons par expert",
        time(
          "Routage équilibré",
          "ms",
          4,
          ["Expert A", [0, 1, "J1"], [1, 2, "J2"]],
          ["Expert B", [0, 1, "J3", "green"], [1, 2, "J4", "green"]],
        ),
        "A travaille sur J1 et J2 pendant que B travaille sur J3 et J4. Les deux experts terminent ensemble.",
        "Le lot peut continuer après 2 ms.",
      ),
      state(
        "Déplacer J3 vers A",
        time(
          "Un seul choix du routeur change",
          "ms",
          4,
          ["Expert A", [0, 1, "J1"], [1, 2, "J2"], [2, 3, "J3", "amber"]],
          ["Expert B", [0, 1, "J4", "green"]],
        ),
        "Un choix de routage déplace une unité de travail vers A. Pour réunir le lot complet il faut attendre son troisième jeton, même si B a fini à 1 ms.",
        "Même total de quatre calculs, fin à 3 ms.",
      ),
    ],
    insight:
      "La durée dépend de l’expert le plus chargé et des transferts nécessaires. Modifier arbitrairement un choix du routeur changerait aussi la fonction du modèle.",
    challenge: ask(
      "Si J3 doit consulter A et B, l’état initial conserve-t-il sa durée de 2 ms ?",
      "Non dans cette maquette. A a trois travaux, B en a deux. Le lot complet attend au moins 3 ms, avant la combinaison de leurs sorties.",
    ),
    source: ep,
  },
  pp: {
    simple:
      "Un étage fait les premières couches et remet son résultat au suivant. Tant que le deuxième étage travaille sur A, le premier peut déjà préparer B. Le plus lent finit par imposer le rythme.",
    real: real(
      "La répartition par couches dans vLLM",
      "Le guide Parallelism and Scaling décrit le découpage en étages et la prise en charge de découpes inégales. Son exemple multi-GPU combine un parallélisme tensoriel de quatre avec deux étages.",
      parallel,
    ),
    title: "Déplacer une couche d’un étage vers l’autre",
    setup:
      "Quatre petits lots indépendants déjà prêts. Transferts et coûts de lancement négligés. Le chemin de chaque lot traverse successivement les deux mêmes GPU et demande 8 ms de calcul au total.",
    states: [
      state(
        "Étages de 6 et 2 ms",
        time(
          "Le second GPU attend souvent le premier",
          "ms",
          26,
          ["Étage 1", [0, 6, "A"], [6, 12, "B"], [12, 18, "C"], [18, 24, "D"]],
          [
            "Étage 2",
            [6, 8, "A", "green"],
            [12, 14, "B", "green"],
            [18, 20, "C", "green"],
            [24, 26, "D", "green"],
          ],
        ),
        "A sort à 8 ms. Les suivants n’arrivent à l’étage 2 que toutes les 6 ms. Les quatre sorties se produisent à 8, 14, 20 et 26 ms.",
        "Dernier lot à 26 ms.",
      ),
      state(
        "Étages de 4 et 4 ms",
        time(
          "Même travail par lot, découpe équilibrée",
          "ms",
          26,
          ["Étage 1", [0, 4, "A"], [4, 8, "B"], [8, 12, "C"], [12, 16, "D"]],
          [
            "Étage 2",
            [4, 8, "A", "green"],
            [8, 12, "B", "green"],
            [12, 16, "C", "green"],
            [16, 20, "D", "green"],
          ],
        ),
        "Déplacer l’équivalent de 2 ms de couches du premier au second étage laisse la première sortie à 8 ms. Les sorties suivantes sont espacées de 4 ms.",
        "Dernier lot à 20 ms, soit 6 ms gagnées sur les quatre lots ensemble.",
      ),
    ],
    insight:
      "La profondeur du chemin d’une requête et le rythme des sorties en régime rempli sont deux propriétés distinctes. Sur un modèle réel, déplacer une couche déplace aussi ses poids et ses activations.",
    challenge: ask(
      "Si un seul lot est prêt, quelle découpe donne la première sortie plus tôt ?",
      "Les deux demandent 8 ms dans ces hypothèses. Le gain observé venait du chevauchement entre lots indépendants.",
    ),
    source: parallel,
    code: python(
      "Calculer les dates de sortie des quatre lots",
      `for etage1, etage2 in ((6, 2), (4, 4)):
    fin1 = fin2 = 0
    sorties = []
    for lot in "ABCD":
        fin1 += etage1
        fin2 = max(fin1, fin2) + etage2
        sorties.append(fin2)
    print(sorties)`,
      "[8, 14, 20, 26]\n[8, 12, 16, 20]",
      "Le deuxième étage attend à la fois son entrée et la libération de son propre processeur.",
    ),
  },
  cp: {
    simple:
      "Deux cartes peuvent lire des pages différentes d’un même historique. Si l’une a lu trois pages et l’autre une seule, donner le même poids à leurs deux moyennes déforme déjà le résultat.",
    real: real(
      "Partager le cache par position dans vLLM",
      "Le guide de contexte illustre le DCP avec Qwen3-235B-A22B, quatre têtes KV et TP8. Il explique qu’une répartition supplémentaire selon les positions peut réduire les copies de cache, en échange de communications.",
      cp,
    ),
    title: "Réunir deux fragments d’un même historique",
    setup:
      "Quatre positions ont des scores identiques pour la nouvelle requête. Le GPU A détient les valeurs 2, 4 et 6. Le GPU B détient la valeur 12. La sortie exacte doit donc donner un quart de poids à chaque position.",
    states: [
      state(
        "Moyenner les deux moyennes locales",
        lanes(
          "Mauvaise pondération des fragments",
          ["GPU A", "(2+4+6)/3 = 4"],
          ["GPU B", "12/1 = 12"],
          ["Fusion naïve", cell("(4+12)/2 = 8", "amber")],
        ),
        "Cette fusion donne à la seule position de B la moitié de la décision. Chacune des trois positions de A n’en reçoit qu’un sixième.",
        "8 diffère de la moyenne des quatre positions.",
      ),
      state(
        "Réunir masses et sommes",
        lanes(
          "Chaque position conserve un poids égal",
          ["GPU A", "somme 12", "masse 3"],
          ["GPU B", "somme 12", "masse 1"],
          ["Fusion", cell("(12+12)/(3+1) = 6", "green")],
        ),
        "Les scores égaux ont des exponentielles égales. On additionne les numérateurs et les dénominateurs locaux avant de diviser une seule fois.",
        "Sortie 6, identique au calcul sur les quatre valeurs réunies.",
      ),
    ],
    insight:
      "Pour des scores différents, la masse d’un fragment est la somme des exponentielles des scores exprimées sur une même référence. Le seul nombre de positions ne suffit alors plus.",
    challenge: ask(
      "Un simple partage moitié-moitié entre moyennes serait exact dans quel cas ?",
      "Lorsque les deux fragments ont la même masse de poids, ou par coïncidence s’ils ont déjà la même moyenne. Avec des scores égaux, deux fragments de même longueur ont la même masse.",
    ),
    source: cp,
    code: python(
      "Corriger les maxima avant de fusionner",
      `from math import exp, log
for score_b in (0, log(2)):
    fragments = [([0, 0, 0], [2, 4, 6]), ([score_b], [12])]
    contributions = []
    for scores, valeurs in fragments:
        m = max(scores)
        poids = [exp(s - m) for s in scores]
        contributions.append((m, sum(poids), sum(w*v for w, v in zip(poids, valeurs))))
    reference = max(m for m, masse, total in contributions)
    masse = sum(n * exp(m - reference) for m, n, u in contributions)
    total = sum(u * exp(m - reference) for m, n, u in contributions)
    print(total / masse)`,
      "6.0\n7.2",
      "Le facteur exp(maximum local − maximum global) convertit les deux statistiques locales dans la même unité avant la somme.",
    ),
  },
}
