import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"
import type { Citation, Paper, Purpose } from "../types"
import type { PaperStudy } from "./types"

const mae = "article-mae"
const dinov2 = "article-dinov2"
const dinov3 = "article-dinov3"

const ref = (id: string, page: number, at: string): Citation => ({ id, page, at })
const codeRef = (id: string, at: string): Citation => ({ id, at })
const maeIntro = ref(
  "ACA-SSL-MAE",
  1,
  "Résumé et figure 1, architecture asymétrique. Le décodeur est supprimé après le préentraînement.",
)
const maeMechanism = ref(
  "ACA-SSL-MAE",
  3,
  "§3, pp. 3–4. Encodeur sur les patches visibles, tokens masqués et reconstruction de pixels.",
)
const maeTable = ref(
  "ACA-SSL-MAE",
  5,
  "Tableau 1, p. 5. Ablations ViT-L : pixel (sans normalisation) 84,9/73,5 et pixel (avec normalisation) 85,4/73,9 en fine-tuning/linear probing.",
)
const d2Intro = ref(
  "ACA-SSL-DINOV2",
  1,
  "Résumé et motivation du préentraînement de représentations visuelles réutilisables.",
)
const d2Mechanism = ref(
  "ACA-SSL-DINOV2",
  5,
  "§4, p. 5. Vues globales et locales, enseignant EMA, objectifs DINO et iBOT.",
)
const d2Loss = ref("ACA-SSL-DINOV2", 6, "§4, p. 6. Centrage, températures et régularisation KoLeo.")
const d2Table = ref(
  "ACA-SSL-DINOV2",
  9,
  "Tableau 3, p. 9. Ablations KoLeo et MIM, dont ADE20K 44,2 → 47,1 mIoU.",
)
const d3Intro = ref(
  "ACA-SSL-DINOV3",
  1,
  "Résumé du rapport technique DINOv3 et de ses représentations locales.",
)
const d3Mechanism = ref(
  "ACA-SSL-DINOV3",
  12,
  "§4.2, p. 12, équations 2–3. Gram anchoring et enseignant de référence précoce.",
)
const d3Figure = ref(
  "ACA-SSL-DINOV3",
  14,
  "§4.3, p. 14, figure 9b. Ablation de la résolution de l’enseignant de référence.",
)
const maeCode = codeRef(
  "ACA-SSL-MAE-CODE",
  "models_mae.py, révision épinglée. Masquage aléatoire, restauration et perte sur patches masqués.",
)
const d2Code = codeRef(
  "ACA-SSL-DINOV2-CODE",
  "ssl_meta_arch.py, révision épinglée. Crops teacher, patches masqués étudiant et mise à jour EMA.",
)
const d3Code = codeRef(
  "ACA-SSL-DINOV3-CODE",
  "gram_loss.py, révision épinglée. Normalisation des vecteurs et objectif Gram.",
)

