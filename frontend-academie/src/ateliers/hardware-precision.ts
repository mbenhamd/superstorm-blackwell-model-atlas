import type { CaseStudy } from "./types"
import { ask, cell, drawing, lanes, matrix, python, real, ref, state } from "./hardware-visuals"

const bf = ref(
  "ACAD-BF16",
  "TensorRT Accuracy Considerations · Reduced Precision Data Types, Impact of ULP on Large-Magnitude Values",
)
const fp = ref("ACAD-FP8-FORMATS", "Micikevicius et al., arXiv v2 · §3 tableau 1, §4.2 tableau 5")
const ints = ref(
  "ATTQ-INT4",
  "ONNX QuantizeLinear-24 · Summary, arrondi au plus proche pair, saturation int4",
)
const nv = ref("ATTQ-TE-NV", "Transformer Engine · NVFP4 Tensor Representation, 1D block scaling")
const mx = ref("ATTQ-OCPMX", "OCP MX v1.0 · tableau 1, §5.3.3, §5.4.1 et §6.1")
const ptq = ref(
  "R20-LC-GEMMA",
  "LLM Compressor, exemple Gemma 4 · NUM_CALIBRATION_SAMPLES, MAX_SEQUENCE_LENGTH et multimodal inference",
)
const qat = ref(
  "ACAD-QUANT-WORKFLOWS",
  "TensorRT 11.5 · Quantization Workflows, Quantization-Aware Training et Explicit Quantization",
)
const fa = {
  ...ref(
    "ATTF-FLASHATTENTION",
    "Dao et al., arXiv v2 · §3.1 p. 5, annexe B.2 p. 18–19, algorithme 3 p. 20",
  ),
  page: 20,
}
const fpPaper = {
  ...ref(
    "ACAD-FP8-FORMATS",
    "Micikevicius et al., arXiv v2 · §3 tableau 1 p. 3 et §4.2 calibration, tableau 5 p. 6",
  ),
  page: 6,
}
export const precision: Record<string, CaseStudy> = {
  "bf16-fp16": {
    simple:
      "Deux nombres de même taille peuvent avoir des graduations différentes. Si on ajoute une quantité trop petite, l’arrondi peut nous ramener exactement à la graduation de départ.",
    real: real(
      "Les pertes de précision décrites dans TensorRT",
      "Le guide de précision de TensorRT distingue le débordement en FP16 de l’écart entre nombres voisins, qui grandit avec leur magnitude. On isole ce second effet pour BF16 et FP16.",
      bf,
    ),
    title: "Peut-on ajouter 1 à 256 ?",
    setup:
      "On calcule 256 + 1 exactement, puis on stocke le résultat arrondi au plus proche. En cas d’égalité on choisit le voisin dont le dernier bit de fraction est pair.",
    states: [
      state(
        "Stocker en BF16",
        lanes(
          "Autour de 256 · sept bits de fraction",
          ["Voisins", "256", cell("257 demandé", "amber"), "258"],
          ["Distances", "1 à gauche", "1 à droite"],
          ["Stocké", cell("256", "green")],
        ),
        "L’intervalle entre puissances de deux commence à 2⁸. Le pas est 2⁸/2⁷ = 2. À mi-chemin, le dernier bit de 256 est pair.",
        "L’incrément disparaît à l’écriture. L’erreur sur 257 vaut −1.",
      ),
      state(
        "Stocker en FP16",
        lanes(
          "Même intervalle · dix bits de fraction",
          ["Graduations", "256", "256,25", "256,5", "256,75", cell("257", "green")],
          ["Distance au niveau choisi", "0"],
        ),
        "Le pas vaut 2⁸/2¹⁰ = 0,25. Avancer de quatre graduations donne exactement 257.",
        "Aucun écart à l’écriture de cette somme.",
      ),
    ],
    insight:
      "Additionner plusieurs fois avec un arrondi à chaque écriture peut perdre chaque incrément. Un accumulateur de précision supérieure change le moment où cet arrondi intervient.",
    challenge: ask(
      "En BF16, additionner quatre unités dans un accumulateur exact puis écrire une seule fois donne quoi ?",
      "260, représentable puisqu’il est pair dans cet intervalle. Quatre écritures BF16 successives à partir de 256 redonneraient quatre fois 256.",
    ),
    source: bf,
  },
  fp8: {
    simple:
      "Un octet peut réserver davantage de graduations entre deux nombres proches, ou atteindre des nombres beaucoup plus grands. Le choix dépend des amplitudes réellement manipulées.",
    real: real(
      "Les deux encodages de Micikevicius et al.",
      "Le tableau 1 de FP8 Formats for Deep Learning fixe les champs d’exposant et de fraction de E4M3 et E5M2. Les auteurs distinguent aussi les besoins des activations et des gradients.",
      fp,
    ),
    title: "Coder un détail et un pic dans la même paire",
    setup:
      "Les deux valeurs sont 1,375 et 1 024. Échelle 1, arrondi au plus proche pair et conversion saturante. On change seulement l’encodage.",
    states: [
      state(
        "E4M3",
        matrix(
          "Trois bits de fraction, maximum 448",
          ["Entrée", "Code décodé", "Erreur absolue"],
          ["Détail", "1,375", cell("1,375", "green"), "0"],
          ["Pic", "1 024", cell("448", "amber"), "576"],
        ),
        "Près de 1, la grille progresse par 1/8. Trois pas atteignent 1,375. À l’autre extrémité le mode saturant ramène le pic à 448.",
        "Le détail survit exactement et le pic est tronqué.",
      ),
      state(
        "E5M2",
        matrix(
          "Deux bits de fraction, maximum 57 344",
          ["Entrée", "Code décodé", "Erreur absolue"],
          ["Détail", "1,375", cell("1,5", "amber"), "0,125"],
          ["Pic", "1 024", cell("1 024", "green"), "0"],
        ),
        "1,375 est à mi-chemin entre 1,25 et 1,5. Le dernier bit est pair pour 1,5. La puissance de deux 1 024 est dans la plage normale.",
        "Le pic est conservé et le détail est arrondi.",
      ),
    ],
    insight:
      "Une erreur de saturation appelle un autre diagnostic qu’une erreur entre deux échelons. La meilleure grille dépend des valeurs et de leur influence sur la sortie.",
    challenge: ask(
      "Si la paire devient [1,5 ; 256], ces deux observations départagent-elles les formats ?",
      "Non. 1,5 et 256 sont exactement représentables dans les deux encodages à cette échelle.",
    ),
    source: fp,
  },
  int4: {
    simple:
      "Seize codes suffisent si chaque code désigne une graduation connue. Le point zéro indique le code qui sert d’origine. Un code négatif peut alors représenter une valeur positive.",
    real: real(
      "L’opérateur QuantizeLinear d’ONNX",
      "L’opérateur documente l’échelle, le point zéro et les bornes −8 à 7 du type int4. Il applique un arrondi avant l’addition du point zéro et la saturation.",
      ints,
    ),
    title: "Glisser l’origine pour coder des températures positives",
    setup:
      "Échelle de 0,5 degré par cran, codes signés −8…7, trois lectures de 0, 3 et 5 degrés. On modifie uniquement le code qui représente zéro.",
    states: [
      state(
        "Origine au code 0",
        matrix(
          "Code = arrondi(x / 0,5) + 0, puis saturation",
          ["0°", "3°", "5°"],
          ["Code", "0", "6", cell("7", "amber")],
          ["Relu", "0°", "3°", "3,5°"],
        ),
        "La plage de reconstruction est [−4 ; 3,5]. Pour 5 degrés le code idéal serait 10, au-dessus du dernier emplacement signé.",
        "La dernière lecture perd 1,5 degré.",
      ),
      state(
        "Origine au code −4",
        matrix(
          "Code = arrondi(x / 0,5) − 4, puis saturation",
          ["0°", "3°", "5°"],
          ["Code", "−4", "2", "6"],
          ["Relu", "0°", "3°", cell("5°", "green")],
        ),
        "Décoder consiste maintenant à calculer 0,5 × (code + 4). La plage entière glisse vers [−2 ; 5,5] sans changer l’écart entre graduations.",
        "Les trois températures sont exactes, au prix d’une plage négative raccourcie.",
      ),
    ],
    insight:
      "Changer le point zéro déplace la plage. La maintenir documentée est indispensable pour interpréter les mêmes quatre bits.",
    challenge: ask(
      "Au point zéro −4, que devient une lecture de −3 degrés ?",
      "Le code idéal vaut −10, ramené à −8. Le décodage donne 0,5 × (−8 + 4) = −2 degrés.",
    ),
    source: ints,
    code: python(
      "Encoder puis relire les températures",
      `for origine in (0, -4):
    codes = [max(-8, min(7, round(x / 0.5) + origine))
             for x in (0, 3, 5)]
    print(codes, [0.5 * (q - origine) for q in codes])`,
      "[0, 6, 7] [0.0, 3.0, 3.5]\n[-4, 2, 6] [0.0, 3.0, 5.0]",
      "Le bornage porte sur le code après déplacement de l’origine.",
    ),
  },
  nvfp4: {
    simple:
      "Un petit groupe partage un multiplicateur, comme une unité écrite une seule fois pour une colonne entière. Il faut relire cette unité avec le code de chaque nombre pour retrouver sa valeur.",
    real: real(
      "La représentation 1D de Transformer Engine",
      "NVIDIA décrit un facteur FP32 commun au tenseur et, en mode 1D, un facteur E4M3 par groupe de 16 valeurs E2M1. Deux codes locaux identiques de blocs différents peuvent désigner deux poids différents.",
      nv,
    ),
    title: "Décoder le même code dans deux blocs NVFP4",
    setup:
      "Une ligne de 32 poids contient deux blocs complets de 16. L’échelle globale vaut 2. On suit le premier emplacement de chaque bloc. Ses bits E2M1 sont 0 | 10 | 1, soit +2¹ × (1 + ½) = +3 avant les deux échelles.",
    states: [
      state(
        "Deux facteurs de bloc identiques",
        drawing(
          "nvfp4-un",
          "Deux blocs, une échelle par groupe de seize",
          "Ligne de 32 codes répartis en deux groupes de seize. Avec un facteur de bloc de 0,5 et un facteur global de 2, le code binaire 0101, décodé en +3, donne 3 dans chaque groupe.",
        ),
        "La valeur réelle de chaque emplacement suivi est le produit 3 × 0,5 × 2.",
        "Les deux codes reconstruisent la même valeur.",
      ),
      state(
        "Changer le facteur du bloc B",
        drawing(
          "nvfp4-deux",
          "Modifier une unité de reconstruction locale",
          "La grille conserve 32 codes sur 4 bits. Le facteur local de B monte à 0,75. Son premier poids reconstruit passe de 3 à 4,5.",
        ),
        "Les quatre bits du poids restent 0101. Modifier l’unité partagée multiplie toutes les reconstructions du bloc B par 0,75/0,5 = 1,5.",
        "Le poids suivi en B passe à 4,5. Le poids suivi en A reste à 3.",
      ),
    ],
    insight:
      "Ces 32 codes compacts occupent 16 octets, les deux facteurs locaux 2 octets. Le facteur global FP32 ajoute 4 octets pour le tenseur entier, avant alignement.",
    challenge: ask(
      "Si on doublait seulement le facteur global à partir du second état, quelles valeurs lirait-on ?",
      "6 et 9. Le facteur global intervient dans tous les blocs, contrairement au facteur de B.",
    ),
    source: nv,
    code: python(
      "Décoder deux codes NVFP4 compactés",
      `octet = 0b11010101
magnitudes = [0, 0.5, 1, 1.5, 2, 3, 4, 6]
for local in (0.5, 0.75):
    valeurs = []
    for q in (octet & 15, octet >> 4):
        signe = -1 if q & 8 else 1
        valeurs.append(signe * magnitudes[q & 7] * local * 2)
    print(valeurs)`,
      "[3.0, -3.0]\n[4.5, -4.5]",
      "Cet octet pédagogique contient deux E2M1 de signes opposés. On choisit ici l’ordre demi-octet bas puis haut, sans prétendre décoder une disposition spécifique de checkpoint.",
    ),
  },
  mxfp4: {
    simple:
      "Dans un bloc MXFP4, 32 petites valeurs partagent une puissance de deux. Pour multiplier deux blocs entre eux, on peut regrouper les facteurs communs après les petits produits.",
    real: real(
      "Le produit scalaire de la spécification OCP MX",
      "La section 6.1 de la spécification écrit le produit scalaire comme le produit des deux échelles multiplié par la somme des produits des éléments. Le tableau 1 fixe 32 éléments et une échelle E8M0 pour MXFP4.",
      mx,
    ),
    title: "Multiplier deux blocs dont on connaît les échelles",
    setup:
      "Dans chaque bloc de 32, seuls les deux premiers codes décodés sont non nuls. A commence par [1,5 ; 2], B par [2 ; −1]. Les 30 autres contributions valent zéro.",
    states: [
      state(
        "Échelles A = 2 et B = 4",
        lanes(
          "Décoder puis multiplier",
          ["Bloc A", "3", "4", "0 × 30"],
          ["Bloc B", "8", "−4", "0 × 30"],
          ["Produits", "24", "−16", "somme = 8"],
        ),
        "En regroupant les échelles, la somme locale vaut 1,5 × 2 + 2 × (−1) = 1. Multiplier par 2 × 4 redonne 8.",
        "Produit scalaire du bloc = 8.",
      ),
      state(
        "Doubler l’échelle de B",
        lanes(
          "Les codes demeurent identiques",
          ["Bloc A", "3", "4", "0 × 30"],
          ["Bloc B", cell("16", "accent"), cell("−8", "accent"), "0 × 30"],
          ["Produits", "48", "−32", cell("somme = 16", "green")],
        ),
        "Le facteur E8M0 de B passe de 4 à 8, deux puissances de deux consécutives. Chaque produit double, y compris le produit négatif.",
        "2 × 8 × 1 = 16. La largeur des codes demeure de quatre bits.",
      ),
    ],
    insight:
      "Lorsque plusieurs paires de blocs utilisent des facteurs différents, il faut appliquer la paire d’échelles correspondante à chaque somme partielle avant de réunir les contributions.",
    challenge: ask(
      "Si les deux produits locaux s’annulent exactement, doubler cette échelle fait-il sortir la somme de zéro ?",
      "Non. Le même facteur multiplie les deux termes du bloc. Leur somme locale nulle reste nulle.",
    ),
    source: mx,
    code: python(
      "Factoriser les échelles d’un produit scalaire",
      `a = [1.5, 2] + [0] * 30
b = [2, -1] + [0] * 30
for echelle_b in (4, 8):
    direct = sum((2*x) * (echelle_b*y) for x, y in zip(a, b))
    local = sum(x*y for x, y in zip(a, b))
    print(direct, 2 * echelle_b * local)`,
      "8.0 8.0\n16.0 16.0",
      "Les deux colonnes comparent le décodage de chaque nombre au regroupement des facteurs communs. Les opérations du jouet sont exactes.",
    ),
  },
  echelle: {
    simple:
      "Une échelle décide de la taille d’un pas entre deux codes entiers. Rétrécir le pas garde un petit signal visible, mais rapproche aussi la dernière graduation disponible.",
    real: real(
      "Les échelles de QuantizeLinear",
      "ONNX décrit des échelles appliquées à un tenseur entier ou à des groupes précis de valeurs. Dans les deux vues on garde le même groupe et le même point zéro pour isoler l’effet du pas.",
      ints,
    ),
    title: "Échanger du détail contre de la portée",
    setup:
      "Trois valeurs positives 0,25, 1 et 3 sont codées en INT4 signé. Point zéro 0, arrondi au plus proche pair, saturation au code 7 pour les grands positifs.",
    states: [
      state(
        "Un cran de 0,5",
        matrix(
          "Reconstruction après arrondi",
          ["0,25", "1", "3"],
          ["Code", cell("0", "amber"), "2", "6"],
          ["Relu", "0", "1", "3"],
        ),
        "0,25 est à mi-chemin entre zéro et 0,5. L’arrondi pair choisit zéro. La valeur de 3 se situe encore sur la grille.",
        "La borne supérieure vaut 7 × 0,5 = 3,5.",
      ),
      state(
        "Un cran de 0,25",
        matrix(
          "Même nombre de codes",
          ["0,25", "1", "3"],
          ["Code", cell("1", "green"), "4", cell("7", "amber")],
          ["Relu", "0,25", "1", "1,75"],
        ),
        "La petite valeur tombe maintenant sur le premier cran positif. Pour 3, il faudrait le code 12, que quatre bits signés ne permettent pas.",
        "La borne tombe à 1,75. La grande valeur perd 1,25.",
      ),
    ],
    insight:
      "Le choix du pas dépend de la distribution des entrées et de leur importance pour la tâche. Une même largeur de quatre bits laisse cette décision ouverte.",
    challenge: ask(
      "Si seules les valeurs 0,25 et 1 sont observées ensuite, quel pas suffit dans cet exemple ?",
      "0,25 reconstruit les deux exactement. Cette conclusion dépend de la population observée.",
    ),
    source: ints,
  },
  ptq: {
    simple:
      "Après avoir entraîné un modèle, on peut l’observer sur quelques exemples pour choisir ses graduations. Un type d’entrée absent de cette répétition peut demander une plage qu’on a oubliée.",
    real: real(
      "La recette Gemma 4 de LLM Compressor",
      "La recette tronque les textes à 2 048 jetons, écarte ceux qui sont plus courts, puis en sélectionne 32. Elle fournit ensuite un exemple de code pour interroger le modèle quantifié sur une image avant de le sauvegarder. La maquette ci-dessous utilise une grille entière pour isoler la sélection des exemples.",
      ptq,
    ),
    title: "Un nouveau document dépasse la plage de calibration",
    setup:
      "On suit une activation scalaire positive. La règle fixe le pas au maximum observé divisé par 7. Le test séparé contient toujours deux valeurs, 1 et 6.",
    states: [
      state(
        "Calibration de maximum 3,5",
        lanes(
          "Quelles lectures après l’export ?",
          ["Pas", "3,5 / 7 = 0,5"],
          ["Valeur 1", "code 2", "relu 1"],
          ["Valeur 6", "code idéal 12", "code 7", "relu 3,5"],
        ),
        "Les poids sont fixes. On calcule le facteur à partir de la calibration seule puis on traite le test avec ces graduations.",
        "Sur le test, une valeur est tronquée et l’erreur absolue maximale atteint 2,5.",
      ),
      state(
        "Inclure un exemple de magnitude 7",
        lanes(
          "Plage étendue avec le même nombre de codes",
          ["Pas", "7 / 7 = 1"],
          ["Valeur 1", "code 1", "relu 1"],
          ["Valeur 6", "code 6", cell("relu 6", "green")],
        ),
        "L’exemple ajouté appartient à la calibration. La règle inchangée choisit un pas deux fois plus grand et couvre jusqu’à 7.",
        "Sur ces deux observations de test, l’erreur devient nulle.",
      ),
    ],
    insight:
      "Le choix des documents a modifié le codage sans réentraînement. Il faut aussi évaluer les petites activations, car l’extension de la plage écarte les graduations.",
    challenge: ask(
      "Un autre test contient 0,5. Lequel des deux exports le représente exactement ?",
      "Le premier. Avec un pas de 0,5 il utilise le code 1. Avec un pas de 1, il tombe entre deux codes et subit une erreur de 0,5.",
    ),
    source: ptq,
  },
  qat: {
    simple:
      "Le modèle peut s’entraîner en voyant dès maintenant les graduations qu’il utilisera plus tard. Il garde des poids de travail précis pour accumuler des corrections trop petites pour bouger tout de suite d’un cran.",
    real: real(
      "L’entraînement QAT de TensorRT",
      "Le guide décrit une quantification simulée des poids et activations pendant l’entraînement. Les effets de l’arrondi entrent dans le calcul de l’erreur, puis l’export explicite peut les représenter par des opérations de quantification et de déquantification.",
      qat,
    ),
    title: "Comment quatre petites corrections font bouger un code",
    setup:
      "Un poids maître w = 0,41, une entrée 1, une cible 1. La prédiction est w arrondi au multiple de 0,5 le plus proche. Pour ce jouet on utilise un gradient de substitution égal à prédiction − cible et un pas d’apprentissage de 0,2.",
    states: [
      state(
        "Première correction",
        lanes(
          "Poids maître et valeur vue au passage avant",
          ["Poids maître", "0,41", "→ 0,51"],
          ["Valeur arrondie", "0,5", "→ 0,5"],
          ["Correction", "−0,2 × (0,5 − 1) = +0,1"],
        ),
        "Le passage avant voit 0,5. Le poids précis reçoit +0,1, mais sa valeur 0,51 reste plus proche de 0,5 que de 1.",
        "L’erreur quadratique divisée par deux reste (0,5 − 1)²/2 = 0,125.",
      ),
      state(
        "Poursuivre les corrections",
        lanes(
          "Le seuil du prochain cran est 0,75",
          ["Poids maître", "0,51", "0,61", "0,71", cell("0,81", "green")],
          ["Valeur arrondie", "0,5", "0,5", "0,5", cell("1", "green")],
        ),
        "À 0,81, la prédiction arrondie bascule à 1. Avec la même règle, la prochaine correction vaut zéro.",
        "La prédiction exportable atteint la cible, bien que le poids maître se trouve à 0,81.",
      ),
    ],
    insight:
      "Le gradient de substitution est une hypothèse explicite de l’exercice. La dérivée classique de l’arrondi est nulle à l’intérieur de chaque palier.",
    challenge: ask(
      "Que se passe-t-il si l’on remplace le poids maître par son code arrondi après chaque mise à jour en partant de 0,5 ?",
      "Chaque proposition vaut 0,6 et se réarrondit à 0,5. La correction accumulée est perdue et le poids ne franchit jamais 0,75.",
    ),
    source: qat,
    code: python(
      "Voir le seuil franchi",
      `poids = 0.41
for etape in range(5):
    predit = round(poids / 0.5) * 0.5
    print(etape, round(poids, 2), predit)
    poids -= 0.2 * (predit - 1)`,
      "0 0.41 0.5\n1 0.51 0.5\n2 0.61 0.5\n3 0.71 0.5\n4 0.81 1.0",
      "On corrige le poids précis à partir de l’erreur de sa version arrondie.",
    ),
  },
  "papier-flashattention": {
    simple:
      "Pendant l’entraînement, il faut remonter d’une réponse vers les nombres qui l’ont produite. On peut garder tous les coefficients, ou garder assez d’indices pour retrouver un coefficient au moment où il sert.",
    real: real(
      "La passe arrière de FlashAttention",
      "Dao et al. expliquent dans la section 3.1 qu’ils conservent la sortie de l’attention et les statistiques de normalisation. L’annexe B.2 montre comment retrouver des blocs de probabilités et distribuer le gradient aux valeurs V.",
      fa,
    ),
    title: "Retrouver la part de chaque valeur dans une correction",
    setup:
      "Une requête lit trois valeurs [10, 4, 8]. Les scores sont [0, ln 2, 0]. Leurs exponentielles sont proportionnelles à [1, 2, 1]. Une petite hausse de 0,1 de la sortie augmenterait l’objectif d’entraînement d’environ 0,4. Le gradient reçu vaut donc 4. Sans masque ni dropout.",
    states: [
      state(
        "Conserver les probabilités",
        drawing(
          "gradient-stocke",
          "Comment quatre unités de gradient se partagent",
          "Une unité vers V1, deux vers V2 et une vers V3. Les branches utilisent les coefficients un quart, un demi, un quart conservés en HBM.",
        ),
        "La sortie vaut (10 + 2 × 4 + 8)/4 = 6,5. Si la deuxième valeur augmente de δ, la sortie augmente de δ/2. Le gradient reçu est donc multiplié par 1/2 pour cette valeur. Le même raisonnement s’applique aux deux autres.",
        "Pour cette unique requête et un gradient reçu de 4, les probabilités donnent les gradients des trois valeurs [1, 2, 1].",
      ),
      state(
        "Reconstituer chaque coefficient",
        drawing(
          "gradient-recalcul",
          "Le même gradient à partir de deux statistiques",
          "Les scores 0, ln 2 et 0 se renormalisent autour de ln 2 avec une somme de 2. On retrouve les gradients 1, 2 et 1.",
        ),
        "Les blocs de Q et K redonnent les scores. La même référence m et le même diviseur ℓ restituent les coefficients de la ligne complète, même si on les calcule un à un.",
        "Même correction vers V. On échange le stockage de la matrice entière entre les passes contre du calcul pendant le retour.",
      ),
    ],
    insight:
      "Pour N requêtes et N clés, garder P exige N² nombres par tête. Les statistiques par ligne grandissent avec N. La sortie O sert aussi aux autres gradients. Une génération sans apprentissage n’appelle pas cette passe arrière.",
    challenge: ask(
      "Si le gradient de sortie vaut −2 au lieu de 4, quel gradient arrive à la deuxième valeur ?",
      "−1. Le coefficient de V₂ vaut toujours 1/2. Changer la sensibilité reçue multiplie les trois gradients par −1/2.",
    ),
    source: fa,
    code: python(
      "Retrouver un gradient sans conserver P",
      `from math import exp, log
scores = (0, log(2), 0)
maximum = max(scores)
somme = sum(exp(s - maximum) for s in scores)
for score in scores:
    print(4 * exp(score - maximum) / somme)`,
      "1.0\n2.0\n1.0",
      "Le programme illustre la reconstruction d’une ligne. Le noyau de l’article recalcule les scores par blocs à partir de Q et K.",
    ),
  },
  "papier-formats-fp8": {
    simple:
      "Si le plus grand nombre d’un groupe impose l’unité de tous les autres, un nombre minuscule peut tomber plus près de zéro que du premier cran. Séparer deux groupes donne à chacun sa propre unité.",
    real: real(
      "La calibration par canal du papier FP8",
      "Au §4.2, les auteurs utilisent le maximum de chaque canal pour calibrer les poids. Pour les activations, ils testent des méthodes par tenseur. Le cas construit isole la granularité avec l’encodage E4M3 du tableau 1.",
      fpPaper,
    ),
    title: "Un seul poids extrême efface-t-il un petit canal ?",
    setup:
      "Deux canaux contiennent les poids de deux sorties différentes. Le canal A contient [2⁻⁹, 448] et B contient [896, 1 792]. Pour chaque groupe, s = maximum/448. On encode x/s en E4M3 puis on relit s × code. La plus petite valeur FP8 positive est 2⁻⁹ (bits 00000001).",
    states: [
      state(
        "Une échelle pour tous",
        drawing(
          "fp8-canal-global",
          "Près de zéro avec le facteur global 4",
          "Sur un axe gradué en unités de 2 puissance moins neuf, les plus petits niveaux reconstructibles sont 0 et 4. Le poids demandé à 1 est plus proche de zéro.",
        ),
        "Le premier poids, exprimé dans l’unité commune, est quatre fois plus petit que le premier sous-normal. Il tombe sous le milieu entre zéro et 2⁻⁹. Le plus grand poids est représenté exactement.",
        "La reconstruction perd toute la première composante de A.",
      ),
      state(
        "Une échelle par canal",
        drawing(
          "fp8-canal-local",
          "Le premier niveau positif rejoint le petit poids",
          "Le même axe présente désormais des niveaux à 0, 1, 2, 3 et 4. Au facteur de canal 1, le petit poids est reconstructible exactement.",
        ),
        "A retrouve sa propre unité puisque son maximum est 448. Son premier poids atteint exactement le premier sous-normal positif. B conserve le facteur 4 et encode 896 et 1 792 par 224 et 448.",
        "Les quatre reconstructions sont exactes. Il faut conserver deux facteurs au lieu d’un.",
      ),
    ],
    insight:
      "Dans cette paire de canaux, le facteur par canal déplace le point milieu entre zéro et le premier sous-normal reconstruit. Le petit poids passe ainsi de zéro à une valeur représentable. Changer la granularité ne convertit pas toute valeur réelle en une graduation exacte, et quatre poids ne suffisent pas à prédire un score de tâche.",
    challenge: ask(
      "Si le poids 1 792 se déplace dans le canal A, son petit voisin est-il encore protégé par une échelle par canal ?",
      "Non. Le maximum de A impose à nouveau s = 4 à ses voisins. L’emplacement de l’extrême par rapport aux frontières des groupes détermine ce qui est protégé.",
    ),
    source: fpPaper,
    code: python(
      "Explorer toutes les valeurs E4M3 positives",
      `grille = [f * 2**-9 for f in range(8)]
for e in range(1, 16):
    for f in range(7 if e == 15 else 8):
        grille.append(2**(e - 7) * (1 + f / 8))
def relire(x, s):
    return s * min(grille, key=lambda q: abs(q - x/s))
canaux = [[2**-9, 448], [896, 1792]]
for c in canaux:
    print([relire(x, 4) for x in c],
          [relire(x, max(c)/448) for x in c])`,
      "[0.0, 448.0] [0.001953125, 448.0]\n[896.0, 1792.0] [896.0, 1792.0]",
      "La grille énumère les valeurs finies positives et zéro. Aucune entrée de ce calcul ne tombe à égale distance de deux voisins.",
    ),
  },
}
