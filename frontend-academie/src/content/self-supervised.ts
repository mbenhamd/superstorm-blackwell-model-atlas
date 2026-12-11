import type { Lesson, Purpose, Citation } from "../types"
import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"

const ref = (id: string, at: string, page?: number): Citation => ({ id, at, ...(page ? { page } : {}) })
const mae = ref(
  "ACA-SSL-MAE",
  "He et al., Masked Autoencoders Are Scalable Vision Learners, arXiv:2111.06377v3, §3, pp. 3–4; tableau 1, p. 5",
  4,
)
const maeCode = ref(
  "ACA-SSL-MAE-CODE",
  "facebookresearch/mae, code des auteurs, random_masking et forward_loss",
)
const d2 = ref("ACA-SSL-DINOV2", "Oquab et al., DINOv2, arXiv:2304.07193v2, §4, p. 5; tableau 3, p. 9", 5)
const d2Code = ref(
  "ACA-SSL-DINOV2-CODE",
  "facebookresearch/dinov2, code des auteurs, forward_backward et update_teacher",
)
const d3 = ref(
  "ACA-SSL-DINOV3",
  "Siméoni et al., DINOv3, arXiv:2508.10104v1, §4.2, p. 12, figure 9b, p. 14 et calendrier du raffinement, p. 58",
  12,
)
const d3Code = ref(
  "ACA-SSL-DINOV3-CODE",
  "facebookresearch/dinov3, rapport technique et implémentation publiée",
)

const grid = (title: string, columns: string[], rows: [string, ...string[]][]): Visual => ({
  kind: "matrix",
  title,
  columns,
  rows: rows.map(([label, ...cells]) => ({ label, cells })),
})