export const papers: Paper[] = [
  {
    id: mae,
    title: "Masked Autoencoders Are Scalable Vision Learners",
    year: "2021",
    question:
      "Peut-on apprendre une représentation visuelle en reconstruisant seulement les patches cachés ?",
    method:
      "MAE masque aléatoirement 75 % des patches, transmet les patches visibles à un encodeur ViT et donne au petit décodeur les représentations visibles et un jeton appris à chaque emplacement manquant. Le décodeur prédit les pixels de chaque position. L’erreur quadratique moyenne porte seulement sur les patches masqués. Le tableau 1d compare une cible brute et une cible normalisée par patch.",
    result:
      "Le tableau 1 rapporte pour ViT-L 84,9 % en fine-tuning et 73,5 % en linear probing avec pixels non normalisés, puis 85,4 % et 73,9 % avec pixels normalisés. Ce sont deux lignes de la même ablation, pas un score unique.",
    limit:
      "La reconstruction de pixels est un signal local et ne garantit pas une sémantique suffisante pour une tâche donnée. Les scores du papier sont ceux de son protocole ImageNet, pas une mesure de déploiement.",
    source: maeIntro,
    related: ["mae", "dinov2", "dinov3"],
  },
  {
    id: dinov2,
    title: "DINOv2: Learning Robust Visual Features without Supervision",
    year: "2023",
    question: "Comment faire émerger une représentation globale et dense sans étiquette ?",
    method:
      "Lors du préentraînement du ViT-g/14, l’étudiant reçoit des recadrages larges et serrés d’une image. L’enseignant traite uniquement les recadrages larges, sans masque. Ses poids suivent ceux de l’étudiant par moyenne exponentielle. Les pertes DINO portent sur les tokens de classe, iBOT sur les patches masqués, et le terme KoLeo encourage les représentations globales à se répartir dans l’espace.",
    result:
      "Dans le tableau 3, ajouter MIM fait passer ADE20K de 44,2 à 47,1 mIoU dans cette ablation et KoLeo améliore la recherche d’instances. Sur Oxford-M, l’ajout de KoLeo fait passer la précision moyenne de 55,6 à 63,9 dans la comparaison distincte du tableau 3a.",
    limit:
      "La recette associe données préparées, architecture et optimisation à grande échelle. Une ablation courte ne permet pas d’attribuer tous les gains au seul terme ajouté.",
    source: d2Intro,
    related: ["dinov2", "dinov3", "mae"],
  },
  {
    id: dinov3,
    title: "DINOv3",
    year: "2025",
    question: "Comment conserver des cartes de patches cohérentes pendant un entraînement très long ?",
    method:
      "DINOv3 conserve les pertes DINO et iBOT puis ajoute Gram anchoring. Chaque réseau calcule sa propre matrice de Gram. Une case décrit la ressemblance entre deux patches de la même image. La perte compare les deux matrices case par case.",
    result:
      "La figure 9b rapporte dans son ablation ADE20K 50,3 mIoU pour le modèle de base, 53,6 avec Gram à résolution normale et 55,7 avec l’enseignant à résolution double dans le protocole indiqué.",
    limit:
      "Ces nombres sont une ablation interne du rapport. Le choix de l’enseignant, de la résolution et du moment d’activation change le résultat. Gram stabilise les relations entre patches, il ne fixe pas chaque vecteur à une valeur absolue.",
    source: d3Intro,
    related: ["dinov3", "dinov2", "mae"],
  },
]

const patchGrid: Visual = {
  kind: "matrix",
  title: "Une image en patches, visibles et masqués",
  columns: ["Patches 1–4", "Patches 5–8", "Patches 9–12", "Patches 13–16"],
  rows: [
    { label: "Entrée", cells: ["ciel", "tronc", "feuille", "sol"] },
    {
      label: "Masque 75 %",
      cells: [
        { text: "visible", tone: "green" },
        { text: "masqué", tone: "amber" },
        { text: "masqué", tone: "amber" },
        { text: "masqué", tone: "amber" },
      ],
    },
    { label: "Cible de la perte", cells: ["—", "pixels", "pixels", "pixels"] },
  ],
}
const pairedViews: Visual = {
  kind: "graph",
  title: "Deux vues d’une même image",
  nodes: [
    { id: "image", label: "image x", column: 0, row: 1, tone: "accent" },
    { id: "global", label: "vue globale", column: 1, row: 0 },
    { id: "local", label: "vue locale", column: 1, row: 2 },
    { id: "student", label: "étudiant", column: 2, row: 0, tone: "amber" },
    { id: "teacher", label: "enseignant EMA", column: 2, row: 2, tone: "green" },
    { id: "loss", label: "DINO + iBOT", column: 3, row: 1, tone: "accent" },
  ],
  edges: [
    { from: "image", to: "global", label: "recadrage large" },
    { from: "image", to: "local", label: "recadrage serré" },
    { from: "global", to: "student", label: "étudiant" },
    { from: "global", to: "teacher", label: "sans masque" },
    { from: "local", to: "student", label: "vue locale" },
    { from: "student", to: "loss" },
    { from: "teacher", to: "loss" },
  ],
}
const gramMap: Visual = {
  kind: "matrix",
  title: "La perte Gram conserve les similitudes entre patches",
  columns: ["p1", "p2", "p3", "p4"],
  rows: [
    { label: "p1", cells: ["1,00", "0,82", "0,11", "0,06"] },
    { label: "p2", cells: ["0,82", "1,00", "0,18", "0,09"] },
    { label: "p3", cells: ["0,11", "0,18", "1,00", "0,76"] },
    { label: "p4", cells: ["0,06", "0,09", "0,76", "1,00"] },
  ],
}

