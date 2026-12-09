import type { Citation, DiagramStep, Figure, Lesson, Paper } from "../types"

const cite = (key: string, at: string): Citation => ({ id: "ACA-VIS-" + key, at })
const edge = (at: string) => cite("EDGE", at)
const gtr = (at: string) => cite("GTR", at)
const ecCode = (at: string) => cite("ECVIT-CODE", at)
const conv = cite("CONV", "Conv2d, définition de la corrélation croisée, paramètres et rubrique Shape")
const stemCode = cite("GTR-STEM", "ConvPyramidPatchEmbed.__init__ et forward")
const vit = cite("VIT", "§3.1, équations 1 à 4 et figure 1")
const detr = cite("DETR", "§3.1–3.2, équations 1 à 3 et figure 2")
const coco = cite("COCO", "COCOeval.evaluateImg, accumulate, summarize et Params.setDetParams")
const c2f = cite("GTR-C2F", "_C2f.forward et GTREncoder.__init__/forward")
const configX = cite("GTR-CONFIG", "ViTAdapterSpatialSwiGLU, GTREncoder, GTRTransformer et GTRCriterion")
const swiglu = cite("GTR-SWIGLU", "SpatialSwiGLU.__init__/forward et VisionTransformerSpatialSwiGLU.forward")
const matchCode = cite("GTR-MATCH", "HungarianMatcher.forward, construction de C et séparation par groupe")
const criterion = cite("GTR-CRITERION", "GTRCriterion.forward, _get_go_indices et loss_labels_mal")
const decCode = cite("GTR-DECODE", "GTRTransformer._get_decoder_input et learn_query_content")
const localCredit = "Schéma pédagogique du support fourni iCTrainer 33, section « Comprendre les deux articles ». Auteur graphique et licence de réutilisation non précisés."
const fig = (name: string, alt: string, caption: string, credit = localCredit): Figure => ({
  file: "figures/" + name, alt, caption, credit,
})
const step = (label: string, detail: string, lesson?: string): DiagramStep => ({ label, detail, lesson })
const lesson = (body: Omit<Lesson, "chapter">): Lesson => ({ chapter: "vision", ...body })