export const lessons: Lesson[] = [
  {
    id: "mae",
    chapter: "apprentissage",
    title: "MAE · apprendre en reconstruisant l’invisible",
    question: "Que peut apprendre un encodeur en ne voyant qu’un quart de l’image ?",
    definition:
      "Un patch est un fragment carré de l’image. Pour apprendre sans étiquette, un Masked Autoencoder (MAE) sépare un codeur ViT qui ne reçoit que les patches visibles et un petit décodeur qui reconstruit les patches masqués. Le signal d’apprentissage vient de l’image elle-même. La cible contient les pixels d’origine de chaque patch caché. Les auteurs comparent les pixels bruts à une variante qui les normalise séparément dans chaque patch.",
    steps: [
      {
        label: "Découper",
        detail:
          "On découpe l’image en carrés, puis on projette les pixels de chaque carré en un vecteur appelé token. Pour l’exercice 4 × 4, chaque case représente un patch. Avec une image de 224 × 224 et des patches de 16, on obtient 14 × 14 = 196 positions.",
      },
      {
        label: "Masquer",
        detail:
          "Le masque retire une fraction des tokens avant le codeur. À 75 %, 49 patches sur 196 restent visibles. L’implémentation projette d’abord tous les patches. Seuls les 49 tokens de patches visibles, accompagnés du jeton de classe, traversent les blocs du codeur.",
      },
      {
        label: "Encoder",
        detail:
          "Le ViT encode les tokens visibles avec une attention qui relie leurs contenus. Avec moins de patches, il y a moins de paires à comparer dans chaque tête d’attention. Le coût total inclut aussi le jeton de classe, les projections et le décodeur.",
      },
      {
        label: "Reconstruire",
        detail:
          "Le décodeur ajoute un jeton de masque appris à chaque position manquante, restaure l’ordre spatial et prédit les pixels de toutes les positions. On calcule l’erreur quadratique moyenne uniquement là où le patch avait été caché.",
      },
      { label: "Réutiliser l’encodeur", detail: "Après le préentraînement, on retire le décodeur de reconstruction. Pour classer une image entière, on donne tous ses patches à l’encodeur et on apprend une tête de classification avec des étiquettes. La sonde linéaire gèle l’encodeur. L’ajustement complet met aussi à jour ses poids." },
    ],
    example:
      "Sur 16 patches, 4 restent visibles. Avec le jeton de classe, les blocs du codeur traitent donc 5 tokens. Le décodeur produit 16 prédictions de patches. Seules les 12 positions cachées contribuent à la perte.",
    caveat:
      "Reconstruire des pixels favorise les détails locaux et la structure spatiale, mais la perte ne garantit pas qu’une représentation soit directement optimale pour une classe. Les taux de masquage, la taille du décodeur et les augmentations appartiennent à la recette publiée et doivent être conservés séparément d’une comparaison de modèles.",
    aliases: ["Masked Autoencoder", "MAE", "jeton masqué", "patch visible", "reconstruction"],
    related: ["token-visuel", "distillation"],
    sources: [mae, maeCode],
  },
  {
    id: "dinov2",
    chapter: "apprentissage",
    title: "DINOv2 · aligner des représentations sans étiquette",
    question:
      "Que compare DINOv2 quand l’étudiant et l’enseignant voient deux recadrages différents ?",
    definition:
      "DINOv2 apprend un encodeur d’images sur des données sélectionnées pour leur diversité. Pour le signal global, l’étudiant doit retrouver, malgré un changement de cadrage, la distribution fournie par l’enseignant sur des prototypes appris. Pour le signal local, il doit retrouver la distribution d’une région que l’on a cachée, à partir de la sortie de l’enseignant qui voit cette région. Une même image fournit ainsi les deux types de cibles.",
    steps: [
      {
        label: "Augmenter",
        detail:
          "Pour préentraîner le ViT-g/14, l’enseignant reçoit uniquement les recadrages larges, toujours sans masque. L’étudiant reçoit les recadrages larges et serrés. Une partie de ses vues larges est masquée pour iBOT.",
      },
      {
        label: "Enseigner",
        detail:
          "Le réseau enseignant ne reçoit pas de gradient. Ses poids suivent une moyenne exponentielle des poids étudiants. La température règle la concentration des scores. L’algorithme de Sinkhorn-Knopp équilibre ensuite l’usage des prototypes sur le lot pour former les cibles.",
      },
      {
        label: "Comparer",
        detail:
          "DINO compare les distributions globales de deux vues différentes par entropie croisée (−Σ p_t log p_s). iBOT compare la prédiction de chaque patch masqué à celle de l’enseignant à la même position du même recadrage large.",
      },
      {
        label: "Évaluer",
        detail:
          "Les auteurs évaluent les représentations gelées par recherche de voisins k-NN et par sonde linéaire. Ce sont deux usages de représentation, pas une preuve que le tronc visuel est optimal pour chaque tâche.",
      },
    ],
    example:
      "La distribution jouet [0,62, 0,21, 0,11, 0,06] représente quatre prototypes. La cross-entropy pénalise surtout l’étudiant s’il donne peu de masse au premier prototype. DINOv2 rapporte que KoLeo améliore la recherche d’instances et que l’objectif MIM améliore les tâches de prédiction dense dans son tableau d’ablation 3.",
    caveat:
      "Les modèles plus petits suivent une autre recette (§5). Le grand ViT-g sert d’enseignant fixe. L’étudiant apprend sur des vues sans masque et sa propre moyenne exponentielle fournit le modèle final.",
    aliases: ["DINOv2", "étudiant-enseignant", "EMA", "iBOT", "KoLeo", "k-NN", "sonde linéaire"],
    related: ["mae", "distillation", "backbone"],
    sources: [d2, ref("ACA-SSL-DINOV2", "§5. Distillation des modèles plus petits avec le ViT-g gelé.", 7), d2Code],
  },
  {
    id: "dinov3",
    chapter: "apprentissage",
    title: "DINOv3 · stabiliser les relations entre patches",
    question: "Comment prolonger un entraînement sans dégrader les cartes de caractéristiques denses ?",
    definition:
      "DINOv3 reprend des objectifs DINO et iBOT à grande échelle, puis ajoute l’ancrage Gram. Au lieu d’imposer à chaque représentation locale de rester identique, la perte compare la matrice de produits scalaires entre patches de l’étudiant et celle d’un enseignant Gram choisi tôt dans l’entraînement. Les directions peuvent donc évoluer si les relations de similarité spatiale sont conservées.",
    steps: [
      {
        label: "Former X",
        detail:
          "Pour P patches et une dimension d, on normalise les représentations locales puis on les range dans X, de forme P × d. Chaque ligne représente un patch et chaque colonne une composante de représentation.",
      },
      {
        label: "Construire Gram",
        detail:
          "Le produit X Xᵀ donne une matrice P × P. La case (i,j) est la similarité entre deux patches. Sa diagonale vaut 1 pour des vecteurs L2-normalisés.",
      },
      {
        label: "Ancrer",
        detail:
          "La perte ‖X_S X_Sᵀ − X_G X_Gᵀ‖²_F rapproche la structure de l’étudiant de celle de l’enseignant Gram. Dans la recette du grand ViT, la perte Gram porte sur les recadrages larges. Après un million d’itérations, le raffinement démarre avec une référence précoce. Toutes les 10 000 itérations, on y copie les poids de l’enseignant principal à moyenne exponentielle, au maximum trois fois (annexe C, p. 58).",
      },
      {
        label: "Raffiner en haute résolution",
        detail:
          "Le rapport calcule aussi un enseignant à résolution ×2 puis sous-échantillonne la carte. La figure 9b compare ces choix et montre que l’enseignant précoce à haute résolution améliore les scores denses dans cette expérience.",
      },
      { label: "Extraire les représentations", detail: "En inférence, un seul passage dans l’encodeur produit un vecteur global pour l’image et un vecteur par patch. Une tête de segmentation exploite la grille locale. L’enseignant et la perte de Gram intervenaient pendant le préentraînement. Le parcours ONNX suit ensuite, sur un petit graphe, l’exécution d’une projection de vecteurs.", lesson: "onnx-runtime" },
    ],
    example:
      "Avec quatre patches, X Xᵀ est une matrice 4 × 4 symétrique. Si deux patches ont le même vecteur normalisé, leurs cases croisées valent 1. Modifier leurs vecteurs tout en conservant leurs produits scalaires laisse la géométrie locale intacte, ce que visualise la matrice de l’atelier.",
    caveat:
      "L’ancrage Gram conserve des relations, pas l’identité numérique de chaque vecteur. Le choix de l’enseignant, l’instant d’activation, la résolution et les poids des pertes sont ceux du rapport DINOv3. Les améliorations citées proviennent de leurs évaluations et ne constituent pas une mesure locale de cette application.",
    aliases: ["DINOv3", "ancrage Gram", "enseignant Gram", "carte dense", "similarité patch"],
    related: ["dinov2", "mae"],
    sources: [d3, ref("ACA-SSL-DINOV3", "Annexe C. Recette ViT-7B et trois mises à jour de la référence Gram au maximum.", 58), d3Code],
  },
]