const maeStudy: PaperStudy = {
  vocabulary: [
    { term: "Patch", meaning: "Carré découpé dans l’image puis projeté en token." },
    {
      term: "Taux de masquage",
      meaning: "Fraction des patches retirés avant l’encodeur. L’article étudie notamment 75 %.",
    },
    {
      term: "Décodeur",
      meaning:
        "Petit transformeur qui reçoit les tokens visibles et des tokens masqués pour prédire les pixels absents.",
    },
  ],
  mechanism: [
    {
      title: "Pourquoi retirer l’essentiel de l’image ?",
      paragraphs: [
        "Le masque est tiré aléatoirement par patch. L’encodeur ne voit que les tokens gardés, ce qui réduit le nombre de tokens à traiter. Le décodeur réintroduit ensuite une position pour chaque patch masqué et reconstruit la cible pixelisée.",
      ],
      source: maeMechanism,
    },
    {
      title: "Pourquoi normaliser la cible ?",
      paragraphs: [
        "Normaliser un patch consiste à soustraire la moyenne de ses valeurs et à diviser par leur écart-type stabilisé. L’erreur quadratique donne ainsi du poids aux variations à l’intérieur du patch, même quand son contraste est faible. La référence du tableau 1 utilise les pixels bruts. Le tableau 1d teste la normalisation à protocole identique. Dans l’ablation ViT-L, la ligne normalisée atteint 85,4 % en fine-tuning et 73,9 % en linear probing, contre 84,9 % et 73,5 % sans normalisation.",
      ],
      source: maeTable,
    },
  ],
  diagram: {
    file: "figures/articles/article-mae.svg",
    title: "Le chemin MAE",
    alt: "Une grille de seize patches dont douze sont masqués, suivie d’un encodeur visible et d’un décodeur qui reconstruit les patches absents.",
    caption:
      "Le goulot d’étranglement est visuel et calculatoire : l’encodeur ignore les patches masqués, tandis que le décodeur porte l’objectif de reconstruction.",
    regions: [
      {
        label: "Masque",
        explanation: "Les patches ambrés sont retirés avant les blocs du codeur.",
        box: [2, 15, 23, 63],
      },
      {
        label: "Encodeur",
        explanation: "Seuls les patches verts entrent dans le ViT.",
        box: [36, 24, 21, 43],
      },
      {
        label: "Décodeur",
        explanation: "Le décodeur prédit les 16 positions. Dans cet exemple, les 12 patches cachés comptent dans la perte. Selon la recette, leur cible contient les pixels bruts ou normalisés.",
        box: [70, 24, 25, 43],
      },
    ],
    source: maeMechanism,
  },
  worked: {
    title: "Calculer la part de calcul visible",
    assumptions:
      "On compte uniquement les paires de patches dans l’attention, pour une tête et une image de 16 patches. Le jeton de classe est exclu du calcul.",
    steps: [
      { label: "Compter", detail: "16 × (1 − 0,75) = 4 patches visibles." },
      {
        label: "Comparer",
        detail:
          "Avec quatre patches visibles, l’attention compare 4 × 4 = 16 paires. Avec seize patches, elle en compare 256. Le rapport est de 1 à 16 pour cette partie du calcul.",
      },
      {
        label: "Interpréter",
        detail:
          "La réduction exacte dépend des projections et du décodeur. Elle ne constitue pas un benchmark matériel.",
      },
    ],
    conclusion:
      "Le masque agit sur la longueur de séquence vue par l’encodeur, tandis que la perte garde une cible pour chaque patch retiré.",
  },
  experiment: {
    title: "Ablation de la cible de reconstruction",
    protocol:
      "Tableau 1d. Après le préentraînement de ViT-L/16, les auteurs mesurent l’exactitude top-1 sur ImageNet-1K. Ils ajustent soit le réseau entier, soit un classifieur linéaire au-dessus de l’encodeur gelé.",
    columns: ["Cible", "Ajustement complet (%)", "Sonde linéaire (%)"],
    rows: [
      ["pixel, sans normalisation", "84,9", "73,5"],
      ["pixel, avec normalisation", "85,4", "73,9"],
    ],
    interpretation:
      "Dans cette comparaison, normaliser les pixels ajoute 0,5 point en fine-tuning et 0,4 point en linear probing.",
    boundary:
      "Le tableau ne mesure pas un coût matériel isolé. Le résultat dépend de la recette MAE, de l’encodeur et de l’évaluation ImageNet.",
    source: maeTable,
  },
  check: {
    question: "À quel moment réintroduit-on les positions masquées ?",
    answer:
      "Après les blocs du codeur. À chaque position absente, le décodeur insère un même jeton de masque appris. La position indique au décodeur quel fragment de l’image il doit prédire.",
  },
}