export const lessons: Lesson[] = [
  lesson({
    id: "pixel", title: "Pixel", question: "Quelle information une case de l’image contient-elle ?",
    definition: "Le pixel échantillonne une image à une position de sa grille. Sa valeur peut être une intensité ou un vecteur de mesures. Les coordonnées désignent un emplacement dans l’image acquise. La correspondance avec une longueur physique dépend de l’optique, de la distance et du rééchantillonnage.",
    steps: [
      step("Position", "Dans un tenseur H × W × C, la ligne y et la colonne x localisent l’échantillon."),
      step("Valeur", "Une image RVB fournit trois composantes à cet emplacement. Une image en niveaux de gris peut en fournir une seule.", "canal-image"),
      step("Prétraitement", "Dans la configuration de validation de GTR, le rouge codé 80 devient 80/255 ≈ 0,314. La normalisation par canal donne ensuite (80/255 − 0,485)/0,229 ≈ −0,748 à l’entrée du réseau. Une valeur négative indique ici un rouge sous la moyenne de référence."),
    ],
    example: "Une image RVB de 640 × 640 contient 409 600 positions et 1 228 800 valeurs de composantes. Un pixel de coordonnées (120, 45) peut contenir le triplet (220, 100, 40) dans une image encodée sur huit bits par composante.",
    caveat: "Un pixel ne correspond pas à un objet. Un même objet peut couvrir des milliers de pixels et un pixel de bord peut intégrer des contributions de plusieurs surfaces.",
    sources: [cite("CS231N", "Architecture Overview, volumes d’entrée RVB"), cite("GTR-BASE", "val_dataloader.dataset.transforms, ConvertPILImage puis Normalize")], related: ["canal-image", "resolution-spatiale", "tenseur"],
  }),
  lesson({
    id: "canal-image", title: "Canal", question: "Que compte le troisième axe d’une carte de caractéristiques ?",
    definition: "Un canal associe un scalaire à chaque position. À l’entrée, les canaux peuvent correspondre aux composantes rouge, verte et bleue. Après une convolution, chaque canal de sortie est la réponse d’un filtre appris sur toute la grille.",
    steps: [
      step("Lire", "À une position d’une carte H × W × 48, le descripteur est un vecteur de 48 valeurs."),
      step("Mélanger", "Une convolution dense peut combiner les 48 canaux d’entrée dans chaque canal de sortie.", "convolution"),
      step("Conserver ou changer la largeur", "Un noyau 1 × 1 peut produire 96 composantes en chaque point tout en conservant H et W si son pas vaut un."),
    ],
    example: "Dans le stem d’ECDet-X, le premier étage transforme 640 × 640 × 3 en 320 × 320 × 48. Le nombre de canaux a augmenté alors que le nombre de positions a été divisé par quatre.",
    caveat: "L’ordre physique des axes peut être NCHW ou NHWC. Les caractéristiques apprises n’ont généralement pas d’étiquette interprétable canal par canal.",
    sources: [conv, ecCode("ConvPyramidPatchEmbed")], related: ["pixel", "filtre-convolutif", "stem"],
  }),
  lesson({
    id: "filtre-convolutif", stepLayout: "facets", title: "Filtre convolutif", question: "Pourquoi un filtre de taille 3 × 3 peut-il avoir 27 poids ?",
    definition: "Un filtre définit les poids utilisés pour produire un canal de sortie. Dans une convolution dense, chaque position du noyau porte un coefficient pour chaque canal d’entrée. Le même ensemble de poids sert à toutes les positions de sortie.",
    steps: [
      step("Support spatial", "Un noyau 3 × 3 considère neuf positions autour du centre."),
      step("Profondeur du filtre", "Avec trois canaux d’entrée et un seul groupe, neuf positions multiplient trois composantes, soit 27 coefficients."),
      step("Banque de filtres", "Chaque canal de sortie dispose de son filtre. Les biais éventuels ajoutent un scalaire par canal de sortie."),
    ],
    example: "Le premier étage du stem de largeur finale 384 a 48 filtres de 3 × 3 × 3, donc 1 296 poids convolutifs hors biais et normalisation. La taille de l’image n’intervient pas dans ce produit.",
    caveat: "Une convolution par groupes restreint les connexions entre canaux. Avec autant de groupes que de canaux d’entrée et un multiplicateur de un, le filtre spatial par canal ne contient que neuf poids.",
    sources: [conv, ecCode("ConvPyramidPatchEmbed.__init__")], related: ["canal-image", "convolution", "spatial-swiglu"],
  }),
  lesson({
    id: "convolution", title: "Convolution", question: "Comment obtenir une valeur de sortie à partir d’un voisinage ?",
    definition: "À chaque emplacement, la couche multiplie les valeurs du voisinage par les poids correspondants, additionne les produits sur les axes spatiaux et les canaux connectés, puis ajoute un biais éventuel. PyTorch nomme Conv2d cette corrélation croisée à poids appris.",
    steps: [
      step("Extraire", "La taille du noyau, la dilation et la convention de bord déterminent les échantillons disponibles.", "padding-image"),
      step("Pondérer", "L’orientation et le signe des coefficients déterminent à quels motifs la réponse augmente."),
      step("Déplacer", "Les mêmes poids s’appliquent à l’emplacement suivant, décalé du pas choisi.", "stride"),
    ],
    example: "Sur une ligne [2, 5, 4], avec les coefficients [−1, 0, 1] et sans biais, la réponse centrale vaut −2 + 0 + 4 = 2. Un noyau suivant le même principe en 2D peut répondre à un contraste orienté.",
    caveat: "Le partage des poids favorise l’équivariance aux translations. Le sous-échantillonnage et les bords peuvent rompre une correspondance exacte entre déplacement d’entrée et déplacement de sortie.",
    sources: [conv, cite("CS231N", "Convolutional Layer, Local Connectivity et Parameter Sharing")], related: ["filtre-convolutif", "stride", "champ-recepteur"],
  }),
  lesson({
    id: "padding-image", title: "Padding spatial", question: "D’où viennent les valeurs manquantes au bord d’une convolution ?",
    definition: "Le padding prolonge chaque axe avant l’application du noyau. Avec un remplissage nul, une lecture hors image contribue zéro sur l’axe concerné. Le padding détermine aussi l’alignement entre la première sortie et l’entrée.",
    steps: [
      step("Prolonger", "Un pixel de padding à gauche et à droite transforme une longueur H en H + 2 positions accessibles au noyau."),
      step("Mesurer le noyau", "Un noyau de longueur k et de dilation d couvre 1 + d(k − 1) positions en incluant les intervalles."),
      step("Compter", "Pour un padding symétrique p et un pas s, H′ = ⌊(H + 2p − d(k − 1) − 1)/s⌋ + 1."),
    ],
    example: "Avec H = 640, p = 1, k = 3, d = 1 et s = 2, on obtient ⌊639/2⌋ + 1 = 320. Avec H = 641, on obtient 321.",
    caveat: "La réflexion ou la répétition du bord donnent la même taille de sortie pour le même p, mais changent la valeur calculée près des limites.",
    sources: [conv, cite("RF", "Computing receptive field region in input image")], related: ["stride", "champ-recepteur"],
  }),
  lesson({
    id: "stride", title: "Pas spatial", question: "Quel déplacement dans l’image sépare deux tokens voisins ?",
    definition: "Le stride d’une couche est le déplacement de sa fenêtre dans l’entrée pour passer d’une sortie à la suivante. À travers plusieurs couches, le pas effectif dans l’image initiale est le produit de leurs pas.",
    steps: [
      step("Premier pas", "Un pas 2 produit une sortie toutes les deux positions de la grille précédente."),
      step("Composer", "Après quatre couches de pas 2, deux centres voisins sont distants de 2 × 2 × 2 × 2 = 16 pixels d’entrée."),
      step("Séparer les grandeurs", "Le pas indique la distance entre centres. Le champ récepteur indique la largeur du domaine contribuant à un centre.", "champ-recepteur"),
    ],
    example: "À 640 pixels de côté, quatre convolutions 3 × 3 avec padding 1 et pas 2 produisent les côtés 320, 160, 80 puis 40. Une variation d’un indice dans la dernière grille déplace le centre de 16 pixels.",
    caveat: "Avec 641 pixels de côté, le stem seul donne 321, 161, 81 puis 41. L’adaptateur d’ECDet reconstruit pourtant chaque côté avec la division entière 641 ÷ 16, soit 40. Une grille de 41² tokens ne se remet pas en 40² positions de même largeur. Le nombre de sorties du stem ne suffit donc pas à valider une taille d’entrée pour le détecteur entier.",
    sources: [conv, stemCode, ecCode("ConvPyramidPatchEmbed et ViTAdapter.forward, calcul de H_c et W_c puis view")], related: ["padding-image", "stem", "champ-recepteur"],
  }),
  lesson({
    id: "champ-recepteur", title: "Champ récepteur", question: "Pourquoi un token de pas 16 peut-il dépendre de 31 × 31 pixels ?",
    definition: "Le champ récepteur théorique est l’ensemble des entrées susceptibles d’influencer une sortie. Pour un chemin de convolutions non dilatées, on suit deux nombres par axe, la largeur r et le saut j entre centres. Ils valent tous deux 1 à l’entrée.",
    steps: [
      step("Élargir", "Pour une couche de noyau k et de pas s, calculer r′ = r + (k − 1)j avec le saut de la couche précédente."),
      step("Espacer", "Mettre ensuite à jour j′ = sj. Pour quatre noyaux 3 de pas 2, r suit 1, 3, 7, 15, 31 et j suit 1, 2, 4, 8, 16."),
      step("Localiser", "Avec le padding 1 à chaque étape, le token i est centré sur 16i. Son intervalle théorique inclusif s’étend de 16i − 15 à 16i + 15."),
    ],
    example: "Le token 2 peut utiliser les pixels 17 à 47 et le token 3 les pixels 33 à 63. Leur intersection contient 15 positions. En deux dimensions, des voisins horizontaux intérieurs partagent une bande de 15 × 31 pixels.",
    caveat: "Ce calcul porte sur la sortie du stem, avec des normalisations en mode évaluation. L’influence effective varie avec les poids et les activations. En mode entraînement, les statistiques d’une BatchNorm peuvent aussi relier plusieurs positions et exemples.",
    figures: [fig("notion-champ-recepteur.png", "Un token du quatrième étage est relié à trois, sept, quinze puis trente et une cases en remontant vers les pixels.", "Projection sur un axe. Le token 0 s’étend théoriquement de −15 à 15, dont 16 positions de l’image. Pour une largeur de 640, le dernier centre est 624 et son intervalle 609–639 reste dans l’image.")],
    sources: [cite("RF", "Computing receptive field size et Computing receptive field region in input image"), ecCode("ConvPyramidPatchEmbed"), conv], related: ["stride", "patch-visuel", "stem"], demo: "vision",
  }),
  lesson({
    id: "resolution-spatiale", stepLayout: "facets", title: "Résolution spatiale", question: "Qu’est-ce qui change quand la grille possède davantage de positions ?",
    definition: "La résolution spatiale d’une carte est son nombre de positions en hauteur et en largeur. Agrandir l’image avant le backbone et agrandir une carte de caractéristiques après le backbone sont deux opérations aux effets différents.",
    steps: [
      step("Échantillonner l’entrée", "Avec un pas fixe de 16, passer de 640 à 1 280 pixels de côté fait passer la grille de 40 × 40 à 80 × 80 et multiplie le nombre de tokens par quatre."),
      step("Raffiner une carte", "Une interpolation 40 × 40 → 80 × 80 calcule de nouvelles valeurs à partir de la carte disponible. Elle fournit au détecteur davantage de positions d’interrogation.", "pyramide"),
      step("Changer la profondeur", "Appliquer un bloc supplémentaire peut enrichir le contexte de chaque descripteur tout en conservant le même nombre de positions.", "profondeur-visuelle"),
    ],
    example: "Dans le tableau 6 de GTR-S avec Objects365, l’AP des petits objets passe de 36,4 à 42,4 lorsque le côté d’entrée passe de 640 à 1 280. La latence médiane publiée passe simultanément de 1,225 à 2,529 ms.",
    caveat: "L’effet dépend de la taille des objets. Entre ces deux résolutions, l’AP des grands objets passe de 70,2 à 70,0. Même pour les petits, il existe des replis intermédiaires, de 41,4 à 40,7 entre 896 et 960 pixels. Ces résultats portent sur COCO et le chronométrage sur RTX 4090.",
    sources: [gtr("Tableau 6 et annexe E.2, protocole de latence"), edge("§3.2, construction de la pyramide")], related: ["profondeur-visuelle", "pyramide", "mesures-vision"],
  }),
  lesson({
    id: "profondeur-visuelle", title: "Profondeur du réseau", question: "Que distingue la sortie du bloc 4 de celle du bloc 12 ?",
    definition: "La profondeur compte les transformations déjà traversées. Dans ECViT et dans GTR, douze blocs modifient les descripteurs sur une grille de pas 16. Les descripteurs intermédiaires et finaux ont des contextes et des transformations différents sur des positions correspondantes.",
    steps: [
      step("Comparer les axes", "La forme d’une carte décrit sa grille H × W et ses C canaux. L’indice du bloc décrit l’étape de calcul."),
      step("Prélever", "ECDet recueille les deux dernières sorties. GTR utilise les sorties des blocs 4, 8 et 12, numérotés à partir de 1."),
      step("Exploiter", "Le module suivant combine les profondeurs et rééchantillonne les cartes pour la tête de détection.", "pyramide"),
    ],
    example: "Avec une image de 640 × 640, les blocs 4, 8 et 12 de GTR-X délivrent chacun 40 × 40 × 384 caractéristiques. Leur concaténation selon les canaux au pas 16 forme un tenseur 40 × 40 × 1 152.",
    caveat: "Une couche profonde ne donne pas systématiquement une carte plus grossière. Cette correspondance dépend des couches qui changent explicitement le pas.",
    figures: [fig("notion-resolution-profondeur.png", "La rangée supérieure conserve la grille en traversant douze blocs. Trois grilles de densité différente recouvrent le même disque en dessous.", "Les cases superposées au disque illustrent des positions échantillonnées. Le nombre de centres dans une forme varie avec sa position et ses bords. Une interpolation ne retrouve pas les détails supprimés en entrée.")],
    sources: [edge("§3.2, figure 3"), gtr("§2, figure 2, tableau 16"), configX], related: ["resolution-spatiale", "backbone", "c2f-gtr"],
  }),
  lesson({
    id: "patch-visuel", title: "Patch", question: "Comment un carré de pixels devient-il un descripteur appris ?",
    definition: "Le ViT d’origine partitionne l’image en patches carrés non chevauchants de côté P. Il aplatit P × P × C valeurs puis applique la même projection linéaire à chaque patch. Les vecteurs obtenus servent d’entrée au Transformer.",
    steps: [
      step("Découper", "Pour des côtés divisibles par P, le nombre de patches vaut (H/P)(W/P)."),
      step("Projeter", "Chaque patch devient un vecteur de dimension D. Une convolution dense de noyau P et de pas P peut réaliser cette projection."),
      step("Positionner", "Le ViT d’origine ajoute des embeddings de position appris et un jeton de classification. D’autres backbones choisissent un autre préfixe et un autre encodage."),
    ],
    example: "Une entrée RVB de 224 × 224 et P = 16 donne 196 patches. Chaque patch porte 768 valeurs brutes. D, la largeur de sortie choisie par le modèle, pourrait être différente de 768.",
    caveat: "Le mot patch apparaît aussi dans des réseaux dont le stem possède des fenêtres chevauchantes. Il faut lire le noyau et le pas effectifs pour déterminer les pixels accessibles.",
    sources: [vit, edge("§3.2, Convolutional stem et tableau 8")], related: ["token-visuel", "champ-recepteur", "stem"],
  }),
  lesson({
    id: "token-visuel", title: "Token visuel", question: "Que désigne un token à la sortie du stem ?",
    definition: "Un token visuel est le vecteur associé à une position de la grille latente. Aplatir la grille en séquence change les indices sans effacer le lien entre un vecteur et ses coordonnées. Au fil des blocs, le contenu de ce vecteur devient contextuel.",
    steps: [
      step("Former la grille", "Sur 640 × 640 avec un pas de 16, le stem génère 40 × 40 positions.", "stem"),
      step("Lire le vecteur", "Le canal c de la carte au point (y, x) devient la composante c du token. Pour un aplatissement ligne par ligne, son indice vaut yW′ + x."),
      step("Propager le contexte", "ECViT mélange les tokens avec l’attention globale. GTR les mélange avec une récurrence orientée et une convolution locale."),
    ],
    example: "Sur 1 472 × 1 472, cette géométrie donne 92 × 92 = 8 464 tokens spatiaux. Le rapport 2 166 784 / 8 464 = 256 porte sur les positions. Pour ECDet-X, chaque token de patch a 384 composantes. La grille représente alors 8 464 × 384 = 3 250 176 scalaires, contre 2 166 784 × 3 = 6 500 352 pour l’image RVB. Leur rapport en octets dépend aussi du format des nombres.",
    caveat: "La grille contient uniquement les tokens d’image. Le registre d’ECViT porte la séquence de 1 600 à 1 601 éléments pour une image de 640 × 640.",
    figures: [fig("notion-token.png", "Une image, quatre grilles de plus en plus petites, puis un vecteur extrait d’une position de la grille finale.", "Les cases dessinées sont schématiques. Les centres des cellules finales sont espacés de 16 pixels. Le domaine théorique de chaque vecteur intérieur mesure 31 × 31 pixels pour le stem représenté.")],
    sources: [ecCode("VisionTransformer.forward"), stemCode, edge("Tableau 1"), gtr("Tableau 16")], related: ["patch-visuel", "champ-recepteur", "registre-visuel"], demo: "vision",
  }),
  lesson({
    id: "stem", title: "Stem convolutionnel", question: "Comment les quatre étages d’entrée construisent-ils la grille de pas 16 ?",
    definition: "Le stem transforme les mesures brutes en descripteurs avant les blocs du backbone. Dans les deux implémentations étudiées, ConvPyramidPatchEmbed enchaîne quatre convolutions 3 × 3 de pas 2. Les trois premières comportent normalisation et ReLU. La dernière projette vers la largeur D.",
    steps: [
      step("Première réduction", "Pour D = 384, l’entrée RVB de 640 × 640 passe à 320 × 320 × 48."),
      step("Construire le voisinage", "Les deux étages suivants produisent 160 × 160 × 96 puis 80 × 80 × 192. Des non-linéarités séparent ces opérations.", "activation-visuelle"),
      step("Former les tokens", "La projection finale produit 40 × 40 × 384. Le réseau conserve un voisinage chevauchant entre deux positions adjacentes.", "token-visuel"),
    ],
    example: "Dans l’ablation ECDet-M du tableau 8, la projection 16 × 16 à pas 16 donne 53,5 box AP et le stem de dilation 1 donne 54,3. L’AP des petits objets passe de 33,7 à 35,9.",
    caveat: "Augmenter encore la dilation de la dernière convolution du stem donne 53,0 AP pour d = 2 et 53,6 pour d = 3 dans ce tableau. Un champ théorique plus large ne suffit donc pas à prévoir le score.",
    sources: [ecCode("ConvPyramidPatchEmbed.__init__/forward"), stemCode, edge("Tableau 8, ablation ECDet-M")], related: ["champ-recepteur", "token-visuel", "backbone"],
  }),
  lesson({
    id: "activation-visuelle", stepLayout: "facets", title: "Activation du stem et des blocs", question: "Pourquoi intercaler ReLU, GELU ou SiLU entre des projections ?",
    definition: "Une succession d’applications affines reste affine. Une activation dépendant non linéairement de la valeur introduit des changements de pente. Le réseau peut ainsi moduler sa réponse selon le signal présent à cet emplacement.",
    steps: [
      step("Rectifier", "ReLU(x) = max(0, x). Son gradient vaut zéro du côté strictement négatif. Le stem l’applique après ses trois premières normalisations."),
      step("Pondérer une valeur", "GELU(x) = xΦ(x), où Φ est la fonction de répartition normale standard. Le MLP d’ECViT l’emploie entre ses deux projections."),
      step("Former une porte", "SiLU(x) = xσ(x), avec σ(x) = 1/(1 + exp(−x)). GTR multiplie cette activation par une branche de valeurs. Une porte SiLU peut prendre des valeurs négatives ou supérieures à un.", "spatial-swiglu"),
    ],
    example: "Pour x = −2, ReLU vaut 0, SiLU vaut environ −0,238 et GELU environ −0,046. La combinaison ReLU(x + 1) − 2 ReLU(x) + ReLU(x − 1) forme un triangle de hauteur 1 centré en zéro.",
    caveat: "Le coefficient σ(x) est borné entre zéro et un. La sortie xσ(x) garde la dimension du signal et n’est pas bornée dans cet intervalle. Une courbe plus lisse ne donne pas à elle seule une prévision de l’AP.",
    figures: [fig("notion-activation.png", "Valeurs numériques et courbes de ReLU, SiLU et GELU, sigmoïde isolée et exemple d’une bosse obtenue avec trois ReLU.", "Le panneau de la sigmoïde trace le facteur de SiLU. Le panneau des trois activations trace les sorties complètes. Les nombres du tableau sont arrondis.")],
    sources: [ecCode("VisionTransformer.__init__, Mlp et ConvPyramidPatchEmbed"), cite("GELU", "§2, définition de xΦ(x)"), swiglu], related: ["stem", "spatial-swiglu"],
  }),
  lesson({
    id: "backbone", title: "Backbone visuel", question: "Quelles sorties le tronc du réseau livre-t-il aux têtes de prédiction ?",
    definition: "Le backbone, ou tronc d’extraction, calcule des représentations de l’image. Un module intermédiaire peut les combiner ou changer leur résolution. Les têtes spécialisées décodent ensuite des classes, des boîtes, des masques ou des points selon la tâche.",
    steps: [
      step("Extraire", "Le stem puis les blocs du tronc calculent des vecteurs positionnés dans une grille.", "stem"),
      step("Organiser", "Le module de fusion multi-échelle, souvent appelé neck, met plusieurs cartes à disposition de la tête.", "pyramide"),
      step("Prédire", "ECDet emploie un décodeur à requêtes. Le travail de localisation et de classement utilise l’ensemble du détecteur.", "requete-objet"),
    ],
    example: "Un ECViT-S+ à douze blocs constitue le tronc d’ECDet-X. Les nombres de paramètres ou la latence du détecteur complet comprennent aussi l’encodeur hybride et le décodeur.",
    caveat: "La réutilisation d’une architecture pour une autre tâche ne garantit pas des poids finaux identiques. Les couches effectivement réentraînées et les données de supervision déterminent le modèle obtenu.",
    sources: [edge("§3.1–3.4, figure 2, tableau 1"), gtr("§2 et figure 2")], related: ["ecdet", "gtr", "pyramide"],
  }),
  lesson({
    id: "pyramide", stepLayout: "facets", title: "Pyramide multi-échelle", question: "Comment obtenir trois échelles à partir d’un backbone qui n’en calcule qu’une ?",
    definition: "Une pyramide associe plusieurs résolutions au même champ d’image. ECDet et GTR conservent le pas 16 dans le tronc. Ils produisent les pas 8, 16 et 32 dans le module de fusion, selon deux constructions différentes.",
    steps: [
      step("Fusion ECDet", "Moyenner élément par élément les sorties des blocs 11 et 12, interpoler bilinéairement vers chaque échelle, puis projeter les niveaux prévus par la variante avec un noyau 1 × 1. L’encodeur hybride traite la carte grossière avec attention avant la fusion convolutive entre échelles.", "ecdet"),
      step("Fusion GTR", "Rééchantillonner les sorties des blocs 4, 8 et 12 avant de les réunir. L’équation 5 de l’annexe B décrit une interpolation bilinéaire. Dans GTREncoder de la révision épinglée, le niveau fin utilise une convolution transposée apprise, le niveau natif une identité et le niveau grossier une convolution de pas 2. Les formes concordent, les valeurs et les paramètres peuvent différer."),
      step("Combiner les profondeurs de GTR", "Concaténer les trois résultats par canaux à une même échelle, puis appliquer un C2f et une normalisation sur les canaux.", "c2f-gtr"),
    ],
    example: "Avec des vecteurs A = [1, 4] et B = [3, 8], la moyenne vaut [2, 6]. La concaténation [1, 4, 3, 8] conserve les deux sources jusqu’au mélange appris. Pour une entrée de 640, les trois côtés de sortie sont 80, 40 et 20.",
    caveat: "Suréchantillonner la carte fine offre plus de positions au décodeur. L’interpolation seule ne fournit aucune mesure supplémentaire de la scène et la convolution transposée apprend une reconstruction dépendante des données.",
    sources: [edge("§3.2, figure 3 et tableau 9"), ecCode("ViTAdapter.forward, interpolate et projector"), gtr("Annexe B.1, équations 4–6, notamment interpolation dans Rₛ"), c2f], related: ["profondeur-visuelle", "resolution-spatiale", "c2f-gtr"],
  }),
  lesson({
    id: "classification", title: "Classification d’image", question: "Quelle cible apprend une tête de classification globale ?",
    definition: "Une tête de classification transforme une représentation globale en scores de catégories pour l’image. En classification exclusive, le modèle affecte une probabilité à chaque classe par softmax. Des étiquettes simultanées demandent une convention différente, par exemple une sigmoïde indépendante par classe.",
    steps: [
      step("Agréger l’image", "Dans le ViT d’origine, un jeton de classification ajouté à l’entrée interagit avec les patches et fournit le descripteur final."),
      step("Calculer les scores", "Une projection produit un logit par classe. Le softmax exponentie puis divise chaque valeur par la somme des exponentielles."),
      step("Comparer à la cible", "Pour une seule classe vraie, l’entropie croisée pénalise le logarithme négatif de la probabilité attribuée à cette classe."),
    ],
    example: "Des logits [0, ln 3] donnent [0,25, 0,75]. Si la deuxième classe est la cible, la perte vaut −ln(0,75), soit environ 0,288. Une telle sortie ne dit pas où se trouve l’objet.",
    caveat: "Le token de classification du ViT sert à une sortie globale. Le registre d’ECViT est retiré avant la construction des cartes destinées à la détection.",
    sources: [vit, cite("CS231N", "Architecture Overview, sorties de classification"), ecCode("VisionTransformer.forward, retrait du préfixe")], related: ["detection", "registre-visuel"],
  }),
  lesson({
    id: "detection", title: "Détection d’objets", question: "Comment représenter plusieurs objets d’une même catégorie dans une image ?",
    definition: "La détection produit un ensemble d’occurrences. Chaque prédiction possède une classe, un score et une géométrie, souvent une boîte alignée sur les axes. L’annotation associe une identité d’instance à une région de référence.",
    steps: [
      step("Proposer", "Un détecteur à requêtes construit plusieurs hypothèses sur les objets visibles.", "requete-objet"),
      step("Localiser", "La boîte peut être décrite par ses deux coins ou par son centre, sa largeur et sa hauteur. Le repère et la normalisation doivent être les mêmes pour prédiction et vérité terrain."),
      step("Évaluer", "Les détections sont ordonnées par score. L’évaluation décide si chacune correspond à une référence encore disponible pour sa classe et le seuil choisi.", "ap-detection"),
    ],
    example: "Une image contenant trois vélos peut avoir trois boîtes de classe vélo. Une seule boîte couvrant les trois laisse généralement plusieurs références sans détection individuelle.",
    caveat: "Le score de classe et la fidélité géométrique sont deux dimensions de qualité. Un modèle peut reconnaître la classe correcte tout en délimitant mal l’objet.",
    sources: [detr, coco], related: ["classification", "segmentation", "iou"],
  }),
  lesson({
    id: "segmentation", title: "Segmentation", question: "Deux vélos voisins peuvent-ils recevoir la même étiquette sans être confondus ?",
    definition: "La segmentation sémantique prédit une classe par pixel. La segmentation d’instances produit un masque associé à chaque occurrence et à sa classe. Deux objets de même catégorie peuvent ainsi posséder deux masques distincts.",
    steps: [
      step("Définir l’unité", "Pour la segmentation sémantique, agréger les pixels par classe. Pour les instances, garder l’appariement entre masque, classe et objet."),
      step("Prédire un masque", "Une tête spatiale combine des caractéristiques denses avec une représentation d’objet. ECInsSeg réutilise le tronc et l’encodeur de la famille EdgeCrafter."),
      step("Comparer les sorties", "La mask AP de COCO compare les masques de chaque instance. Une mIoU sémantique moyenne les IoU par classe sur des ensembles de pixels."),
    ],
    example: "Fusionner deux vélos d’une même classe peut laisser la carte sémantique exacte alors que l’évaluation par instance voit un seul masque pour deux références. Les contours des deux vélos deviennent déterminants.",
    caveat: "Une box AP et une mask AP sont des nombres issus d’objets géométriques différents. Même les masques d’un détecteur dont les boîtes sont parfaites peuvent avoir des contours imprécis.",
    sources: [cite("MASK", "§1–3, segmentation sémantique, instances et branche de masque"), edge("§3.4, tableau 4"), gtr("Annexe C, tableaux 8 et 11"), coco], related: ["detection", "iou", "ap-detection"],
  }),
  lesson({
    id: "iou", title: "Intersection sur union", question: "Comment quantifier le recouvrement entre une prédiction et sa cible ?",
    definition: "Pour deux régions A et B d’union non vide, IoU = aire(A ∩ B) / aire(A ∪ B). Le rapport vaut 1 pour deux régions identiques et 0 pour des régions disjointes. Le même principe s’applique aux pixels d’un masque et aux aires de boîtes.",
    steps: [
      step("Intersecter", "Pour deux boîtes alignées, intersecter les intervalles en x et en y. Un intervalle vide donne une intersection nulle."),
      step("Unir", "Ajouter les deux aires et soustraire l’intersection comptée deux fois."),
      step("Prolonger en GIoU", "Si C est le plus petit rectangle englobant les deux boîtes, GIoU = IoU − aire(C ∖ (A ∪ B)) / aire(C). Par exemple, deux carrés de côté 1 alignés et séparés par un vide de largeur 1 ont une IoU nulle, une aire englobante de 3 et une GIoU de −1/3. Avec un vide de largeur 2, l’IoU reste nulle et la GIoU passe à −2/4."),
    ],
    example: "Deux carrés 10 × 10 décalés de deux unités horizontalement ont 80 unités² communes et 120 unités² d’union. Leur IoU vaut 2/3. À classe correcte, cette géométrie passe le seuil 0,50 et échoue au seuil 0,75.",
    caveat: "À décalage identique en pixels, la pénalité relative peut être beaucoup plus forte sur une petite boîte. La classe, le score, les doublons et les règles concernant les foules interviennent ensuite dans l’AP.",
    sources: [cite("GIOU", "§3, algorithmes 1 et 2"), coco], related: ["ap-detection", "appariement-hongrois"],
  }),
  lesson({
    id: "ap-detection", title: "Précision moyenne COCO", question: "Qu’agrège réellement une box AP de 58,9 ?",
    definition: "L’average precision évalue le classement des détections en fonction de leur score et la qualité de leur localisation. COCO calcule une précision interpolée sur 101 niveaux de rappel, puis agrège les valeurs définies sur les catégories et dix seuils d’IoU de 0,50 à 0,95 par pas de 0,05.",
    steps: [
      step("Classer et apparier", "À classe et seuil donnés, l’évaluateur fait correspondre les détections aux annotations image par image dans l’ordre des scores, selon ses règles pour les foules et les cas ignorés."),
      step("Tracer précision et rappel", "À chaque préfixe du classement agrégé, précision = VP/(VP + FP) et rappel = VP/(nombre de références évaluées). L’enveloppe de précision est échantillonnée aux 101 niveaux."),
      step("Moyenner", "En mode standard par catégorie, COCOeval garde au plus les 100 meilleurs scores de la catégorie dans chaque image. L’AP principale combine toutes les aires et les dix seuils d’IoU. AP50, AP75 et AP des petits objets restreignent explicitement certaines dimensions."),
    ],
    example: "Deux références de même classe et trois détections donnent, dans l’ordre des scores, vrai positif, faux positif, vrai positif. Les couples (rappel, précision) aux trois rangs valent (0,5 ; 1), (0,5 ; 0,5), (1 ; 2/3). Sur les 101 niveaux de rappel, l’enveloppe vaut 1 aux 51 niveaux de 0 à 0,50 inclus, puis 2/3 aux 50 suivants. L’AP de cette classe à ce seuil est (51 + 50 × 2/3)/101 ≈ 0,835.",
    caveat: "58,9 points d’AP ne signifient pas que 58,9 % des objets sont détectés à un seuil de confiance fixé. L’appariement de COCO pendant l’évaluation diffère aussi de l’assignation globale utilisée pour entraîner DETR.",
    sources: [coco, gtr("Tableau 7, colonnes AP, AP50, AP75 et tailles")], related: ["iou", "detection", "mesures-vision"],
  }),
  lesson({
    id: "requete-objet", title: "Requête objet", question: "Que représente l’une des 300 entrées du décodeur ?",
    definition: "Une requête objet est une hypothèse que le décodeur affine en consultant les caractéristiques visuelles. Son contenu et son repère spatial déterminent les caractéristiques recherchées. Plusieurs requêtes peuvent proposer la même classe à des emplacements différents.",
    steps: [
      step("Initialiser", "Le DETR initial part d’embeddings de requêtes appris. Dans le chemin GTR publié par défaut, le score de l’encodeur sélectionne des candidats et leurs caractéristiques initialisent le contenu."),
      step("Interroger", "L’auto-attention échange de l’information entre requêtes. L’attention croisée lit les cartes visuelles. Les têtes régressent classe et géométrie."),
      step("Affiner", "Les détecteurs ECDet et GTR étudiés emploient quatre couches de décodeur et 300 requêtes à l’inférence. Les couches raffinant une hypothèse peuvent s’appuyer sur sa boîte de référence."),
    ],
    example: "Avec huit annotations et 300 requêtes ordinaires dans un groupe, l’assignation peut retenir huit paires positives. Dans le DETR originel, une sortie libre reçoit la classe explicite ∅. GTR emploie des scores sigmoïdes par catégorie et des cibles de classe nulles pour les hypothèses libres de cette sortie.",
    caveat: "Une requête n’est pas liée définitivement à un objet ou à une classe. Les 300 emplacements du décodeur sont aussi distincts des 100 détections du résumé standard COCO.",
    sources: [detr, decCode, criterion, edge("§3.2 et tableau 1"), gtr("Tableau 16")], related: ["appariement-hongrois", "groupes-requetes", "detection"],
  }),
  lesson({
    id: "appariement-hongrois", title: "Appariement biparti", question: "Comment attribuer des objets annotés à des prédictions sans ordre imposé ?",
    definition: "Un détecteur ensembliste construit une matrice de coûts entre requêtes et cibles. Il choisit des paires disjointes qui minimisent le coût total. Dans un groupe contenant assez de requêtes, chaque cible reçoit une seule prédiction. L’ordre de numérotation des annotations ne donne aucune préférence.",
    steps: [
      step("Former les coûts", "Pour le détecteur GTR-X examiné, la somme pondérée combine un coût de classe, une distance L1 des boîtes et l’opposé de la GIoU, avec des poids 2, 5 et 2."),
      step("Résoudre globalement", "Une même requête ne peut servir deux objets du groupe. Le solveur prend en compte les coûts auxquels oblige chaque choix sur les autres lignes."),
      step("Rétropropager", "Le choix discret des indices est calculé hors gradient. Les pertes de classe et de géométrie sont ensuite différentiées en utilisant ces indices pendant l’entraînement."),
    ],
    example: "Avec les lignes [4,1,3], [2,0,5], [3,2,2], le minimum global vaut 1 + 2 + 2 = 5. Fixer la paire de coût zéro puis compléter donne au mieux 6. Ce sont les coûts de la matrice initiale qui chiffrent l’objectif.",
    caveat: "La méthode hongroise schématisée illustre l’assignation. Le code GTR épinglé contient un chemin GPU et un chemin SciPy. L’assignation rectangulaire s’applique aussi à 300 hypothèses face à beaucoup moins de cibles.",
    figures: [fig("appariement-hongrois.png", "Deux affectations d’une matrice trois par trois aboutissent aux totaux six et cinq. Des réductions sur les lignes et les colonnes rendent visibles trois zéros indépendants.", "Dans cet exemple carré, retirer une constante d’une ligne ou d’une colonne ajoute la même constante à toutes les affectations complètes. Après les réductions, la 3ᵉ ligne et la 2ᵉ colonne couvrent tous les zéros. Le plus petit nombre découvert est 1. Le soustraire des cases découvertes et l’ajouter à l’intersection des deux traits fait apparaître trois zéros indépendants. Les paires correspondantes coûtent 5 dans la matrice initiale.")],
    sources: [detr, matchCode, configX], related: ["requete-objet", "groupes-requetes", "iou"],
  }),
  lesson({
    id: "groupes-requetes", title: "Groupes de requêtes", question: "Comment superviser plusieurs hypothèses par objet tout en gardant une assignation un-à-un ?",
    definition: "GTR effectue une assignation indépendante dans chacun de trois groupes de 300 requêtes à l’entraînement. Un objet peut donc superviser une prédiction dans chaque groupe. À l’inférence, un seul groupe de 300 est conservé.",
    steps: [
      step("Dupliquer les groupes", "Les groupes disposent d’hypothèses et de têtes de sélection associées. Chacun voit les mêmes annotations."),
      step("Résoudre groupe par groupe", "La contrainte d’unicité vaut à l’intérieur du groupe. Trois affectations d’un même objet dans trois groupes respectent cette contrainte."),
      step("Inférer", "Le détecteur utilise son chemin à un groupe sans annotations. L’assignation d’entraînement disparaît. L’évaluateur peut ensuite confronter ses sorties à des références pour calculer des métriques."),
    ],
    example: "Avec deux objets, un appel au solveur donne deux paires par groupe, donc six sur les 900 requêtes ordinaires. Deux sorties successives peuvent choisir des requêtes différentes pour un même objet. GTR peut réunir ces paires pour les pertes de boîte du décodeur. Les requêtes de débruitage suivent encore une autre correspondance.",
    caveat: "Une prédiction ensembliste encourage l’unicité par objet. Elle n’impose aucune garantie mathématique d’absence de doublons dans les sorties sur une nouvelle image.",
    figures: [fig("appariement-groupes-requetes.png", "Deux annotations sont reliées à deux requêtes sur 300 à gauche et à deux requêtes dans chacun de trois groupes à droite. En bas se succèdent prédiction, assignation, perte, gradient et mise à jour.", "Les six points à droite représentent les paires d’un appel au solveur pour une sortie. Les pertes de localisation de GTR peuvent exploiter des paires venues d’autres sorties. Le nombre de prédictions ordinaires à l’inférence reste 300.")],
    sources: [gtr("Tableau 16 et annexe B, décodeur groupé"), matchCode, decCode, criterion, edge("§3.2, Decoder et Training objective")], related: ["appariement-hongrois", "requete-objet"],
  }),
  lesson({
    id: "attention-visuelle", title: "Attention globale d’ECViT", question: "Comment une position intègre-t-elle l’information d’un patch éloigné ?",
    definition: "Chaque tête projette le token en requête q, clé k et valeur v. Le score entre les positions i et j vaut qᵢ·kⱼ/√d pour une tête de dimension d. Un softmax sur j construit les coefficients qui pondèrent les valeurs.",
    steps: [
      step("Projeter", "Les matrices QKV sont apprises. Les vecteurs calculés à partir d’une image changent avec son contenu. Dans ECDet-X, le tronc se nomme ECViT-S+. À chaque position, une projection 384 → 1 152 fournit q, k et v, chacun de largeur 384. Découper chacun en six têtes donne 64 composantes par tête."),
      step("Positionner et comparer", "RoPE tourne les requêtes et clés des patches. Pour une requête donnée, tous les tokens de la séquence peuvent contribuer, registre compris.", "rope-2d"),
      step("Agréger", "Chaque tête additionne les valeurs pondérées. La projection de sortie mélange les têtes, puis une connexion résiduelle ajoute le résultat à la représentation d’entrée."),
    ],
    example: "À 640 × 640, les 1 600 patches donnent 2 560 000 paires de positions spatiales par tête. Avec le registre, le compte exact est 1 601² = 2 563 201. À 1 472 × 1 472, hors registre, 8 464² = 71 639 296 paires.",
    caveat: "Le nombre de paires décrit les comparaisons logiques. La mémoire réellement allouée dépend de la primitive d’attention. Le code appelle scaled_dot_product_attention et n’impose pas la matérialisation d’une matrice complète.",
    figures: [fig("notion-attention.png", "Un token central relié à toute la grille, des liens forts et faibles, et une ligne surlignée dans une matrice carrée.", "Les traits indiquent des poids illustratifs et la ligne représente une seule requête. Le calcul du bandeau compte seulement les patches, une tête et un bloc. Il exclut le token registre.")],
    sources: [ecCode("Attention.forward, Block.forward, VisionTransformer.forward"), edge("Tableau 1")], related: ["rope-2d", "registre-visuel", "gla-visuelle", "softmax"],
  }),
  lesson({
    id: "rope-2d", title: "RoPE sur une grille", question: "Pourquoi une rotation de q et k encode-t-elle un déplacement relatif ?",
    definition: "ECViT utilise des rotations sur des paires de composantes, avec une phase dépendant de la ligne ou de la colonne. Comme R(a)ᵀR(b) = R(b − a), le produit scalaire entre deux vecteurs tournés contient la différence de phase entre leurs positions. Les contenus q et k continuent eux aussi de déterminer le score.",
    steps: [
      step("Repérer les centres", "Pour une grille de hauteur H, le centre y reçoit la coordonnée 2(y + ½)/H − 1. Le code effectue le calcul analogue en x avec la largeur W."),
      step("Former les phases", "Dans une tête de 64 composantes, 16 fréquences par axe couvrent des périodes distinctes. Les périodes suivent une échelle en base 100 et sont enregistrées comme constantes."),
      step("Tourner les patches", "Chaque bloc tourne q et k, conserve v et exclut le premier token des rotations. Les angles peuvent être recalculés pour la forme de grille courante."),
    ],
    example: "Sur une grille de largeur 40, un déplacement horizontal d’une cellule représente 1/40 de l’image. À largeur 92, la même fraction correspond à 2,3 cellules. La phase relative pour un même écart en cellules change donc avec la résolution.",
    caveat: "La rotation ne garantit pas qu’une tête apprendra à suivre une relation précise ni que l’AP se maintiendra après redimensionnement. La normalisation axiale décrite ici est propre à cette implémentation de RoPE.",
    figures: [fig("notion-rope.png", "Deux rangées de cadrans tournent à des vitesses différentes. Des paires également espacées ont la même différence d’angle. À droite, les grilles de 40 et 92 positions sont comparées.", "Les valeurs 30° et 8° par token illustrent la propriété relative. Les fréquences du code se calculent avec les coordonnées normalisées. Pour la période la plus courte du code, un pas horizontal ajoute 720°/40 = 18° à 640 pixels, contre 720°/92 ≈ 7,83° à 1 472 pixels. Le dessin ne mesure aucun effet d’un entraînement à cette résolution.")],
    sources: [ecCode("RopePositionEmbedding._init_weights/forward, apply_rope et Attention.forward")], related: ["attention-visuelle", "registre-visuel", "resolution-spatiale"],
  }),
  lesson({
    id: "registre-visuel", title: "Token registre", question: "Pourquoi ajouter à la séquence un vecteur qui n’a aucune position dans l’image ?",
    definition: "ECViT préfixe la grille d’un vecteur appris partagé comme initialisation entre images. Ce registre participe aux échanges d’attention et peut porter une information globale. Après les blocs, les cartes spatiales utilisent uniquement les positions des patches.",
    steps: [
      step("Insérer", "L’état initial du registre est un paramètre. Le backbone le réplique pour les images du lot avant de le concaténer à leurs tokens."),
      step("Contextualiser", "L’attention rend l’état du registre dépendant de l’image. Le code applique RoPE aux patches et garde les q/k du registre sans rotation."),
      step("Retirer", "Exclure le préfixe avant de recomposer chaque grille H × W. Les travaux sur les registres ont observé des tokens de fond de forte norme et testé l’effet d’un espace de calcul supplémentaire."),
    ],
    example: "Dans l’ablation ECDet-M, LARS avec zéro registre donne 53,8 AP, un registre 54,3, deux ou quatre 54,2. Ce tableau porte sur le détecteur et la recette étudiés.",
    caveat: "Rien n’impose au registre de coder une catégorie particulière. Les fonctions décrites dans les expériences d’autres ViT sont des motivations, pas une identification expérimentale de chaque composante d’ECViT.",
    figures: [fig("notion-registre.png", "Un vecteur R précède les N cases d’image, traverse douze blocs et est supprimé avant la restitution des positions spatiales.", "R a le même état initial pour toutes les images. Son état contextualisé peut différer dès le premier bloc. Les trois scores du bandeau sont des ablations d’ECDet-M.")],
    sources: [ecCode("VisionTransformer.__init__/forward, Attention.forward"), edge("Tableau 7"), cite("REGISTER", "§2–3, étude des tokens de forte norme et des registres")], related: ["attention-visuelle", "rope-2d", "classification"],
  }),
  lesson({
    id: "ecdet", title: "ECDet et son backbone ECViT", question: "Par quelles transformations ECDet passe-t-il de l’image à un ensemble de boîtes ?",
    definition: "ECDet est le détecteur de la famille EdgeCrafter. Le stem et les douze blocs ECViT calculent des caractéristiques de pas 16. L’adaptateur exploite les deux dernières profondeurs, puis l’encodeur hybride et le décodeur construisent les prédictions d’objets.",
    steps: [
      step("Extraire", "Le stem chevauchant ouvre le réseau. Un registre rejoint la grille, les douze blocs emploient attention multi-tête avec RoPE et MLP à GELU.", "attention-visuelle"),
      step("Fusionner", "Les sorties des blocs 11 et 12 sont moyennées. Elles donnent les cartes de pas 8, 16 et 32. L’encodeur hybride applique l’attention AIFI au niveau grossier et la fusion convolutive CCFF entre niveaux.", "pyramide"),
      step("Décoder", "La sélection de candidats de l’encodeur alimente quatre couches de décodeur. À l’inférence, 300 requêtes disponibles produisent scores et géométries.", "requete-objet"),
    ],
    example: "Les détecteurs S, M, L et X correspondent aux variantes de tronc T, T+, S et S+. Leurs largeurs sont 192, 256, 384 et 384, avec 3, 4, 6 et 6 têtes. À largeur égale, le ratio d’expansion du MLP distingue notamment L (4) de X (6).",
    caveat: "Dans le code officiel, S et M projettent uniquement la carte la plus grossière dans ViTAdapter. L et X projettent les trois. Le schéma commun aux quatre tailles abrège aussi la répétition de RoPE.",
    figures: [fig("edgecrafter-architecture-ecdet.jpg", "La figure d’ECDet montre le teacher gelé, quatre convolutions, douze blocs d’attention, les deux derniers reliés à la fusion et une pyramide menant au décodeur.", "La flèche RoPE vers le bloc 1 représente une opération répétée dans les douze blocs. La quatrième convolution est une projection simple, après trois convolutions suivies de BatchNorm et ReLU. Les trois projections finales dessinées correspondent aux configurations L et X.", "Longfei Liu, Yongjie Hou, Yang Li, Qirui Wang, Youyang Sha, Yongjun Yu, Yinzhi Wang, Peizhe Ru, Xuanlong Yu et Xi Shen. EdgeCrafter, arXiv:2603.18739v5, figure 3. CC BY 4.0. Reproduction issue du support fourni, légende analytique ajoutée.")],
    sources: [edge("§3.2, figure 3 et tableau 1"), ecCode("ConvPyramidPatchEmbed, VisionTransformer.forward et ViTAdapter.forward"), cite("EC-CONFIG", "ecdet_s.yml, ecdet_m.yml, ecdet_l.yml, ecdet_x.yml, ViTAdapter.proj_dim"), cite("CCBY", "Attribution 4.0, conditions d’attribution")], related: ["distillation-edgecrafter", "gtr", "mesures-vision"],
  }),
  lesson({
    id: "gla-visuelle", title: "Mémoire récurrente de GTR", question: "Que conserve une tête GLA du parcours déjà effectué dans l’image ?",
    definition: "La GLA de GTR accumule des associations clé–valeur dans une matrice S de taille dₖ × dᵥ. Chaque token applique une rétention par dimension de clé à l’ancienne matrice, écrit un produit extérieur de sa clé et de sa valeur, puis lit l’état mis à jour avec sa requête.",
    steps: [
      step("Retenir", "Initialiser S₀ à zéro. À l’étape t, multiplier chaque ligne de Sₜ₋₁ par sa porte γₜ. Les portes proviennent d’une projection de rang 16, d’une sigmoïde et d’une puissance 1/16."),
      step("Écrire et lire", "Avec q, k et v sous forme de vecteurs lignes, Sₜ = diag(γₜ)Sₜ₋₁ + kₜᵀvₜ. La sortie brute est qₜSₜ/√dₖ. L’écriture et la lecture portent sur la même position t."),
      step("Moduler la sortie", "Appliquer RMSNorm, puis multiplier par la porte distincte SiLU(xₜWᵣ). Concaténer les têtes et projeter de nouveau à la largeur du bloc."),
    ],
    example: "Avec un état scalaire de 10 et une écriture de 3, les rétentions 0,8 et 0,2 donnent respectivement 11 et 5. Si σ vaut constamment 0,5, la fraction ancienne conservée après 40 pas est 0,5^(40/16) ≈ 0,177.",
    caveat: "Chaque tête de la configuration examinée a un état de 32 × 64 = 2 048 scalaires. La mémoire de l’état est fixe en longueur, mais les activations spatiales et les espaces de travail du modèle complet croissent avec l’image. Cet état appartient au parcours d’une image.",
    figures: [fig("gtr-gla-memoire.png", "L’image oppose un token relié à tous les autres à une chaîne d’états récurrents. Une matrice reçoit une porte ligne par ligne, une écriture clé-valeur et une lecture par requête.", "Les matrices 4 × 6 illustrent le calcul de la tête 32 × 64. La porte basse réduit l’influence de l’état ancien. Avec γ = 0,5^(1/16) ≈ 0,9576, la fraction après 40 pas est γ⁴⁰ ≈ 0,177. Réutiliser la valeur arrondie 0,96 dans la puissance donnerait 0,195.")],
    sources: [gtr("§2.1, Key-only gated recurrence et Complexity discussion"), cite("GLA", "§3–4, formulations récurrente et par blocs")], related: ["parcours-gtr", "spatial-swiglu", "noyau-gtr"],
  }),
  lesson({
    id: "parcours-gtr", title: "Parcours directionnels", question: "Comment un parcours causal peut-il contextualiser une grille en deux dimensions ?",
    definition: "Une récurrence ne reçoit que le préfixe de son ordre de lecture. GTR alterne un parcours horizontal, son inverse, un parcours vertical et son inverse sur quatre blocs successifs. Chaque bloc parcourt une seule séquence, et les représentations transmises en profondeur accumulent ces contextes.",
    steps: [
      step("Numéroter", "Une grille 2 × 3 notée A B C / D E F donne A B C D E F par lignes. Son inverse commence en F et se termine en A."),
      step("Changer d’axe", "Le parcours par colonnes donne A D B E C F. Des positions voisines verticalement, éloignées dans l’ordre par lignes, se succèdent dans ce parcours."),
      step("Suivre la permutation", "Le papier décrit la restauration de l’ordre spatial. Le code garde une permutation entre blocs et réaligne les sorties extraites si nécessaire. Les blocs 4, 8 et 12 terminent un cycle."),
    ],
    example: "Dans l’ablation GTR-L sans Objects365, une seule direction avec Spatial SwiGLU donne 54,4 AP. Les paires horizontale et verticale donnent 55,1 et 55,0, et les quatre directions 55,5.",
    caveat: "Le caractère causal concerne la GLA d’un bloc dans son ordre courant. La convolution spatiale qui la suit peut également intégrer des voisins situés après la position courante dans cet ordre.",
    sources: [gtr("§2.1, figure 2 et tableau 14"), swiglu], related: ["gla-visuelle", "spatial-swiglu", "gtr"],
  }),
  lesson({
    id: "spatial-swiglu", title: "Spatial SwiGLU", question: "Comment mélanger les voisins 2D et les canaux dans un même bloc GTR ?",
    definition: "Spatial SwiGLU projette chaque token sur deux branches. La première fournit une porte SiLU. La seconde retrouve la grille et subit une convolution 3 × 3 indépendante sur chaque canal. Le produit terme à terme des deux branches est projeté de nouveau vers la largeur d’entrée.",
    steps: [
      step("Élargir", "Dans le code, la largeur intermédiaire dérive de ⅔ × D × ratio, arrondi vers le haut à un multiple de 256. Pour GTR-X, D = 384 et le ratio 6 donnent 1 536 canaux par branche."),
      step("Lire les voisins", "Chaque filtre depthwise utilise neuf positions d’un seul canal, centre compris. Le padding 1 conserve la grille. Les projections linéaires avant et après cette opération mélangent les canaux."),
      step("Contrôler la valeur", "La sortie avant projection est SiLU(XWg) ⊙ DWConv(XWv). La porte varie par position et par canal. Elle peut inverser le signe ou augmenter l’amplitude d’une valeur."),
    ],
    example: "Avec 1 536 canaux, la convolution depthwise 3 × 3 comporte 13 824 poids et 1 536 biais dans le code. Une convolution dense 1 536 → 1 536 de même taille aurait 21 233 664 poids hors biais.",
    caveat: "La comparaison compte seulement la convolution locale. Les projections des deux branches et de la sortie ont aussi un coût. La voie de code inspectée reconstruit les côtés par √N et présuppose une grille carrée.",
    figures: [fig("gtr-spatial-swiglu.png", "Un token et ses huit voisins, deux branches de largeur 1 536 dont une remet les valeurs en grille, puis un produit élément par élément.", "La distance ±40 concerne deux voisins verticaux dans l’ordre par lignes d’une grille 40 × 40. Dans la grille 6 × 6 dessinée, elle est ±6. À un bord, seules les positions intérieures correspondent à de vrais voisins.")],
    sources: [gtr("§2.1, équation 1, tableaux 13 et 16"), swiglu], related: ["gla-visuelle", "activation-visuelle", "parcours-gtr"],
  }),
  lesson({
    id: "c2f-gtr", title: "Fusion C2f", question: "Quelles sorties intermédiaires le projecteur de GTR conserve-t-il ?",
    definition: "À une échelle donnée, le C2f reçoit les trois profondeurs déjà rééchantillonnées et concaténées. Une projection 1 × 1 forme deux branches. La seconde traverse une chaîne de bottlenecks. Les deux branches initiales et la sortie de chaque bottleneck participent à la fusion finale.",
    steps: [
      step("Scinder", "Au pas 16 de GTR-X, trois cartes de 384 canaux forment une entrée de 1 152. La première projection donne 256 canaux, découpés en deux branches de 128."),
      step("Accumuler", "Conserver la première branche A et la seconde B. Appliquer à B trois bottlenecks successifs de deux convolutions 3 × 3 chacun et conserver chacune des trois sorties."),
      step("Projeter", "Concaténer A, B et les trois sorties, soit cinq groupes de 128. Une projection 640 → 256 et une LayerNorm2d à la sortie du projecteur établissent la dimension finale."),
    ],
    example: "À une résolution fine de pas 8, la convolution transposée réduit préalablement chacune des trois cartes 384 → 192. L’entrée du C2f compte alors 576 canaux. Son entrée au pas 16 en compte 1 152.",
    caveat: "Le C2f travaille à une seule échelle à la fois. Les trois échelles disposent de projecteurs distincts. La convolution de pas 2 qui produit le niveau grossier intervient avant la fusion C2f.",
    figures: [fig("gtr-module-c2f.png", "Deux branches A et B et trois sorties successives de bottleneck se rejoignent en cinq groupes de 128 canaux puis en une projection vers 256.", "Cas du projecteur au pas 16 de GTR-X. La voie A contourne les bottlenecks mais provient déjà de la première projection. À l’échelle fine, le nombre de canaux avant la première projection diffère.")],
    sources: [c2f, configX, gtr("Annexe B, neck et projecteurs multi-échelles")], related: ["pyramide", "profondeur-visuelle", "gtr"],
  }),
  lesson({
    id: "gtr", title: "Détecteur GTR", question: "Comment GTR assemble-t-il contexte longue portée, voisinage local et localisation ?",
    definition: "Gated Token Recurrence conserve des représentations de pas 16 dans douze blocs. Une récurrence à portes transporte le contexte le long d’un parcours, tandis que Spatial SwiGLU intègre le voisinage local. Les projecteurs multi-échelles et le décodeur transforment ces représentations en prédictions.",
    steps: [
      step("Encoder", "Le stem génère la grille. Les douze blocs alternent les quatre directions de lecture et les connexions résiduelles. Le tronc étudié ne possède ni préfixe de classe, ni registre, ni embedding de position explicite.", "parcours-gtr"),
      step("Projeter", "Les blocs 4, 8 et 12 fournissent trois profondeurs au neck, qui construit les niveaux de pas 8, 16 et 32.", "c2f-gtr"),
      step("Localiser", "Les caractéristiques sélectionnées par l’encodeur initialisent les candidats. Le décodeur à quatre couches affine classes et boîtes avec un seul groupe de 300 requêtes en évaluation.", "requete-objet"),
    ],
    example: "GTR-L et GTR-X ont 384 composantes et six têtes. Les ratios de Spatial SwiGLU valent respectivement 4 et 6. Leurs FFN de décodeur ont 1 024 et 2 048 unités. Ces différences comptent lorsqu’on compare des variantes de même largeur.",
    caveat: "Le tronc GTR remplace l’attention softmax entre patches. Le décodeur contient ses propres opérations d’attention. La complexité linéaire en nombre de tokens s’énonce pour le tronc, à largeurs et nombre de blocs fixés.",
    figures: [fig("gtr-architecture.jpg", "La figure GTR montre une tête GLA avec deux portes, Spatial SwiGLU, quatre grilles de sens de lecture et les sorties des blocs 4, 8 et 12 vers les projecteurs.", "Deux flèches du schéma sont trompeuses. D’après §2.1, G commande la rétention dans la récurrence et r module la sortie après RMSNorm. Le dessin ajoute un query embedding à la sélection. Dans le chemin par défaut du code, le contenu vient des caractéristiques sélectionnées et la référence spatiale de leurs boîtes.", "Zhe Feng, Longfei Liu, Wei Liu, Kai Chen, Jiangang Kong, Wei Zhou, Yifeng Qian, Dexiong Chen, Xuanlong Yu et Xi Shen. GTR, arXiv:2609.26590v2, figure 2. CC BY 4.0. Reproduction issue du support fourni, légende analytique ajoutée.")],
    sources: [gtr("§2.1, figure 2, annexe B et tableau 16"), decCode, configX, swiglu, cite("CCBY", "Attribution 4.0, conditions d’attribution")], related: ["gla-visuelle", "ecdet", "distillation-gtr"],
  }),
  lesson({
    id: "distillation-edgecrafter", title: "Distillation d’ECViT", question: "Comment un petit tronc apprend-il de deux profondeurs d’un enseignant spécialisé ?",
    definition: "Liu et al. adaptent d’abord un DINOv3 préentraîné à la détection sur COCO. Cet enseignant est ensuite gelé. Sur les mêmes images, une projection unique de la dernière représentation de l’étudiant vise les deux dernières représentations de l’enseignant. La perte additionne leurs écarts quadratiques.",
    steps: [
      step("Spécialiser", "L’enseignant S provient d’un DINOv3-S adapté dans ECDet-L, et l’enseignant B d’un DINOv3-B adapté dans ECDet-X. S supervise le plus petit détecteur et B les tailles M, L et X."),
      step("Aligner", "Des images d’ImageNet-1K et de COCO train2017 fournissent les entrées. L’étudiant et sa projection sont entraînés pendant 50 époques avec LARS. Les annotations des images ne sont pas nécessaires pour calculer la perte d’alignement.", "lars-edgecrafter"),
      step("Réutiliser", "Le détecteur reçoit le backbone distillé puis apprend ses tâches avec leurs annotations. La projection d’alignement et l’enseignant restent propres à la phase de distillation."),
    ],
    example: "Pour l’étudiant T+, aligner la dernière sortie sur un, deux, trois ou quatre blocs enseignants donne 53,6, 54,3, 54,6 et 54,1 AP. Sur S et S+, le passage de deux à trois cibles fait baisser l’AP. Les auteurs retiennent deux cibles dans la famille.",
    caveat: "Le plus grand enseignant n’obtient pas systématiquement le meilleur élève. Pour T+, les enseignants spécialisés DINOv3-S, B et L donnent respectivement 54,0, 54,3 et 52,6 AP. La cause de l’écart reste une interprétation.",
    figures: [fig("notion-distillation.png", "Un enseignant DINOv3 adapté puis gelé supervise deux cibles de profondeur pour ECViT ou une seule cible finale pour GTR. Les étudiants passent ensuite à la détection.", "Chez ECViT, les deux écarts sont calculés avec la même projection de l’étudiant. Chez GTR, la moyenne de l’équation 2 porte sur les positions de patch. L’alignement sur images sans étiquettes fait suite à la spécialisation supervisée de l’enseignant.")],
    sources: [edge("§3.3, figure 2, tableaux 5–7 et annexe A.1"), gtr("§2.2 et annexe D.1.2")], related: ["distillation-gtr", "lars-edgecrafter", "ecdet", "distillation"],
  }),
  lesson({
    id: "lars-edgecrafter", title: "Optimiseur LARS", question: "Comment régler la taille d’une mise à jour par rapport aux poids de chaque couche ?",
    definition: "LARS adapte le taux local à partir des normes de la couche et de son gradient. Dans la forme simplifiée, le facteur vaut η‖w‖/‖g‖. Le pas global multiplie ce facteur et le gradient. La direction reste celle de la descente pour une mise à jour sans inertie ni régularisation.",
    steps: [
      step("Mesurer les normes", "Pour une couche dont ‖g‖ est non nul, comparer la norme euclidienne des poids à celle du gradient."),
      step("Appliquer le facteur de confiance", "Avec taux global α, la norme du pas simplifié vaut αη‖w‖. La version avec pénalisation des poids ajoute β‖w‖ au dénominateur et le terme βw à la direction. Le momentum conserve aussi une vitesse."),
      step("Lire l’expérience", "EdgeCrafter emploie LARS pendant 50 époques de distillation avec un lot total de 128. GTR emploie AdamW pendant 300 époques avec un lot global de 2 048."),
    ],
    example: "Prenons ‖w‖ = 20, ‖g‖ = 4, η = 0,001 et α = 0,1. Sans régularisation ni momentum, le taux local vaut 0,005 avant multiplication par α. La norme du pas est 0,002, soit 0,01 % de la norme des poids.",
    caveat: "LARS règle une amplitude relative par couche dans cette dérivation. Il ne rend pas les gradients de toutes les composantes égaux. Dans l’ablation ECDet-M avec un registre, les auteurs publient 54,0 AP avec AdamW et 54,3 avec LARS.",
    figures: [fig("notion-lars.png", "Trois longueurs de poids reçoivent des variations de 2 %, 10 % et 80 % sous un taux commun, puis une variation relative de 5 % dans l’illustration de LARS.", "Les 5 % du schéma sont un choix pédagogique. Le coefficient de confiance, le taux global, le weight decay et le momentum déterminent les mises à jour effectives. La colonne GTR concerne une autre recette de distillation.")],
    sources: [cite("LARS", "Équations 4–6 et algorithme 1"), edge("Tableau 7 et annexe A.1"), gtr("Tableau 17")], related: ["distillation-edgecrafter", "distillation-gtr"],
  }),
  lesson({
    id: "distillation-gtr", title: "Alignement final de GTR", question: "Comment distiller un enseignant à attention softmax dans un étudiant récurrent ?",
    definition: "GTR supervise directement les descripteurs finaux des patches. Les deux réseaux reçoivent la même image entière. Une projection linéaire de l’étudiant ajuste sa largeur à celle de l’enseignant. La perte est la moyenne, sur les patches, des distances euclidiennes au carré.",
    steps: [
      step("Apparier les positions", "Les deux grilles de l’image complète se correspondent. Le calcul exclut les tokens spéciaux. L’enseignant spécialisé issu d’EdgeCrafter reste gelé."),
      step("Régresser la sortie", "Pour N patches, sommer ‖φ(sᵢ) − tᵢ‖² puis diviser par N. Seuls l’étudiant et la projection reçoivent le gradient. Cette perte ne cible ni les cartes d’attention ni les couches intermédiaires."),
      step("Transférer", "L’initialisation obtenue sert soit au détecteur entraîné directement sur COCO, soit à une phase Objects365 suivie de COCO. Les auteurs distinguent ces deux branches."),
    ],
    example: "Ablation GTR-S sans préentraînement du détecteur sur Objects365, à enseignant et calendrier de détection communs pour les méthodes de transfert. L’initialisation aléatoire donne 31,1 AP, ViT-AdaLA adapté 48,2, ViT-Linearizer adapté 50,0 et la régression finale 50,7.",
    caveat: "Une perte à une seule sortie simplifie la supervision. Elle s’accompagne ici de 300 époques de distillation avec AdamW et ne suffit pas à conclure à un coût d’apprentissage inférieur à celui d’EdgeCrafter.",
    sources: [gtr("§2.2, équation 2, figure 3, tableau 3 et annexe D.1.2"), edge("§3.3 et annexe A.1")], related: ["distillation-edgecrafter", "gtr", "mesures-vision"],
  }),
  lesson({
    id: "noyau-gtr", title: "Calcul de GLA par blocs", question: "Comment conserver la dépendance récurrente tout en exploitant le parallélisme du GPU ?",
    definition: "À l’intérieur d’un bloc de séquence, la récurrence peut se résumer par une rétention cumulée et une somme d’écritures pondérées. Le noyau calcule ces résumés en parallèle, propage l’état entre frontières de blocs, puis calcule les sorties locales à partir de l’état reçu.",
    steps: [
      step("Résumer", "Chaque bloc de 64 tokens fournit une décroissance cumulée et une matrice d’écritures. Une écriture antérieure porte le produit des rétentions rencontrées jusqu’à la fin du bloc."),
      step("Propager", "Appliquer les résumés dans l’ordre donne les états aux frontières. La dépendance longue distance subsiste même lorsque les résumés locaux sont calculés simultanément."),
      step("Produire", "Chaque sortie combine la lecture de l’état de frontière avec les écritures du préfixe local. Le noyau publié spécialise l’inférence FP16 pour dₖ = 32, dᵥ = 64 et un état initial nul."),
    ],
    example: "À 1 600 tokens, 25 blocs de 64 couvrent la séquence. Sur RTX 4090, en FP16 avec CUDA Graph, les auteurs rapportent un noyau 4,0 fois plus rapide que FLA v0.5.0 à cette longueur. À 256 et environ 16 400 tokens, les facteurs publiés sont 2,6 et 6,4.",
    caveat: "La figure 4 mesure l’opérateur isolé et exclut la fusion finale RMSNorm/porte de sortie. L’entraînement utilise les noyaux de référence FLA. Le facteur 4,0 ne mesure ni le détecteur entier ni une latence de service.",
    sources: [gtr("§2.3, équations 3 et suivantes, figure 4, annexe E.3.1"), cite("GLA", "Algorithmes matériels de GLA et forme chunkwise")], related: ["gla-visuelle", "mesures-vision"],
  }),
  lesson({
    id: "edgecrafter-gtr", stepLayout: "facets", title: "Comparer EdgeCrafter et GTR", question: "Que partagent les deux familles et quelles hypothèses testent leurs auteurs ?",
    definition: "EdgeCrafter étudie la qualité des caractéristiques d’un petit ViT spécialisé pour les tâches denses. GTR reprend des enseignants adaptés à la détection et étudie un autre mécanisme de mélange spatial à haute résolution. Les deux familles combinent un tronc à douze blocs et un détecteur ensembliste.",
    steps: [
      step("Supervision", "L’étudiant ECViT aligne une représentation sur deux cibles de profondeur. GTR aligne les derniers patches uniquement. La même famille d’enseignants fournit les représentations cibles.", "distillation-edgecrafter"),
      step("Contexte", "ECViT compare les patches par attention softmax avec RoPE et un registre. GTR accumule un état par tête le long d’un parcours et mélange les positions voisines par Spatial SwiGLU.", "gla-visuelle"),
      step("Lecture", "ECDet moyenne deux sorties tardives puis emploie un encodeur hybride. GTR fusionne trois profondeurs via un C2f par échelle. Ces changements coexistent dans la comparaison de latence.", "pyramide"),
    ],
    example: "À 640 × 640, pour la taille M sans Objects365, les auteurs publient 54,3 AP pour ECDet-M et 54,0 pour GTR-M. Avec Objects365, les valeurs correspondantes sont 56,7 et 57,3. L’ordre dépend donc du régime de supervision.",
    caveat: "Un écart entre les deux détecteurs ne permet pas de l’attribuer à la GLA seule. Il faut distinguer les différences d’architecture, de calendrier, de supervision externe et d’exécution.",
    figures: [fig("edgecrafter-gtr-deux-problemes.png", "Deux colonnes comparent l’enseignant, les blocs, la pyramide, le décodeur puis le chemin d’exécution de chaque famille.", "Les coûts en N² et N concernent le mélange entre tokens, à largeur fixée. Les 64 tokens indiquent la taille de bloc du noyau spécialisé GTR. La ligne des décodeurs représente l’inférence à 300 requêtes.")],
    sources: [edge("§3–4, tableaux 1–2"), gtr("§2–3, tableaux 7 et 16")], related: ["ecdet", "gtr", "mesures-vision"],
  }),
  lesson({
    id: "mesures-vision", stepLayout: "facets", title: "Lire les résultats COCO", question: "Quelles conditions faut-il aligner pour comparer la qualité et la vitesse des détecteurs ?",
    definition: "La qualité et la latence dépendent de la variante exacte, du jeu de données, de la taille d’entrée, de l’historique de préentraînement et du protocole chronométré. Les chiffres portent sur COCO val2017 à 640 × 640. GTR reprend les AP de ses modèles de comparaison dans leurs publications et remesure leurs latences sous un protocole commun.",
    steps: [
      step("Sans annotations Objects365", "Dans l’ordre S, M, L, X, ECDet publie 51,7 / 54,3 / 57,0 / 57,9 box AP. GTR publie 50,7 / 54,0 / 55,5 / 56,2. Les deux familles héritent déjà de la distillation de représentations."),
      step("Avec préentraînement Objects365", "Pour les mêmes tailles, ECDet publie 53,6 / 56,7 / 59,0 / 59,9 box AP. GTR publie 53,6 / 57,3 / 58,9 / 59,4. Les valeurs d’ECDet avec Objects365 viennent du tableau 2 d’EdgeCrafter et complètent le tableau 7 de GTR."),
      step("Aligner les latences", "Protocole GTR sur RTX 4090, FP16 compilé, CUDA Graphs, lot 1. Après 300 itérations d’échauffement, ces détecteurs sans NMS sont mesurés sur 1 000 images fixes. Les temps médians ECDet S/M/L/X sont 1,652 / 2,095 / 2,730 / 3,021 ms. Ceux de GTR sont 1,225 / 1,462 / 1,908 / 2,115 ms. Pour ces décodeurs, le chronométrage couvre le passage avant."),
    ],
    example: "À taille L, le rapport des médianes RTX 4090 est 1,908/2,730 ≈ 0,699, soit 30,1 % de temps en moins pour GTR-L dans ce test. EdgeCrafter publie séparément 5,41 ms pour ECDet-S sur T4 avec TensorRT 10.6 FP16. GTR rapporte 3,527 ms pour GTR-L en détection sur DRIVE AGX Thor avec TensorRT FP16, lot 1.",
    caveat: "Décodage des sorties, transferts applicatifs et files d’attente ne sont pas couverts par le passage avant publié. Les GFLOPs d’ECDet-S sont 26 dans le tableau GTR de septembre, mais 50 dans le tableau EdgeCrafter v5 d’octobre. Il faut conserver cette différence de révision dans une comparaison de calcul.",
    sources: [edge("Tableau 2, annexe A.2.1, latence TensorRT 10.6"), gtr("Tableaux 6, 7 et 25, annexes D et E.2")], related: ["ap-detection", "edgecrafter-gtr", "noyau-gtr"],
  }),
  lesson({
    id: "pertes-detection", title: "Pertes du décodeur", question: "Après l’assignation, quels signaux corrigent la classe et les bords de chaque boîte ?",
    definition: "Le coût d’appariement sert à choisir des paires. L’objectif différentiable combine ensuite plusieurs écarts pour entraîner le détecteur. Les formulations ECDet et GTR ajoutent aux termes de classe, L1 et GIoU un apprentissage de distributions pour les bords de boîte.",
    steps: [
      step("Classer et positionner", "La perte de classe évalue les scores des hypothèses. La somme L1 pénalise les écarts de centre, largeur et hauteur normalisés. GIoU compare les surfaces et la partie vide de leur rectangle englobant.", "iou"),
      step("Affiner les bords", "FGL supervise les distributions de localisation. Pour les sorties auxiliaires, la distillation DDF transmet également aux couches précédentes les distributions du dernier étage du décodeur."),
      step("Différencier", "Le critère GTR-X classe les requêtes avec les paires propres à chaque sortie. Pour les termes boxes et local du décodeur, le chemin par défaut réunit les appariements de plusieurs sorties et garde, par requête, sa cible la plus fréquente. Si q₁ puis q₂ gagnent la même pomme à deux étages, les deux peuvent ainsi recevoir sa géométrie.", "retropropagation"),
    ],
    example: "Dans le YAML GTR-X de détection examiné, les poids du coût (classe, L1, GIoU) sont (2, 5, 2). L’objectif d’entraînement pondère MAL, L1, GIoU, FGL et DDF respectivement par 1, 5, 2, puis 0,15 pour FGL et 1,5 pour DDF.",
    caveat: "Le dernier étage du décodeur qui fournit une cible auxiliaire et le grand DINOv3 gelé qui distille le backbone interviennent dans des phases différentes. Chaque terme a sa propre réduction et sa propre normalisation.",
    sources: [edge("§3.2, Training objective"), configX, criterion, cite("GTR-DECODE", "forward et _set_aux_loss2, transmission des derniers out_corners et out_logits aux couches auxiliaires")], related: ["appariement-hongrois", "distillation-gtr", "requete-objet"],
  }),
  lesson({
    id: "profondeur-monoculaire", title: "Profondeur monoculaire", question: "Qu’implique une bonne erreur de profondeur après alignement à la vérité terrain ?",
    definition: "L’estimation monoculaire produit une valeur de profondeur pour chaque pixel valide d’une image. Une évaluation peut comparer une profondeur métrique brute ou évaluer la structure après alignement. Ces protocoles posent des questions géométriques distinctes.",
    steps: [
      step("Prédire une carte", "Une tête de régression transforme les représentations visuelles en valeurs spatiales. La profondeur de scène désigne la distance des surfaces, indépendamment du nombre de blocs du réseau."),
      step("Définir l’alignement", "Dans le tableau 12 de GTR sur NYU Depth V2, les auteurs appliquent un ajustement log-affine à deux paramètres sur les pixels valides de chaque image à l’aide de la vérité terrain."),
      step("Lire les métriques", "AbsRel moyenne les erreurs absolues divisées par la profondeur vraie. δ₁ compte la fraction de pixels dont le plus grand rapport entre profondeur estimée et vraie, dans les deux sens, reste inférieur à 1,25."),
    ],
    example: "Si toutes les prédictions valent deux fois la profondeur vraie, un ajustement de l’offset en log peut annuler entièrement ce facteur deux. Le score aligné peut être parfait malgré une erreur d’échelle absolue avant ajustement.",
    caveat: "GTR combine six vues puis aligne séparément chaque image. Les auteurs calculent les métriques par image et moyennent les 654 résultats, donnant le même poids à chaque image même si le nombre de pixels valides varie. La latence indiquée est celle d’un seul passage avant. Ces deux colonnes n’ont donc pas le même périmètre de calcul.",
    sources: [gtr("Tableau 12 et annexe D.1.7, Ground-truth-aligned evaluation protocol, équations 10 et suivantes")], related: ["segmentation", "gtr", "profondeur-visuelle"],
  }),
]

