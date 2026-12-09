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

const dgx = ref("FP8H-B300-GUIDE", "DGX B300 Feature Summary · GPU memory (8 × 288 GB), NVSwitch")
const unit = ref("ACAD-UNITS", "NIST · Prefixes for binary multiples, table et exemples MB/MiB")
const bw = ref(
  "FP8H-BWULTRA",
  "Inside NVIDIA Blackwell Ultra · High bandwidth memory features, 8 TB/s par GPU",
)
const worker = ref(
  "RR-ENG-V-STABLE-GPU_WORKER-PIN",
  "vLLM v0.31.0 · Worker.determine_available_memory, memory_profiling et peak_activation_memory",
)
const mistral = ref(
  "FP8H-MISTRAL-CFG",
  "Mistral Medium 3.5, révision 22b2b868 · quantization_config et text_config",
)
const gemm = ref(
  "ACAD-GEMM",
  "NVIDIA Matrix Multiplication Background · §2, forme des matrices d’entrée et de sortie",
)
const cutlass = ref(
  "ATTQ-V-NV-CUTLASS-STABLE",
  "vLLM v0.31.0 · CutlassNvFp4LinearKernel.apply_weights, x_fp4 et x_blockscale",
)

export const memory: Record<string, CaseStudy> = {
  hbm: {
    simple:
      "Chaque GPU dispose de sa propre mémoire rapide. Pour savoir si un calcul peut commencer, il faut savoir sur quelle carte il posera chacun de ses tableaux de nombres.",
    real: real(
      "Les huit mémoires du DGX B300",
      "Dans la fiche du DGX B300, NVIDIA écrit huit fois 288 GB et liste les commutateurs NVSwitch qui relient les GPU. Cette description du système de référence permet de raisonner sur le placement.",
      dgx,
    ),
    title: "Placer une table de 320 GB",
    setup:
      "On dessine deux des huit cartes. Chacune dispose par hypothèse de ses 288 GB décimaux entiers. La table peut se couper entre deux lignes. On ignore les autres allocations.",
    states: [
      state(
        "Tout sur GPU 0",
        drawing(
          "hbm-entier",
          "Une table dépasse la limite locale",
          "Sur GPU 0, 320 GB demandés débordent de 32 GB au-delà de la ligne des 288 GB. GPU 1 est vide.",
        ),
        "Le chargeur demande un seul emplacement de 320 GB au GPU 0. Le GPU 1 a beau être vide, ses octets appartiennent à une autre mémoire.",
        "320 − 288 = 32 GB manquants sur GPU 0.",
      ),
      state(
        "La moitié des lignes par GPU",
        drawing(
          "hbm-partage",
          "Deux fragments tiennent séparément",
          "Chaque carte contient 160 GB de lignes de la table et présente un solde de 128 GB.",
        ),
        "Les lignes 1 à N/2 sont placées sur GPU 0, les autres sur GPU 1. Le calcul doit pouvoir travailler sur ces fragments et, selon l’opération, échanger des résultats.",
        "288 − 160 = 128 GB disponibles sur chaque carte dans ce budget.",
      ),
    ],
    insight:
      "Voir les huit réserves donne le total physique. Pour décider du placement, il faut additionner les allocations qui coexistent sur chaque carte et savoir lesquelles le moteur peut partager.",
    challenge: ask(
      "Si une copie intégrale de 320 GB est requise sur chaque carte, combien manque-t-il sur chacune ?",
      "32 GB. Ajouter des cartes qui doivent toutes accueillir la même copie ne réduit pas la taille de l’allocation locale.",
    ),
    source: dgx,
    code: {
      title: "Lire la mémoire visible par carte",
      language: "Shell · hôte NVIDIA",
      snippet: "nvidia-smi --query-gpu=index,name,memory.total,memory.used,memory.free --format=csv",
      expected:
        "Sur un hôte équipé du pilote et de nvidia-smi, une ligne par GPU visible indique les valeurs et leurs unités. Les nombres dépendent de la machine.",
      why: "Comparer les rangs avant de calculer la somme. La colonne libre change avec les processus déjà présents.",
    },
  },
  "gb-gib": {
    simple:
      "Un gigaoctet compte par paquets d’un milliard d’octets. Un gibioctet compte par paquets légèrement plus grands. Le fichier garde exactement les mêmes octets quand on change d’unité.",
    real: real(
      "Le mégaoctet et le mébioctet du NIST",
      "Le NIST illustre cette distinction avec le MB à 1 000 000 octets et le MiB à 1 048 576. Appliquer la même règle au préfixe giga évite de comparer des étiquettes incompatibles.",
      unit,
    ),
    title: "Une archive marquée 270 GiB entre-t-elle dans 288 GB ?",
    setup:
      "On compare la capacité nominale décimale du GPU à un fichier indivisible. Le même fichier est décrit sur les deux vues.",
    states: [
      state(
        "Lire les étiquettes",
        lanes(
          "Deux compteurs, deux tailles de paquet",
          ["Archive", "270 paquets", "1 073 741 824 o chacun"],
          ["Carte", "288 paquets", "1 000 000 000 o chacun"],
        ),
        "Comparer directement 270 à 288 revient à compter des paquets de tailles différentes. Déplier les deux unités donne une base commune.",
        "Archive = 289 910 292 480 octets. Carte = 288 000 000 000 octets.",
      ),
      state(
        "Tout exprimer en GB",
        bars("Volume en milliards d’octets", "GB", 300, ["Carte", 288], ["Archive", 289.9103, "amber"]),
        "Diviser les deux comptes d’octets par un milliard. Dans le graphique, les barres suivent maintenant la même graduation.",
        "L’archive excède la carte d’environ 1,91 GB, avant toute mémoire nécessaire à l’exécution.",
      ),
    ],
    insight:
      "La conversion corrige la comparaison de tailles. Pour prévoir un chargement, il faudrait ensuite connaître la représentation chargée en mémoire.",
    challenge: ask(
      "Un fichier de 268 GiB franchit-il cette même limite nominale ?",
      "Non. Il occupe 287 762 808 832 octets. La marge théorique est d’environ 0,237 GB.",
    ),
    source: unit,
    code: python(
      "Comparer en nombres entiers",
      `capacite = 288 * 10**9
for gib in (270, 268):
    ecart = capacite - gib * 2**30
    print(gib, ecart)`,
      "270 -1910292480\n268 237191168",
      "Le signe indique si le fichier tient. Aucun arrondi ne précède la soustraction.",
    ),
  },
  "bande-passante": {
    simple:
      "Relire quatre fois les mêmes données peut coûter plus cher que les lire une fois et garder une petite partie près du calcul. La bande passante indique combien d’octets peuvent franchir une interface par seconde.",
    real: real(
      "La mémoire de Blackwell Ultra",
      "NVIDIA publie jusqu’à 8 TB/s par GPU entre la HBM et la puce. Le calcul ci-dessous utilise ce plafond comme dénominateur pour isoler le coût potentiel des lectures.",
      bw,
    ),
    title: "Quatre passages sur 16 GB de poids",
    setup:
      "Quatre vecteurs doivent utiliser exactement la même matrice de 16 GB décimaux. On isole les lectures de poids sur une seule interface. Entrées, sorties et calcul sont exclus du décompte.",
    states: [
      state(
        "Traiter vecteur après vecteur",
        lanes(
          "Lectures des mêmes poids depuis la HBM",
          ["Vecteur 1", "16 GB"],
          ["Vecteur 2", "16 GB"],
          ["Vecteur 3", "16 GB"],
          ["Vecteur 4", "16 GB"],
        ),
        "Avec quatre parcours indépendants sans réutilisation entre eux, chaque poids traverse quatre fois l’interface.",
        "64 GB / 8 000 GB/s = 0,008 s, soit un plancher de 8 ms.",
      ),
      state(
        "Grouper les quatre vecteurs",
        lanes(
          "À chaque fragment lu, servir quatre vecteurs",
          ["HBM → puce", cell("une tuile de poids", "accent")],
          ["Utilisations locales", "v₁", "v₂", "v₃", "v₄"],
          ["Sur toute la matrice", "16 GB lus"],
        ),
        "On traite tous les vecteurs avec une même tuile de poids avant de la remplacer. Seule la tuile doit tenir près du calcul.",
        "Une lecture cumulée de 16 GB impose au moins 2 ms sur cette interface.",
      ),
    ],
    insight:
      "Le volume minimal de lecture des poids est divisé par quatre dans ce modèle. La durée totale dépend aussi des calculs, des autres transferts et du débit réellement atteint.",
    challenge: ask(
      "Avec 4 TB/s effectifs sur les poids, quel temps demande le parcours groupé ?",
      "16/4 000 s = 4 ms. Cette durée concerne seulement le trafic de poids supposé.",
    ),
    source: bw,
  },
  "budget-memoire": {
    simple:
      "Sur une carte pleine, l’arrivée d’un nouveau tableau oblige à trouver une place libre au même instant. Une somme de toutes les allocations rencontrées dans la journée ne décrit pas ce pic.",
    real: real(
      "Le profil mémoire du worker vLLM",
      "Dans vLLM v0.31.0, le worker profile la mémoire hors cache KV, notamment le pic d’activations. Cette comptabilité sert à déterminer combien de mémoire peut encore recevoir le cache.",
      worker,
    ),
    title: "Deux lots peuvent-ils se chevaucher ?",
    setup:
      "Un rang offre 80 GiB au moteur. Les poids et le cache déjà affecté occupent ensemble 64 GiB pendant tout le pas. Chaque lot demande 10 GiB supplémentaires pendant deux unités de temps.",
    states: [
      state(
        "Le second lot attend",
        time(
          "Durées de vie sur le rang",
          "pas",
          4,
          ["Poids + KV", [0, 4, "64 GiB"]],
          ["Lot A", [0, 2, "10 GiB", "green"]],
          ["Lot B", [2, 4, "10 GiB", "amber"]],
        ),
        "À chaque instant, une seule allocation de 10 GiB s’ajoute à la base de 64. La libération de A à l’instant 2 précède l’allocation de B.",
        "Pic = 74 GiB. La carte conserve 6 GiB de marge.",
      ),
      state(
        "Le second lot démarre plus tôt",
        time(
          "Le chevauchement crée un pic",
          "pas",
          4,
          ["Poids + KV", [0, 4, "64 GiB"]],
          ["Lot A", [0, 2, "10 GiB", "green"]],
          ["Lot B", [1, 3, "10 GiB", "amber"]],
        ),
        "Entre les instants 1 et 2, les deux lots ont encore besoin de leurs valeurs. L’allocateur doit trouver deux zones distinctes.",
        "64 + 10 + 10 = 84 GiB. Il manque 4 GiB à cet instant.",
      ),
    ],
    insight:
      "L’empreinte des poids et la taille de chaque lot restent identiques. Une modification du calendrier suffit à déclencher le dépassement.",
    challenge: ask(
      "Une réduction de 2 GiB de chaque lot rend-elle le chevauchement possible ?",
      "Dans cette enveloppe idéale, oui, à la limite exacte de 64 + 8 + 8 = 80 GiB. Aucun autre tampon ne pourrait alors être ajouté.",
    ),
    source: worker,
    code: python(
      "Balayer les durées de vie",
      `for debut_b in (2, 1):
    lots = [(0, 2), (debut_b, debut_b + 2)]
    occupation = [64 + 10 * sum(a <= t < b for a, b in lots)
                  for t in range(4)]
    print(occupation, max(occupation))`,
      "[74, 74, 74, 74] 74\n[74, 84, 74, 64] 84",
      "Les intervalles sont fermés au début et ouverts à la fin, de sorte qu’un tampon libéré au pas 2 est réutilisable dès ce pas.",
    ),
  },
  "poids-residents": {
    simple:
      "Un modèle conserve les nombres qu’il a appris pour les réutiliser à chaque question. Certains tableaux peuvent rester sur deux octets même quand la plupart tiennent sur un seul.",
    real: real(
      "Les exclusions de Mistral Medium 3.5",
      "Dans la configuration de la révision 22b2b868, le bloc de quantification FP8 exclut notamment la tour de vision, le projecteur multimodal et lm_head. Le type annoncé pour le modèle ne suffit donc pas à chiffrer tous ses tableaux.",
      mistral,
    ),
    title: "Chiffrer une projection qui reste sur deux octets",
    setup:
      "Maquette de deux modules totalisant 100 millions de poids. Le corps en contient 80 millions et la projection finale 20 millions. Les deux sont résidents. On exclut échelles, remplissage et copies.",
    states: [
      state(
        "Les deux modules sur un octet",
        bars(
          "Charge utile par module",
          "MB",
          120,
          ["Corps", 80],
          ["Projection", 20],
          ["Total", 100, "green"],
        ),
        "Multiplier le nombre de poids par un octet, puis additionner les deux modules.",
        "100 millions d’octets, soit 100 MB décimaux.",
      ),
      state(
        "Conserver la projection en BF16",
        bars(
          "Même nombre de paramètres",
          "MB",
          120,
          ["Corps", 80],
          ["Projection", 40, "amber"],
          ["Total", 120, "green"],
        ),
        "Les 20 millions de valeurs de projection passent à deux octets. Les 80 millions de valeurs du corps conservent leur représentation.",
        "80 + 40 = 120 MB. Ignorer l’exception sous-estimerait de 20 MB la charge utile.",
      ),
    ],
    insight:
      "Un inventaire par tenseur permet ensuite d’ajouter les échelles et de tenir compte des parties répliquées ou réparties sur les cartes.",
    challenge: ask(
      "Si le corps est réparti en deux moitiés et la projection BF16 copiée sur chaque rang, combien de MB par rang ?",
      "40 MB de corps + 40 MB de projection donnent 80 MB par rang. La somme physique atteint 160 MB à cause de cette copie.",
    ),
    source: mistral,
  },
  activations: {
    simple:
      "Une couche fabrique une liste de nombres pour chaque position qu’elle traite. Ces nombres intermédiaires changent avec la phrase, alors que le tableau de poids reste partagé entre les positions.",
    real: real(
      "Le résultat d’une projection dense",
      "Dans son guide des multiplications matricielles, NVIDIA décrit le produit d’une matrice M × K par une matrice K × N. Il y a une ligne de résultat par ligne d’entrée, propriété utilisée ici pour suivre des activations.",
      gemm,
    ),
    title: "Suivre les lignes d’une projection",
    setup:
      "Chaque position fournit deux nombres (a, b). Les mêmes poids les transforment en trois nombres (a, b, a + b). On ne compte ici que le tableau de sortie, stocké à deux octets par nombre.",
    states: [
      state(
        "Deux positions",
        matrix(
          "Sortie · une ligne par position",
          ["a", "b", "a + b"],
          ["A", "1", "2", "3"],
          ["B", "3", "1", "4"],
        ),
        "Six emplacements sont écrits avant que la couche suivante ne les lise. Le fait que deux résultats aient la même valeur ne fusionne pas leurs emplacements.",
        "2 lignes × 3 nombres × 2 octets = 12 octets.",
      ),
      state(
        "Ajouter une position",
        matrix(
          "La ligne C est produite avec les mêmes poids",
          ["a", "b", "a + b"],
          ["A", "1", "2", "3"],
          ["B", "3", "1", "4"],
          ["C", cell("2", "green"), cell("4", "green"), cell("6", "green")],
        ),
        "L’entrée (2, 4) ajoute une ligne de trois composantes. La couche suivante doit pouvoir lire les neuf composantes tant que ce tableau est vivant.",
        "3 × 3 × 2 = 18 octets, soit 6 supplémentaires.",
      ),
    ],
    insight:
      "Le compte dépend ici des positions effectivement traitées dans ce pas. Le pic total exige de suivre aussi les autres tableaux qui vivent au même moment.",
    challenge: ask(
      "Si le troisième canal est supprimé pour toutes les positions, combien d’octets occupe la sortie à trois positions ?",
      "3 × 2 × 2 = 12 octets. Réduire la largeur agit sur toutes les lignes.",
    ),
    source: gemm,
  },
  "taille-cache-kv": {
    simple:
      "À chaque couche d’attention, le nouveau jeton compare sa requête aux clés déjà calculées. Les coefficients ainsi obtenus pondèrent les valeurs correspondantes. Garder K et V permet de consulter à nouveau l’historique sans recalculer ces projections.",
    real: real(
      "Huit têtes KV dans Mistral Medium 3.5",
      "Le fichier de configuration publié indique 88 couches de texte, 8 têtes KV, 96 têtes de requête et 128 composantes par tête. On dérive ici la charge utile pour un cache de type explicitement supposé.",
      mistral,
    ),
    title: "Budgéter 4 096 positions de ce modèle",
    setup:
      "Une seule séquence, historique complet, clés et valeurs séparées, aucun partage ni arrondi en pages. Les poids et le placement entre GPU sont hors du calcul.",
    states: [
      state(
        "Deux octets par composante",
        lanes(
          "Déplier une seule position",
          ["Dans une couche", "K : 8 × 128", "V : 8 × 128"],
          ["À deux octets", "2 048 o de K", "2 048 o de V"],
          ["Dans 88 couches", "352 KiB / position"],
        ),
        "Deux familles de vecteurs × 88 couches × 8 têtes × 128 composantes × 2 octets donnent 360 448 octets par position.",
        "Pour 4 096 positions, 1 408 MiB, soit 1,375 GiB.",
      ),
      state(
        "Un octet par composante",
        bars(
          "Cache pour la même séquence",
          "MiB",
          1500,
          ["À deux octets", 1408],
          ["À un octet", 704, "green"],
        ),
        "On change uniquement le stockage de K et V. Les 96 têtes qui posent les questions ne créent pas 96 copies des huit jeux de clés et valeurs.",
        "704 MiB pour la séquence entière. Avec huit rangs portant chacun exactement une tête KV, cela ferait 88 MiB par rang avant échelles et pages. Une réplication modifierait ce bilan.",
      ),
    ],
    insight:
      "Obtenir ce budget dans un moteur demande un format de cache pris en charge pour cette architecture. L’export des poids ne détermine pas ce format.",
    challenge: ask(
      "Qu’arrive-t-il à la charge utile si on double le contexte et divise par deux les octets par composante ?",
      "Les deux facteurs se compensent. Avec 8 192 positions à un octet, on retrouve 1 408 MiB avant les frais du format et des pages.",
    ),
    source: mistral,
    code: python(
      "Décomposer les octets du cache",
      `for octets in (2, 1):
    par_position = 2 * 88 * 8 * 128 * octets
    print(par_position, par_position * 4096 // 2**20)`,
      "360448 1408\n180224 704",
      "Le premier facteur deux compte K et V, quel que soit le type de stockage.",
    ),
  },
  workspace: {
    simple:
      "Un calcul en plusieurs morceaux peut avoir besoin d’une feuille de brouillon. Une fois les résultats partiels réunis, le moteur peut rendre cet espace ou le garder pour le prochain calcul.",
    real: real(
      "Des entrées préparées avant le produit CUTLASS",
      "Dans apply_weights de vLLM v0.31.0, scaled_fp4_quant produit x_fp4 et x_blockscale. Ces intermédiaires sont ensuite lus par le produit matriciel CUTLASS. Leur durée de vie suit cette dépendance.",
      cutlass,
    ),
    title: "Calculer une somme avec un tampon intermédiaire",
    setup:
      "On additionne [1, 2, 3, 4, 5, 6, 7, 8] en deux temps. Chaque somme partielle occupe quatre octets dans un tampon. On conserve les huit entrées et une sortie identiques.",
    states: [
      state(
        "Quatre groupes de deux",
        lanes(
          "Contenu du tampon avant la réduction finale",
          ["Groupes", "1 + 2", "3 + 4", "5 + 6", "7 + 8"],
          ["Brouillon", "3", "7", "11", "15"],
          ["Réduction", "3 + 7 + 11 + 15 = 36"],
        ),
        "Quatre groupes indépendants écrivent chacun une somme. Le dernier travailleur relit quatre nombres.",
        "4 × 4 octets = 16 octets de tampon.",
      ),
      state(
        "Deux groupes de quatre",
        lanes(
          "Un travailleur additionne davantage d’entrées",
          ["Groupes", "1 + 2 + 3 + 4", "5 + 6 + 7 + 8"],
          ["Brouillon", cell("10", "green"), cell("26", "green")],
          ["Réduction", "10 + 26 = 36"],
        ),
        "Avec deux groupes, chaque travailleur traite quatre entrées. Le résultat final est identique et seulement deux sommes doivent coexister.",
        "8 octets de tampon. La première étape offre deux groupes indépendants au lieu de quatre.",
      ),
    ],
    insight:
      "Le choix de l’algorithme change la place temporaire et le parallélisme disponible, même quand les entrées, la sortie et les poids gardent leurs tailles.",
    challenge: ask(
      "Si chaque somme partielle passe à huit octets, quelle place réclament les deux groupes ?",
      "Deux emplacements de huit octets, soit 16 octets. Il faut connaître la précision intermédiaire pour compter le brouillon.",
    ),
    source: cutlass,
  },
}