const d2Study: PaperStudy = {
  vocabulary: [
    {
      term: "Enseignant EMA",
      meaning: "Réseau dont les poids suivent une moyenne exponentielle des poids de l’étudiant.",
    },
    { term: "DINO", meaning: "Alignement des distributions de sortie de vues différentes d’une même image." },
    {
      term: "iBOT",
      meaning:
        "Objectif local. Pour chaque position cachée dans une grande vue de l’étudiant, la cible provient de la même position visible dans la vue de l’enseignant.",
    },
    {
      term: "KoLeo",
      meaning: "Régularisation qui encourage les représentations à occuper l’espace de façon étalée.",
    },
  ],
  mechanism: [
    {
      title: "Deux niveaux de cibles",
      paragraphs: [
        "La tête DINO compare la distribution du jeton de classe d’une vue de l’étudiant à celle d’une autre vue, globale, de l’enseignant. iBOT aligne les tokens de patches masqués avec les patches correspondants de l’enseignant non masqué. Ces deux pertes observent des sorties différentes du ViT.",
      ],
      source: d2Mechanism,
    },
    {
      title: "Stabiliser les distributions",
      paragraphs: [
        "Pour chaque vue, la tête de projection attribue un score à chaque prototype appris. L’étudiant transforme ses scores en probabilités. DINOv2 équilibre les cibles de l’enseignant avec Sinkhorn-Knopp. L’entropie croisée augmente si l’étudiant accorde peu de probabilité aux prototypes privilégiés par l’enseignant. KoLeo pénalise les représentations globales trop proches de leur plus proche voisin dans le lot. L’enseignant n’est pas une vérité annotée : il fournit une cible mouvante, construite à partir de l’état antérieur de l’étudiant.",
      ],
      source: d2Loss,
    },
  ],
  diagram: {
    file: "figures/articles/article-dinov2.svg",
    title: "DINO et iBOT sur des vues partagées",
    alt: "Une image produit des recadrages. DINO compare deux jetons globaux de vues différentes. iBOT compare le même patch visible ou masqué au sein du même grand recadrage.",
    caption:
      "DINO compare le jeton global de deux recadrages différents. iBOT compare le même emplacement dans deux versions d’un grand recadrage, masqué côté étudiant et visible côté enseignant.",
    regions: [
      {
        label: "Recadrages",
        explanation: "Les vues globales et locales partagent une image source.",
        box: [2, 15, 29, 71],
      },
      {
        label: "Réseaux",
        explanation:
          "Dans les grandes vues masquées de l’étudiant, des jetons de masque remplacent les patches cachés. L’enseignant voit leur contenu original.",
        box: [36, 15, 32, 71],
      },
      {
        label: "Pertes",
        explanation: "DINO cible les sorties globales, iBOT les sorties de patches.",
        box: [74, 15, 24, 71],
      },
    ],
    source: d2Mechanism,
  },
  worked: {
    title: "Lire une ligne d’ablation",
    assumptions: "On compare les deux lignes ADE20K de la table 3 qui ne changent que l’objectif MIM.",
    steps: [
      { label: "Sans MIM", detail: "Le tableau donne 44,2 mIoU dans cette ablation." },
      { label: "Avec MIM", detail: "La ligne correspondante donne 47,1 mIoU, soit +2,9 points." },
      {
        label: "Attribuer",
        detail:
          "L’écart mesure l’ajout de MIM dans ce protocole et cette durée. Il ne prouve pas qu’iBOT seul domine toutes les recettes.",
      },
    ],
    conclusion:
      "Dans cette ablation, apprendre à prédire les patches masqués améliore la segmentation évaluée avec une tête linéaire.",
  },
  experiment: {
    title: "Ablation de DINOv2",
    protocol: "Tableau 3b, p. 9. Les auteurs comparent les deux variantes pendant le même nombre d’itérations, inférieur à celui de leur entraînement final.",
    columns: ["MIM", "ImageNet-1k linear", "ADE20K mIoU", "Oxford-M mAP"],
    rows: [
      ["non", "85,3", "44,2", "64,3"],
      ["oui", "85,8", "47,1", "63,9"],
    ],
    interpretation:
      "Avec l’objectif de masquage, ADE20K gagne 2,9 points de mIoU (recouvrement moyen entre segments prédits et annotés). Oxford-M perd 0,4 point de précision moyenne en recherche d’images.",
    boundary:
      "Une ligne d’ablation isole un composant dans une recette précise. Elle ne donne pas une garantie de transfert à un autre modèle.",
    source: d2Table,
  },
  check: {
    question: "Pourquoi l’enseignant n’est-il pas une annotation ?",
    answer:
      "La moyenne exponentielle porte sur les poids. Après leur mise à jour, l’enseignant recalcule ses prédictions sur les vues suivantes. Elles forment une cible auto-supervisée qui change pendant l’entraînement.",
  },
}