export const purposes: Record<string, Purpose> = {
  mae: {
    why: "Le masque rend visible la différence entre le calcul sur l’entrée complète et le calcul sur les seuls patches visibles.",
    use: "Faire varier le taux de masquage puis compter les tokens réellement reçus par le codeur. Garder la cible de pixels séparée du coût du décodeur.",
    source: mae.id,
  },
  dinov2: {
    why: "Deux vues de la même image rendent le signal d’apprentissage indépendant d’une étiquette de classe.",
    use: "Comparer la distribution de l’enseignant à celle de l’étudiant et distinguer l’objectif global DINO de l’objectif local iBOT.",
    source: d2.id,
  },
  dinov3: {
    why: "Une matrice de similarité montre ce que l’ancrage Gram préserve réellement quand les vecteurs locaux évoluent.",
    use: "Faire tourner les trois vecteurs ensemble, puis un seul. Repérer quelles cases de la matrice changent et relier ces écarts à la perte.",
    source: d3.id,
  },
}

export const cases: Record<string, CaseStudy> = {
  mae: {
    simple:
      "Cacher des patches transforme l’image en question à trous. Le codeur doit produire une représentation utile à partir de ce qui reste.",
    real: {
      title: "Recette MAE publiée",
      detail:
        "Le papier MAE sépare un codeur visible d’un décodeur qui reconstruit les patches masqués. L’atelier réduit la grille pour compter explicitement les tokens.",
      source: mae,
    },
    title: "Combien de patches passent dans le codeur et combien sont évalués ?",
    setup: "Exercice construit sur 16 patches, avec une cible de reconstruction par patch.",
    states: [
      {
        label: "Masque 50 %",
        visual: grid("Patches visibles et masqués", ["visible", "masqué"], [["image", "8", "8"]]),
        operation: "8 patches entrent dans le codeur.",
        result: "La cible porte sur les 8 patches absents.",
      },
      {
        label: "Masque 75 %",
        visual: grid("Patches visibles et masqués", ["visible", "masqué"], [["image", "4", "12"]]),
        operation: "4 patches entrent dans le codeur.",
        result: "La cible porte sur les 12 patches absents.",
      },
    ],
    insight:
      "Le décodeur prédit toujours les 16 positions. Passer de 50 % à 75 % de masque réduit de 8 à 4 le nombre de patches traités par le codeur et augmente de 8 à 12 le nombre de prédictions prises en compte dans la perte.",
    challenge: {
      question: "Avec 196 patches et 75 % de masque, combien restent visibles ?",
      answer: "49 patches, car 196 × 0,25 = 49.",
    },
    source: mae,
    code: {
      title: "Compter les patches",
      language: "Python 3",
      snippet: "n = 14 * 14\nmask = 0.75\nprint(int(n * (1 - mask)), int(n * mask))",
      expected: "49 147",
      why: "Le calcul sépare le nombre de tokens envoyés au codeur de la taille de la cible.",
    },
  },
  dinov2: {
    simple:
      "L’enseignant attribue une probabilité à chacun des prototypes appris. L’étudiant apprend à rendre deux vues compatibles.",
    real: {
      title: "Ablation DINOv2",
      detail:
        "Le tableau 3 sépare l’effet de KoLeo et du MIM sur des tâches globales, de segmentation et de recherche d’images.",
      source: d2,
    },
    title: "Quelle perte lit-on dans une paire de vues ?",
    setup: "Distribution cible et sortie étudiante jouets, avec quatre prototypes.",
    states: [
      {
        label: "Cible concentrée",
        visual: grid(
          "Distribution de prototypes",
          ["c1", "c2", "c3", "c4"],
          [["enseignant", "0,642", "0,289", "0,048", "0,021"]],
        ),
        operation: "La vue du professeur attribue le plus de masse à c1.",
        result: "Une sortie étudiante proche de cette distribution reçoit une perte plus faible.",
      },
      {
        label: "Cible étalée",
        visual: grid(
          "Distribution après température plus haute",
          ["c1", "c2", "c3", "c4"],
          [["enseignant", "0,339", "0,289", "0,201", "0,172"]],
        ),
        operation: "Avec les mêmes scores, passer de T = 0,10 à T = 0,50 fait passer la probabilité du premier prototype de 64,2 % à 33,9 %.",
        result: "Les prototypes secondaires comptent davantage dans l’entropie croisée.",
      },
    ],
    insight:
      "La température change le signal numérique. Elle ne change pas l’image ni le nombre de classes humaines, car il n’y en a pas dans cette cible.",
    challenge: {
      question: "Quel réseau reçoit le gradient dans DINOv2 ?",
      answer:
        "L’étudiant. L’enseignant suit une moyenne exponentielle et ne reçoit pas le gradient de la perte.",
    },
    source: d2,
    code: {
      title: "Calculer une entropie croisée",
      language: "Python 3",
      snippet:
        "import math\nt = [0.642, 0.289, 0.048, 0.021]\ns = [0.633, 0.258, 0.086, 0.023]\npertes = [-a * math.log(b) for a, b in zip(t, s)]\nprint([round(p, 3) for p in pertes])\nprint(round(sum(pertes), 3))",
      expected: "[0.294, 0.392, 0.118, 0.079]\n0.882",
      why: "Chaque probabilité du professeur pondère le logarithme de la sortie étudiante correspondante. Cet extrait utilise les probabilités arrondies à trois décimales. Le laboratoire conserve les probabilités complètes, ce qui explique le dernier chiffre différent.",
    },
  },
  dinov3: {
    simple:
      "La matrice Gram transforme une carte de patches en une carte de relations. On peut alors inspecter la structure locale sans exiger les mêmes coordonnées de représentation.",
    real: {
      title: "Ancrage Gram dans DINOv3",
      detail:
        "La section 4.2 définit la perte entre le Gram de l’étudiant et celui de l’enseignant Gram. La section 4.3 étudie l’enseignant à résolution double et la figure 9b compare les choix.",
      source: d3,
    },
    title: "Que préserve exactement Gram ?",
    setup:
      "Trois représentations L2-normalisées, réduites à deux composantes pour lire les produits scalaires.",
    states: [
      {
        label: "Patches proches",
        visual: grid(
          "Matrice de similarités",
          ["p1", "p2", "p3"],
          [
            ["p1", "1", "1", "0"],
            ["p2", "1", "1", "0"],
            ["p3", "0", "0", "1"],
          ],
        ),
        operation: "Les patches 1 et 2 ont des vecteurs identiques.",
        result: "La paire (1,2) et sa symétrique valent 1.",
      },
      {
        label: "Rotation de p2 seul",
        visual: grid(
          "Matrice calculée après rotation locale",
          ["p1", "p2", "p3"],
          [
            ["p1", "1", "0,91", "0"],
            ["p2", "0,91", "1", "0,42"],
            ["p3", "0", "0,42", "1"],
          ],
        ),
        operation: "Tourner p2 seul modifie ses relations avec p1 et p3.",
        result: "Pour cette rotation de 25°, quatre cases changent et la somme des écarts carrés devient positive.",
      },
    ],
    insight:
      "La matrice est symétrique parce que le produit scalaire l’est. Une relation dense peut être préservée même si les vecteurs individuels changent de base.",
    challenge: {
      question: "Combien de cases possède Gram pour P patches ?",
      answer:
        "P² cases. Elle reste symétrique, donc les paires hors diagonale sont redondantes pour la lecture mais toutes contribuent à la norme de Frobenius telle qu’écrite.",
    },
    source: d3,
    code: {
      title: "Former une matrice Gram",
      language: "Python 3",
      snippet:
        "X = [[1, 0], [1, 0], [0, 1]]\nG = [[sum(a*b for a,b in zip(x,y)) for y in X] for x in X]\nprint(G)",
      expected: "[[1, 1, 0], [1, 1, 0], [0, 0, 1]]",
      why: "Les trois lignes sont déjà unitaires. Les produits scalaires donnent exactement la matrice affichée dans le laboratoire.",
    },
  },
}