export const papers: Paper[] = [
  {
    id: "papier-edgecrafter", title: "EdgeCrafter · distiller un ViT compact pour les tâches denses", year: "2026",
    question: "Un enseignant spécialisé en détection améliore-t-il les représentations d’un petit ViT pour localiser, segmenter et estimer des poses ?",
    method: "Liu et al. adaptent DINOv3 à la détection sur COCO, gèlent l’enseignant, puis alignent une sortie tardive de l’étudiant sur les deux dernières sorties de l’enseignant. Un stem convolutionnel et une pyramide issue des deux derniers blocs alimentent un décodeur ensembliste.",
    result: "Sans annotations Objects365, ECDet-S atteint 51,7 box AP. À la taille X, ECInsSeg et ECPose atteignent 48,4 mask AP et 74,8 keypoint AP. Avec le préentraînement de détection Objects365, les variantes X donnent 59,9 box AP, 49,8 mask AP et 75,9 keypoint AP sur COCO val2017.",
    limit: "Les trois métriques évaluent des sorties différentes. Le régime sans Objects365 inclut DINOv3 et l’alignement sur images ImageNet-1K/COCO. Les latences du tableau de détection sont celles d’une T4 sous TensorRT 10.6 FP16, lot 1.",
    source: edge("arXiv v5 du 22 octobre 2026, TMLR, figures 2–3, §3.3 et tableaux 2–10"), related: ["ecdet", "distillation-edgecrafter", "mesures-vision"],
  },
  {
    id: "papier-gtr", title: "GTR · récurrence spatiale pour la prédiction dense", year: "2026",
    question: "Peut-on mélanger le contexte d’une image à coût linéaire en tokens tout en conservant des caractéristiques utiles à la localisation ?",
    method: "Feng et al. combinent GLA à rétention par clé, quatre ordres de parcours alternés et Spatial SwiGLU. L’étudiant est aligné sur la dernière grille d’un enseignant DINOv3 spécialisé. Des projecteurs multi-échelles alimentent différentes têtes. Un noyau CUDA calcule l’inférence GLA par blocs.",
    result: "Avec Objects365, GTR-L publie 58,9 box AP sur COCO val2017 à 640 × 640 et 1,908 ms de latence médiane sur RTX 4090 en FP16 compilé, lot 1. Les évaluations de transfert portent aussi sur les masques d’instances, la pose, les boîtes orientées, la segmentation sémantique et la profondeur monoculaire.",
    limit: "Le gain de 4,0× concerne le noyau isolé à 1 600 tokens face à FLA v0.5.0. Les résultats du détecteur intègrent aussi le neck, la sélection et le décodeur. Le régime direct sur COCO donne 55,5 AP pour la même taille L.",
    source: gtr("arXiv v2 du 23 septembre 2026, §2–3, figures 2–4 et tableaux 6–12"), related: ["gtr", "gla-visuelle", "spatial-swiglu", "noyau-gtr"],
  },
  {
    id: "papier-detr", title: "DETR · détection comme prédiction d’un ensemble", year: "2020",
    question: "Peut-on apprendre à prédire les objets en parallèle sans leur imposer un ordre de sortie ?",
    method: "Carion et al. couplent un backbone convolutif, un encodeur-décodeur Transformer, des requêtes apprises et une assignation bipartite de coût minimal entre prédictions et annotations. Les requêtes non appariées apprennent la classe « aucun objet » du modèle original.",
    result: "Dans le tableau 1, DETR avec ResNet-50 obtient 42,0 box AP sur COCO val2017. Le tableau donne 20,5 AP pour les petits objets et 61,1 pour les grands, ce qui nuance la lecture de la métrique agrégée.",
    limit: "L’étude emploie son propre calendrier long et ses variantes de backbone. ECDet et GTR reprennent le principe de prédiction ensembliste tout en changeant les requêtes initiales, les pertes et les modules d’extraction.",
    source: cite("DETR", "arXiv v3 du 28 mai 2020, §3.1–3.2, §4 et tableau 1"), related: ["requete-objet", "appariement-hongrois", "groupes-requetes"],
  },
]