const d3Study: PaperStudy = {
  vocabulary: [
    {
      term: "Matrice de Gram",
      meaning: "Matrice X Xᵀ des produits scalaires entre les vecteurs de patches normalisés.",
    },
    {
      term: "Gram teacher",
      meaning: "État précoce de l’enseignant choisi pour garder des relations locales stables.",
    },
    {
      term: "Résolution double",
      meaning:
        "Hauteur et largeur doublées chez l’enseignant. On sous-échantillonne ensuite sa carte pour retrouver la grille de l’étudiant avant de comparer les matrices.",
    },
  ],
  mechanism: [
    {
      title: "Stabiliser les relations plutôt que figer les vecteurs",
      paragraphs: [
        "Quand les cartes denses se dégradent après un long entraînement, DINOv3 conserve un enseignant Gram issu d’une étape précoce. Pour P patches, chaque cellule compare deux patches et indique s’ils restent proches.",
      ],
      source: d3Mechanism,
    },
    {
      title: "Raffiner avec une carte plus fine",
      paragraphs: [
        "La perte de Frobenius compare la matrice de Gram de l’étudiant à celle de l’enseignant. Le rapport calcule aussi l’enseignant à résolution double puis sous-échantillonne la carte. Les résultats de cette ablation sont ceux de la figure 9b, pas une promesse pour toutes les résolutions.",
      ],
      source: d3Figure,
    },
    {
      title: "Quand l’enseignant de référence change-t-il ?",
      paragraphs: [
        "Dans la recette du ViT-7B, la référence est d’abord un état précoce. Au cours du raffinement, les poids de l’enseignant principal sont recopiés dans la référence Gram toutes les 10 000 itérations, au maximum trois fois. Entre deux copies, cette référence reste fixe.",
      ],
      source: ref("ACA-SSL-DINOV3", 58, "Annexe C. Fréquence et limite des mises à jour de la référence Gram."),
    },
  ],
  diagram: {
    file: "figures/articles/article-dinov3.svg",
    title: "Gram anchoring",
    alt: "Deux matrices symétriques contiennent les similarités de quatre patches. La première paire vaut 0,82 pour l’étudiant et 0,80 pour la référence.",
    caption:
      "La cible est une structure de similarité. La couleur indique des relations, et les nombres permettent de lire le même motif sans dépendre de la couleur.",
    regions: [
      {
        label: "Étudiant",
        explanation: "Les lignes et colonnes correspondent aux mêmes patches dans la carte courante.",
        box: [3, 16, 40, 68],
      },
      {
        label: "Teacher Gram",
        explanation: "Le teacher précoce sert d’ancre pour la structure locale.",
        box: [48, 16, 40, 68],
      },
      {
        label: "Même paire de patches",
        explanation:
          "Comparer la case ligne 1, colonne 2 dans les deux matrices. L’étudiant donne 0,82 et la référence 0,80. Cet écart contribue aussi à la perte dans la case symétrique.",
        box: [10, 18, 67, 20],
      },
    ],
    source: d3Mechanism,
  },
  worked: {
    title: "Calculer une cellule de la perte Gram",
    assumptions: "Deux vecteurs unitaires ont une similarité étudiante 0,70 et une similarité teacher 0,82.",
    steps: [
      { label: "Écart", detail: "0,70 − 0,82 = −0,12." },
      {
        label: "Carré",
        detail: "La contribution de cette cellule à une norme de Frobenius au carré vaut 0,0144.",
      },
      {
        label: "Sommer",
        detail:
          "L’équation 2 somme ces écarts carrés pour un recadrage large. Le code publié en fait la moyenne et propose aussi de ramener les similarités négatives à zéro.",
      },
    ],
    conclusion:
      "Gram anchoring pénalise une relation locale qui se dégrade, sans demander à chaque vecteur de rester identique.",
  },
  experiment: {
    title: "Effet de la résolution de l’enseignant",
    protocol: "Figure 9b, p. 14, ablation DINOv3 sur ADE20K et autres repères du rapport.",
    columns: ["Teacher Gram", "Résolution", "ADE20K mIoU"],
    rows: [
      ["baseline", "—", "50,3"],
      ["Gram à 200 k", "×1", "53,6"],
      ["Gram à 200 k", "×2", "55,7"],
    ],
    interpretation:
      "À enseignant identique (200 000 itérations), doubler la longueur de chaque côté de son entrée fait passer la mIoU de 53,6 à 55,7, soit +2,1 points sur ADE20K.",
    boundary:
      "Le rapport précise que l’enseignant tardif à 1M d’itérations est moins bon que les teachers précoces testés. Cette amélioration n’est donc pas une propriété de toute résolution doublée.",
    source: d3Figure,
  },
  check: {
    question: "Gram force-t-il chaque patch à avoir exactement le même vecteur que l’enseignant ?",
    answer:
      "Non. Il contraint les produits scalaires entre patches. Plusieurs ensembles de vecteurs peuvent partager la même matrice de similarité.",
  },
}