export const guides: Record<string, VisualGuide> = {
  mae: {
    title: "Du masque à la cible pixel",
    source: mae,
    steps: [
      {
        label: "Découper",
        visual: grid(
          "Image de 4 × 4 patches",
          ["col. 1", "col. 2", "col. 3", "col. 4"],
          [
            ["ligne 1", "p1", "p2", "p3", "p4"],
            ["ligne 2", "p5", "p6", "p7", "p8"],
            ["ligne 3", "p9", "p10", "p11", "p12"],
            ["ligne 4", "p13", "p14", "p15", "p16"],
          ],
        ),
        explanation:
          "Chaque position garde son adresse. Dans le papier, une image 224 × 224 et un patch 16 donnent 196 tokens.",
      },
      {
        label: "Retirer",
        visual: grid(
          "Séquence envoyée au codeur",
          ["visible", "masqué"],
          [
            ["compte", "49", "147"],
            ["rôle", "entrée ViT", "cible"],
          ],
        ),
        explanation:
          "Dans l’exemple de 196 patches, les blocs du codeur reçoivent 49 tokens de patches et un jeton de classe. Les 147 patches masqués servent de cibles.",
      },
      {
        label: "Reconstruire",
        visual: grid(
          "Perte sur patches absents",
          ["p1", "p2", "p3"],
          [
            ["cible", "pixels", "pixels", "pixels"],
            ["prédiction", "ŷ1", "ŷ2", "ŷ3"],
          ],
        ),
        explanation:
          "Le décodeur prédit chaque position. La figure montre trois positions cachées dont les pixels entrent dans le calcul de l’erreur.",
      },
    ],
  },
  dinov2: {
    title: "De deux vues à une cible de prototypes",
    source: d2,
    steps: [
      {
        label: "Deux vues",
        visual: grid(
          "Même image, deux entrées",
          ["enseignant", "étudiant"],
          [
            ["recadrage", "global", "local"],
            ["mise à jour", "moyenne exp.", "gradient"],
          ],
        ),
        explanation:
          "L’enseignant voit des recadrages larges et l’étudiant peut voir une vue locale. Les pixels diffèrent, le contenu partagé sert de signal.",
      },
      {
        label: "Prototypes",
        visual: grid(
          "Sorties avant softmax",
          ["c1", "c2", "c3", "c4"],
          [
            ["logit enseignant", "0,42", "0,34", "0,16", "0,08"],
            ["logit étudiant", "0,38", "0,29", "0,18", "0,05"],
          ],
        ),
        explanation:
          "Les colonnes sont des prototypes appris. Pour cette paire fictive, on divise les scores par T = 0,10 puis on applique softmax. Cet exercice sur une image isole l’effet de la température. La recette publiée équilibre aussi les cibles sur le lot.",
      },
      {
        label: "Croiser",
        visual: grid(
          "Contributions de l’entropie croisée",
          ["c1", "c2", "c3", "c4"],
          [
            ["p_t", "0,642", "0,289", "0,048", "0,021"],
            ["−p_t log p_s", "0,293", "0,392", "0,117", "0,081"],
          ],
        ),
        explanation:
          "L’entropie croisée additionne ces quatre contributions non arrondies et vaut environ 0,883 dans cet exercice. iBOT reprend une idée analogue au niveau des patches masqués.",
      },
    ],
  },
  dinov3: {
    title: "Des vecteurs à la matrice Gram",
    source: d3,
    steps: [
      {
        label: "Normaliser",
        visual: grid(
          "Trois patches, deux composantes",
          ["p1", "p2", "p3"],
          [
            ["X", "(1,0)", "(1,0)", "(0,1)"],
            ["norme", "1", "1", "1"],
          ],
        ),
        explanation:
          "Les lignes sont normalisées L2. Leur produit scalaire permet de lire directement une similarité comprise entre −1 et 1.",
      },
      {
        label: "Comparer",
        visual: grid(
          "Enseignant Gram",
          ["p1", "p2", "p3"],
          [
            ["p1", "1", "1", "0"],
            ["p2", "1", "1", "0"],
            ["p3", "0", "0", "1"],
          ],
        ),
        explanation:
          "La matrice est symétrique. Les patches 1 et 2 sont identiques dans cet exemple, le patch 3 est orthogonal.",
      },
      {
        label: "Ancrer",
        visual: grid(
          "Écart de Frobenius",
          ["rotation commune", "p2 seul"],
          [["‖G_s−G_g‖²_F", "0,00", "4(1−cos θ)"]],
        ),
        explanation:
          "Une rotation commune ne change aucune relation. Une rotation locale change quatre cases croisées. Avec les trois vecteurs de l’exercice, la perte vaut exactement 4(1 − cos θ).",
      },
    ],
  },
}