export const studies: Record<string, PaperStudy> = {
  [mae]: maeStudy,
  [dinov2]: d2Study,
  [dinov3]: d3Study,
}
export const purposes: Record<string, Purpose> = {
  [mae]: {
    why: "MAE transforme l’absence d’information en objectif de reconstruction et explique pourquoi un encodeur peut traiter moins de tokens.",
    use: "Modifier le taux de masquage dans le laboratoire puis séparer ce qui relève du coût de l’encodeur et ce qui relève du décodeur.",
    source: maeIntro.id,
  },
  [dinov2]: {
    why: "DINOv2 combine des cibles globales et locales pour apprendre des représentations réutilisables sans étiquette.",
    use: "Lire les ablations par objectif avant d’attribuer un gain à DINO, iBOT ou KoLeo.",
    source: d2Intro.id,
  },
  [dinov3]: {
    why: "Au cours d’un long entraînement, la représentation globale peut progresser alors que les frontières entre objets deviennent moins nettes dans la grille des patches. L’ancrage de Gram conserve une référence pour ces relations locales.",
    use: "Inspecter une cellule Gram et comparer teacher précoce, résolution et moment d’activation.",
    source: d3Intro.id,
  },
}

function matrixCase(
  id: string,
  visual: Visual,
  second: Visual,
  setup: string,
  operation: string,
  result: string,
  source: Citation,
  code: CaseStudy["code"],
): CaseStudy {
  return {
    simple: "Le schéma rend le signal d’apprentissage visible avant de lire les chiffres du papier.",
    real: {
      title: "Lire la figure du papier",
      detail:
        "Les valeurs de l’atelier sont réduites pour rendre les opérations inspectables. Les scores publiés restent ceux de la table ou de la figure citée.",
      source,
    },
    title:
      id === mae
        ? "Quel signal reste après le masque ?"
        : id === dinov2
          ? "Quelle perte observe quel token ?"
          : "Quelle relation locale se dégrade ?",
    setup,
    states: [
      { label: "Cas de départ", visual, operation, result },
      {
        label: "Variante à inspecter",
        visual: second,
        operation: "On change une propriété du signal en gardant la structure générale.",
        result:
          "Le lecteur peut comparer la cible, la sortie et la quantité calculée avant de revenir au passage source.",
      },
    ],
    insight:
      "Une visualisation pédagogique permet de changer une hypothèse à la fois, puis de retourner au passage source pour vérifier la portée du résultat.",
    challenge: {
      question:
        id === mae
          ? "Avec 196 patches et 75 % de masque, combien entrent dans le codeur ?"
          : id === dinov2
            ? "Quel réseau reçoit le gradient de la cross-entropy ?"
            : "Que compare une cellule hors diagonale de Gram ?",
      answer:
        id === mae
          ? "49 patches, car 196 × 0,25 = 49."
          : id === dinov2
            ? "L’étudiant. L’enseignant EMA fournit la cible et n’est pas mis à jour par ce gradient."
            : "Le produit scalaire entre deux patches normalisés, dans l’étudiant et l’enseignant.",
    },
    source,
    code,
  }
}
const maeCodeSample = {
  title: "Compter les patches",
  language: "Python 3",
  snippet:
    "n = 14 * 14\nratio = 0.75\nvisible = int(n * (1 - ratio))\nmasked = n - visible\nprint(visible, masked)",
  expected: "49 147",
  why: "Le calcul sépare les tokens fournis à l’encodeur de ceux qui deviennent des cibles du décodeur.",
  source: maeCode,
}
const d2CodeSample = {
  title: "Comparer deux distributions",
  language: "Python 3",
  snippet:
    "import math\nt = [0.62, 0.21, 0.11, 0.06]\ns = [0.50, 0.25, 0.15, 0.10]\nprint(round(-sum(a * math.log(b) for a, b in zip(t, s)), 6))",
  expected: "1.067711",
  why: "Chaque probabilité de l’enseignant pondère le logarithme de la sortie étudiante correspondante.",
  source: d2Code,
}
const d3CodeSample = {
  title: "Former une matrice Gram",
  language: "Python 3",
  snippet:
    "X = [[1, 0], [0.8, 0.6], [0, 1], [-1, 0]]\nG = [[sum(a*b for a,b in zip(x,y)) for y in X] for x in X]\nprint(G[0][1], G[1][0])",
  expected: "0.8 0.8",
  why: "Les deux cases croisées vérifient la symétrie. Cet extrait calcule les produits scalaires bruts. Dans la fonction GramLoss des auteurs, les similarités négatives peuvent ensuite être ramenées à zéro et la réduction finale est une moyenne des écarts carrés.",
  source: d3Code,
}
export const cases: Record<string, CaseStudy> = {
  [mae]: matrixCase(
    mae,
    patchGrid,
    {
      kind: "matrix",
      title: "Masque à 50 %",
      columns: ["visible", "masqué"],
      rows: [{ label: "16 patches", cells: ["8", "8"] }],
    },
    "Seize patches dont douze sont masqués dans le cas initial.",
    "L’encodeur ne reçoit que les cellules visibles.",
    "Le décodeur doit prédire les cibles ambrées.",
    maeMechanism,
    maeCodeSample,
  ),
  [dinov2]: matrixCase(
    dinov2,
    pairedViews,
    {
      kind: "graph",
      title: "Vue globale et patch masqué",
      nodes: [
        { id: "t", label: "enseignant · patch visible", column: 0, row: 0 },
        { id: "s", label: "étudiant · patch masqué", column: 1, row: 1 },
        { id: "l", label: "iBOT", column: 2, row: 0 },
      ],
      edges: [
        { from: "t", to: "l" },
        { from: "s", to: "l" },
      ],
    },
    "Le schéma montre deux types de recadrages issus de la même image. La recette complète utilise plusieurs vues.",
    "DINO rapproche les distributions globales de vues différentes. iBOT cible les positions masquées du même recadrage large.",
    "L’étudiant est entraîné, l’enseignant EMA fournit la cible.",
    d2Mechanism,
    d2CodeSample,
  ),
  [dinov3]: matrixCase(
    dinov3,
    gramMap,
    {
      kind: "matrix",
      title: "Gram : diagonale et voisinage",
      columns: ["p1", "p2", "p3", "p4"],
      rows: [
        { label: "p1", cells: ["1,00", "0,70", "0,10", "0,05"] },
        { label: "p2", cells: ["0,70", "1,00", "0,15", "0,08"] },
        { label: "p3", cells: ["0,10", "0,15", "1,00", "0,76"] },
        { label: "p4", cells: ["0,05", "0,08", "0,76", "1,00"] },
      ],
    },
    "Quatre patches donnent deux matrices de similarité.",
    "Chaque cellule contribue par l’écart carré entre les similarités étudiant et teacher.",
    "La structure 1–2 et 3–4 doit rester plus proche que les relations croisées.",
    d3Mechanism,
    d3CodeSample,
  ),
}

export const guides: Record<string, VisualGuide> = {
  [mae]: {
    title: "Lire le masque avant le score",
    source: maeMechanism,
    steps: [
      {
        label: "Masquer",
        visual: patchGrid,
        explanation:
          "Les cellules ambrées disparaissent de l’encodeur. Le masque réduit sa séquence, mais crée les cibles du décodeur.",
      },
      {
        label: "Reconstruire",
        visual: {
          kind: "matrix",
          title: "Cibles du décodeur",
          columns: ["patch visible", "patch masqué"],
          rows: [{ label: "loss", cells: ["—", "MSE"] }],
        },
        explanation:
          "La perte est calculée sur les patches masqués. Les visibles servent de contexte, pas de cible dans cette recette.",
      },
    ],
  },
  [dinov2]: {
    title: "Suivre deux objectifs",
    source: d2Mechanism,
    steps: [
      {
        label: "Comparer les vues",
        visual: pairedViews,
        explanation: "DINO relie les sorties globales de recadrages différents.",
      },
      {
        label: "Lire les patches",
        visual: {
          kind: "graph",
          title: "Cible iBOT",
          nodes: [
            { id: "teacher", label: "enseignant · patch visible", column: 0, row: 0 },
            { id: "student", label: "étudiant · patch masqué", column: 1, row: 0 },
          ],
          edges: [{ from: "teacher", to: "student", label: "cross-entropy" }],
        },
        explanation: "iBOT transmet la cible du patch visible vers le token masqué de l’étudiant.",
      },
    ],
  },
  [dinov3]: {
    title: "Inspecter une carte Gram",
    source: d3Mechanism,
    steps: [
      {
        label: "Conserver les voisinages",
        visual: gramMap,
        explanation: "La matrice est symétrique. Ses valeurs codent des relations, pas une classe prédite.",
      },
      {
        label: "Comparer les résolutions",
        visual: {
          kind: "matrix",
          title: "Ablation de la figure 9b",
          columns: ["base", "Gram ×1", "Gram ×2"],
          rows: [{ label: "ADE20K mIoU", cells: ["50,3", "53,6", "55,7"] }],
        },
        explanation:
          "La figure 9b associe l’amélioration à la recette Gram et à l’enseignant à résolution double dans son propre protocole.",
      },
    ],
  },
}
