import type { Cell, Tone, Visual } from "../ateliers/types"
import type { Citation } from "../types"
import type { VisualGuide } from "./types"

const source = (key: string, at: string, page?: number): Citation => ({ id: "ACA-VIS-" + key, at, page })
const mark = (text: string, tone: Tone = "green"): Cell => ({ text, tone })
const table = (title: string, columns: string[], rows: [string, ...Cell[]][]): Visual => ({
  kind: "matrix", title, columns, rows: rows.map(([label, ...cells]) => ({ label, cells })),
})
const grid = (title: string, values: number[][], max: number, label: string): Visual => ({
  kind: "matrix", title, columns: values[0].map((_, x) => "x" + x),
  rows: values.map((row, y) => ({ label: "y" + y, cells: row.map(String) })), scale: { min: 0, max, label },
})
const bars = (title: string, unit: string, max: number, values: [string, number, Tone?][]): Visual => ({
  kind: "bars", title, unit, max, bars: values.map(([label, value, tone]) => ({ label, value, tone })),
})
const picture = (title: string, scene: string, alt: string): Visual => ({
  kind: "image", title, file: "figures/ateliers/vis-" + scene + ".svg", alt,
})
const graph = (title: string, nodes: [string, string, number, number][], edges: [string, string, string][]): Visual => ({
  kind: "graph", title, nodes: nodes.map(([id, label, column, row]) => ({ id, label, column, row })),
  edges: edges.map(([from, to, label]) => ({ from, to, label })),
})
const step = (label: string, visual: Visual, explanation: string): VisualGuide["steps"][number] => ({ label, visual, explanation })
const guide = (title: string, source: Citation, ...steps: VisualGuide["steps"]): VisualGuide => ({ title, source, steps })

export const guides: Record<string, VisualGuide> = {
  pixel: guide("À quelle intensité le rouge change-t-il de signe ?", source("GTR-BASE", "gtr_base.yml, val_dataloader.dataset.transforms, ConvertPILImage et Normalize"),
    step("Lire l’adresse", picture("La mesure dans la loupe", "pixel-0", "La case en bas à droite, colonne 1 et ligne 1, contient 80 en rouge, 60 en vert et 30 en bleu."), "Au point (1, 1), la mesure rouge sur huit bits vaut 80. La loupe agrandit la case pour la lecture. Le réseau reçoit toujours une seule mesure rouge à cette adresse."),
    step("Suivre les unités", table("Calcul pour la composante rouge", ["valeur", "opération suivante"], [
      ["code", "80", "diviser par 255"], ["fraction", "0,313725…", "retirer 0,485"], ["écart arrondi", "−0,171275", "diviser par 0,229"], ["entrée GTR", mark("≈ −0,748"), "écarts-types de référence"],
    ]), "La validation de GTR applique deux transformations successives. Après la première, zéro désigne le code noir. Après la seconde, zéro correspond à la moyenne rouge de référence. Le signe indique de quel côté de cette moyenne se trouve le pixel."),
    step("Trouver le basculement", table("Mêmes coordonnées, trois codes voisins ou plus clairs", ["code R", "R / 255", "entrée arrondie"], [
      ["sous la moyenne", "123", "0,48235", mark("−0,012", "amber")], ["au-dessus", "124", "0,48627", mark("+0,006")], ["sous le reflet", "160", "0,62745", "+0,622"],
    ]), "Le passage se situe à 0,485 × 255 = 123,675 entre deux entiers. Un seul cran peut donc changer le signe. Doubler le code de 80 à 160 ajoute environ 1,370 à l’entrée standardisée. La soustraction de la moyenne explique pourquoi cette entrée ne double pas."),
  ),
  "canal-image": guide("Deux canaux appris devant la même couleur", source("CONV", "Conv2d, somme sur les canaux d’entrée, cas d’un noyau 1 × 1 et groups=1"),
    step("Prendre un échantillon", picture("Une seule adresse dans les trois plans", "canal-0", "Le pixel encadré possède le triplet (90, 30, 10). Le dessin montre la première lecture R moins V."), "On prélève la couleur au même point sur les plans rouge, vert et bleu. Construisons deux canaux de sortie dans une projection 1 × 1, sans biais. Chaque canal choisit trois coefficients."),
    step("Projeter au même point", table("Deux lignes de poids, deux sommes", ["R = 90", "V = 30", "B = 10", "sortie"], [
      ["R − V", "+90", "−30", "0", mark("60")], ["V − B", "0", "+30", "−10", mark("20")],
    ]), "La représentation obtenue au pixel est (60, 20). Le vert participe aux deux sommes avec des signes opposés. Augmenter son code seul de 5 doit déplacer ces deux sorties dans des directions opposées."),
    step("Prédire ce qui disparaît", table("Réponse exacte à deux changements d’entrée", ["R, V, B", "R − V", "V − B"], [
      ["départ", "90, 30, 10", "60", "20"], ["vert +5", "90, 35, 10", mark("55", "amber"), mark("25")], ["tous +5", "95, 35, 15", "60", "20"],
    ]), "Ajouter 5 partout annule l’effet dans les deux différences. Il existe donc plusieurs couleurs produisant le même descripteur. Retrouver la couleur initiale demanderait aussi une mesure sensible à la composante commune, par exemple la somme R + V + B."),
  ),
  "filtre-convolutif": guide("Retrouver l’orientation d’un bord avec deux filtres", source("CONV", "Conv2d, définition de la corrélation croisée et axe des canaux de sortie"),
    step("Aligner les poids", picture("Le bord vertical vu par la première fenêtre", "filtre-0", "Deux lignes [1, 5] rencontrent les deux lignes de poids [−1, +1]. Le total vaut 8."), "Le filtre horizontal soustrait la colonne gauche à la droite sur chaque ligne. Les deux différences valent 4. Le filtre vertical fait la même comparaison du haut vers le bas."),
    step("Séparer les directions", table("Deux mesures signées sur la même fenêtre", ["somme positive", "somme soustraite", "sortie"], [
      ["horizontal H", "5 + 5", "1 + 1", mark("+8")], ["vertical V", "1 + 5", "1 + 5", "0"],
    ]), "Un bord vertical change l’intensité quand on avance horizontalement. H y répond fortement. Si on échange les colonnes claires et sombres, H vaut −8, V reste nul. La valeur absolue de H indique la force et son signe le sens du changement."),
    step("Tourner l’image", grid("La même marche après un quart de tour", [[1, 1], [5, 5]], 5, "intensité"), "La ligne supérieure est sombre et la ligne inférieure claire. À poids fixes, H donne (1 + 5) − (1 + 5) = 0. V donne (5 + 5) − (1 + 1) = +8."),
    step("Choisir la lecture finale", table("Que reste-t-il de l’orientation ?", ["H", "V", "√(H² + V²)"], [
      ["clair à droite", "+8", "0", "8"], ["clair à gauche", "−8", "0", "8"], ["clair en bas", "0", "+8", "8"],
    ]), "La longueur combine les deux réponses et donne 8 pour les trois bords construits. Conserver les deux canaux permet encore de distinguer ces orientations. Une lecture qui garderait uniquement la longueur perdrait cette distinction."),
  ),
  "padding-image": guide("Compter les mesures réelles dans un coin de la photo", source("CONV", "Conv2d, padding, padding_mode et formule des dimensions de sortie"),
    step("Cadrer le coin", table("Fenêtre 3 × 3 centrée en (0, 0), photo uniforme à 9", ["x = −1", "x = 0", "x = 1"], [
      ["y = −1", "hors champ", "hors champ", "hors champ"], ["y = 0", "hors champ", mark("9 · centre"), "9"], ["y = 1", "hors champ", "9", "9"],
    ]), "Avec un pas de un et une couronne de remplissage d’un pixel, on écrit une sortie à chaque adresse d’origine. Au coin, cinq des neuf lectures du noyau tombent hors de l’image. Prenons neuf poids égaux à 1/9."),
    step("Calculer la couronne", grid("Sorties sur une photo 3 × 3 de valeur 9, extérieur nul", [[4, 6, 4], [6, 9, 6], [4, 6, 4]], 9, "intensité moyenne"), "Au coin, quatre mesures réelles apportent 4 × 9/9 = 4. Au milieu d’un côté, six mesures apportent 6. Seul le centre possède les neuf mesures de l’image. Un bord sombre est apparu dans la carte."),
    step("Retirer une mesure", table("Le vrai pixel (0, 0) passe de 9 à 0", ["lectures de (0, 0)", "coin avant", "coin après"], [
      ["extérieur nul", "1 sur 9", "4", mark("3")], ["bord répété", "4 sur 9", "9", mark("5", "amber")],
    ]), "Si les coordonnées hors image sont rabattues sur le pixel le plus proche, les lectures (−1, −1), (−1, 0), (0, −1) et (0, 0) désignent toutes le coin. Un changement de −9 y pèse alors quatre fois dans la moyenne. La même forme de sortie peut masquer ces sensibilités différentes."),
  ),
  "resolution-spatiale": guide("Deux textures peuvent-elles survivre à la même réduction ?", source("GTR", "§3.3, tableau 6, résolution d’entrée de GTR-S et AP des petits objets", 9),
    step("Identifier deux motifs", table("Deux lignes de quatre échantillons", ["x0", "x1", "x2", "x3"], [
      ["A", "0", mark("8"), "0", mark("8")], ["B", mark("8"), "0", mark("8"), "0"],
    ]), "Les deux textures ont le même contraste de 8. Elles diffèrent à chacune des quatre adresses. Une mesure à haute résolution permet de dire laquelle commence par une zone claire."),
    step("Grouper les voisins", table("Deux lectures par moyenne de paires", ["cellule gauche", "cellule droite", "carte"], [
      ["A", "(0 + 8)/2", "(0 + 8)/2", mark("[4, 4]")], ["B", "(8 + 0)/2", "(8 + 0)/2", mark("[4, 4]")],
    ]), "Les deux cartes réduites coïncident. Tout agrandissement déterministe de ces deux valeurs donnera la même sortie pour A et B. Même une interpolation très fine manquerait l’information permettant de choisir leur phase."),
    step("Changer ce que l’on conserve", table("Deux canaux par paire, moyenne m et différence d = droite − gauche", ["m", "d", "gauche = m − d/2", "droite = m + d/2"], [
      ["paire de A", "4", "+8", "0", "8"], ["paire de B", "4", "−8", "8", "0"],
    ]), "La grille a toujours deux cellules. Doubler le nombre de canaux conserve ici assez de nombres pour inverser exactement la réduction. Ce qui disparaît dépend à la fois du pas spatial et de la transformation effectuée avant la réduction."),
    step("Lire une mesure publiée", table("GTR-S, extrait du tableau 6 sur COCO", ["résolution", "AP petits", "latence médiane"], [
      ["entrée 1", "896 × 896", "41,4", "1,714 ms"], ["entrée 2", "960 × 960", mark("40,7", "amber"), "1,784 ms"], ["entrée 3", "1 024 × 1 024", "42,1", "1,844 ms"],
    ]), "Le tableau fait varier la taille de l’entrée réelle. Entre 896 et 960, l’AP des petits objets baisse de 0,7 point, puis monte de 1,4 point à 1 024. La géométrie du calcul explique la capacité à échantillonner plus finement. Elle ne prédit pas chaque variation de qualité du détecteur."),
  ),
  "profondeur-visuelle": guide("Par quels chemins une tache atteint-elle le bloc suivant ?", source("GTR", "Figure 2, prélèvements des blocs 4, 8 et 12 dans le tronc", 3),
    step("Fixer l’impulsion", grid("Seule la case centrale reçoit la valeur 9", [[0, 0, 9, 0, 0]], 9, "amplitude"), "Pour isoler l’effet de deux étages, on remplace chaque bloc par un filtre de somme sur trois cases, avec des zéros hors champ. Le pas est un. Le nombre de cases reste cinq."),
    step("Compter les chemins", table("Contributions d’une impulsion centrale après deux blocs", ["x0", "x1", "x2", "x3", "x4"], [
      ["bloc 1", "0", "9", "9", "9", "0"], ["chemins au bloc 2", "1", "2", mark("3"), "2", "1"], ["bloc 2", "9", "18", mark("27"), "18", "9"],
    ]), "À x2, le signal parti du centre peut revenir par x1, rester en x2 ou revenir par x3. Chaque chemin apporte 9. Au bord droit, seul le trajet x2 → x3 → x4 est possible."),
    step("Annuler deux chemins", table("Seul le second filtre devient [−1, 0, +1]", ["entrée gauche", "entrée droite", "droite − gauche"], [
      ["sortie x0", "0 hors champ", "9", "+9"], ["sortie x2", "9", "9", mark("0", "amber")], ["sortie x4", "9", "0 hors champ", "−9"],
    ]), "La valeur centrale tombe à zéro malgré deux chemins actifs de signes opposés. Le nombre d’étages décrit les transformations traversées. Pour connaître l’influence effective d’un pixel sur une sortie, il faut aussi leurs coefficients. Les vrais blocs de GTR mêlent contexte récurrent et voisinage local."),
  ),
  "token-visuel": guide("À quel pixel de carte correspond la ligne 5 de la séquence ?", source("ECVIT-CODE", "VisionTransformer.forward, flatten(2), transpose, ajout du registre et x[:, 1:] ; ViTAdapter.forward, view"),
    step("Numéroter les patches", table("Grille de deux lignes sur trois colonnes", ["x0", "x1", "x2"], [
      ["y0", "A (1, 0)", "B (2, 0)", "C (3, 0)"], ["y1", "D (0, 1)", mark("E (0, 2)"), "F (0, 3)"],
    ]), "Le stem a produit six vecteurs de largeur deux dans cet exemple. L’ordre par lignes donne à E l’indice spatial y × largeur + x = 1 × 3 + 1 = 4. Ses deux composantes restent ensemble."),
    step("Préfixer la séquence", table("La première ligne de séquence appartient au registre", ["0", "1", "2", "3", "4", "5", "6"], [
      ["séquence", "registre", "A", "B", "C", "D", mark("E"), "F"], ["indice spatial", "aucun", "0", "1", "2", "3", mark("4"), "5"],
    ]), "L’ajout du registre déplace E à la ligne 5. Après les blocs, l’implémentation retire la première ligne avant de reconstituer la carte. Pour la ligne 5, l’indice spatial est donc 5 − 1 = 4."),
    step("Remettre les canaux sur la grille", table("Reconstruction des deux composantes de la ligne E", ["indice spatial", "ligne, colonne", "adresse finale"], [
      ["canal 0", "4", "quotient 1, reste 1", "carte[0, 1, 1]"], ["canal 1", "4", "quotient 1, reste 1", "carte[1, 1, 1]"], ["largeur erronée 2", "4", mark("quotient 2, reste 0", "amber"), "(x0, y2)"],
    ]), "La division entière et son reste restituent la ligne et la colonne. Déclarer une grille 3 × 2 ferait également tenir six vecteurs en mémoire, mais enverrait E vers la gauche sur une troisième ligne. Vérifier le nombre de valeurs ne suffit donc pas à valider le placement des objets."),
  ),
  "activation-visuelle": guide("Construire un détecteur de contraste qui répond aux deux sens", source("ECVIT-CODE", "ConvPyramidPatchEmbed.__init__, act='relu' sur les trois premières convolutions"),
    step("Inverser le contour", table("Deux filtres de poids opposés lisent les mêmes deux pixels", ["gauche", "droite", "d = droite − gauche", "−d"], [
      ["clair à droite", "2", "6", "+4", "−4"], ["clair à gauche", "6", "2", "−4", "+4"], ["surface unie", "4", "4", "0", "0"],
    ]), "Les deux réponses signées s’additionnent toujours à zéro. Cette somme efface à la fois le sens et l’existence du contraste. Insérons une ReLU par canal, qui transmet les valeurs positives et remplace les négatives par zéro."),
    step("Rectifier avant de sommer", table("Le canal qui transmet dépend du sens", ["ReLU(d)", "ReLU(−d)", "somme"], [
      ["clair à droite", mark("4"), "0", "4"], ["clair à gauche", "0", mark("4"), "4"], ["surface unie", "0", "0", "0"],
    ]), "La somme réalise |d|. Le sens du bord reste lisible dans le couple de canaux avant la somme. Déplacer la ReLU après l’addition donnerait ReLU(d − d) = 0 dans les trois lignes."),
    step("Tester l’additivité", table("Superposer deux contrastes opposés", ["d", "−d", "|d|"], [
      ["motif A", "+4", "−4", "4"], ["motif B", "−4", "+4", "4"], ["A + B", "0", "0", mark("0", "amber")],
    ]), "Les motifs additionnés pixel par pixel donnent [8, 8]. Le détecteur voit un aplat et renvoie zéro. Additionner les réponses aux motifs séparés donnerait 8. Ce contre-exemple montre précisément où échoue une description du circuit par un seul filtre linéaire."),
  ),
  backbone: guide("Quelles sorties changent quand un détail du tronc disparaît ?", source("EDGE", "§3.2, représentation dense commune, et §3.4.2, branche de masque d’ECInsSeg", 9),
    step("Extraire une carte commune", grid("Valeur du descripteur le long d’une petite pièce", [[0, 5, 4, 5, 0]], 5, "activation"), "Un tronc miniature a calculé un descripteur par position. On choisit une composante et un seuil strict de 2. Les trois cellules centrales franchissent ce seuil. Deux têtes vont chacune lire ce même résultat."),
    step("Lire les positions", table("Deux utilisations du même signal", ["x0", "x1", "x2", "x3", "x4"], [
      ["masque de la pièce", "0", mark("1"), mark("1"), mark("1"), "0"], ["extrémités de boîte", "·", "début", "·", "fin incluse", "·"],
    ]), "Une tête de masque conserve les décisions locales. La tête de boîte ne retient que la cellule extrême de chaque côté et renvoie [1, 4), avec l’extrémité droite exclue. L’encodage du contour se réduit ici à deux nombres."),
    step("Ouvrir un trou", table("La seule activation modifiée est celle de x2", ["carte", "masque", "boîte"], [
      ["avant", "[0, 5, 4, 5, 0]", "[0, 1, 1, 1, 0]", "[1, 4)"], ["après", "[0, 5, 1, 5, 0]", mark("[0, 1, 0, 1, 0]"), "[1, 4)"],
    ]), "La baisse de 4 à 1 enlève x2 du masque. Les extrémités x1 et x3 survivent, donc la boîte reste identique. Un détecteur à boîtes peut ainsi produire exactement les mêmes coordonnées sur deux cartes qui révèlent des détails différents à une branche de segmentation."),
  ),
  classification: guide("Quelle preuve spatiale conserve un score de classe ?", source("VIT", "§3.1, p. 3, équations 1 à 4, position des patches et lecture du token de classification"),
    step("Poser deux scènes", table("Indice de rouge par patch sur une rangée", ["x0", "x1", "x2", "x3"], [
      ["scène A", "0", mark("8"), "0", "0"], ["scène B", "0", "0", "0", mark("8")],
    ]), "On veut classer chaque rangée dans « fruit présent » ou « absent ». Examinons une tête jouet qui fait la moyenne des quatre indices, puis déclare le fruit présent quand le score dépasse 1."),
    step("Calculer les contributions", table("Poids uniformes de 1/4", ["x0", "x1", "x2", "x3", "score"], [
      ["scène A", "0", "2", "0", "0", mark("2")], ["scène B", "0", "0", "0", "2", mark("2")],
    ]), "Les deux scènes reçoivent la même classe et le même score. Pour cette tête, même [2, 2, 2, 2] obtiendrait 2. Le score seul ne permet de retrouver ni la position ni la concentration de l’indice."),
    step("Rendre la lecture sélective", table("Autre tête jouet, priorité aux patches de droite", ["x0", "x1", "x2", "x3", "score"], [
      ["poids", "1/8", "1/8", "1/4", "1/2", "somme = 1"], ["scène A", "0", "1", "0", "0", mark("1", "amber")], ["scène B", "0", "0", "0", "4", mark("4")],
    ]), "Avec le même seuil strict, seule B déclenche désormais une détection de présence au niveau de l’image. Une sortie globale peut donc dépendre de la position. Dans ViT, le vecteur de classification est appris et interagit avec des patches enrichis d’une position. Les poids fixes de l’exercice isolent une possibilité de lecture."),
  ),
  detection: guide("Décoder les quatre nombres de la boîte de la pomme", source("DETR", "§3.2, Prediction feed-forward networks, centre, hauteur et largeur normalisés", 7),
    step("Repérer les coins", picture("Les deux occurrences et leurs rectangles", "fruits-0", "Dans le repère de 100 par 60, la pomme occupe les colonnes de 8 à 36 et les lignes de 12 à 51 aux coordonnées de bord."), "Prenons le cadre de la pomme dans cette image de 100 × 60. On utilise des coordonnées continues de bord. De x = 8 à 36, la largeur vaut 28. De y = 12 à 51, la hauteur vaut 39."),
    step("Passer par le centre", table("Chaque coordonnée se divise par le côté correspondant", ["mesure en pixels", "normalisation", "sortie"], [
      ["centre x", "(8 + 36)/2 = 22", "22/100", "0,22"], ["centre y", "(12 + 51)/2 = 31,5", "31,5/60", "0,525"], ["largeur", "28", "28/100", "0,28"], ["hauteur", "39", "39/60", "0,65"],
    ]), "La boîte s’écrit (0,22, 0,525, 0,28, 0,65) dans l’ordre centre horizontal, centre vertical, largeur, hauteur. Les deux composantes verticales utilisent 60. Diviser tous les nombres par 100 aplatirait la boîte au décodage."),
    step("Tester un décalage de centre", table("Seul le centre horizontal passe de 0,22 à 0,32", ["centre x", "bord gauche", "bord droit"], [
      ["référence", "22", "22 − 14 = 8", "22 + 14 = 36"], ["proposition", "32", mark("32 − 14 = 18"), mark("32 + 14 = 46")],
    ]), "Le déplacement vaut 0,10 × 100 = 10 pixels. Les deux rectangles gardent la même hauteur de 39. La largeur commune est 36 − 18 = 18 et la largeur de réunion est 46 − 8 = 38. L’IoU tombe à 18/38 ≈ 0,474, sous 0,50, même si le nom de classe est correct."),
    step("Superposer les empreintes", {
      kind: "timeline", title: "Coupe horizontale des boîtes à la hauteur du centre", unit: "pixels", end: 50,
      lanes: [
        { label: "Référence", spans: [{ start: 8, end: 36, label: "pomme", tone: "green" }] },
        { label: "Prédiction", spans: [{ start: 18, end: 46, label: "pomme décalée", tone: "amber" }] },
        { label: "Partage", spans: [{ start: 8, end: 18, label: "perdu", tone: "red" }, { start: 18, end: 36, label: "commun", tone: "green" }, { start: 36, end: 46, label: "ajouté", tone: "red" }] },
      ],
    }, "Les 10 pixels de largeur perdus à gauche sont aussi ajoutés à droite. Pour un décalage d compris entre 0 et 28, le rapport vaut (28 − d)/(28 + d). Pour rester à une IoU d’au moins 0,50, le déplacement peut atteindre 28/3 ≈ 9,33 pixels. La boîte décalée de 10 dépasse cette tolérance."),
  ),
  segmentation: guide("Retrouver deux pièces qui se touchent", source("MASK", "§1 et §3, p. 3, segmentation d’instances et masque binaire associé à chaque région"),
    step("Tracer les identités", table("Annotation de deux pièces de même classe", ["x0", "x1", "x2", "x3"], [
      ["y0", "fond", mark("A"), mark("B", "amber"), "fond"], ["y1", mark("A"), mark("A"), mark("B", "amber"), mark("B", "amber")],
    ]), "A occupe trois cases et B en occupe trois autres. Les deux pièces partagent un bord entre les colonnes 1 et 2. Une carte sémantique répond seulement à la question « cette case appartient-elle à la classe pièce ? »."),
    step("Effacer les identités", grid("Masque de classe, 1 pour toute pièce", [[0, 1, 1, 0], [1, 1, 1, 1]], 1, "appartenance"), "Les six cases positives forment une seule composante connexe par voisinage horizontal ou vertical. Le masque sémantique prédit peut coïncider exactement avec cette carte et atteindre une IoU de classe de 6/6."),
    step("Soumettre cette union comme instance", table("Une unique proposition de six pixels face aux deux vraies pièces", ["intersection", "union", "IoU"], [
      ["proposition contre A", "3", "6", "0,50"], ["proposition contre B", "3", "6", "0,50"], ["deux masques exacts", "3 chacun", "3 chacun", mark("1 chacun")],
    ]), "Au seuil d’IoU 0,75, la grande proposition ne récupère aucune instance. Même au seuil inclusif de 0,50, une proposition peut être associée à une seule référence. Les masques individuels conservent une information de séparation que le masque de classe a effacée."),
  ),
  "rope-2d": guide("Changer de largeur modifie-t-il l’angle entre deux patches ?", source("ECVIT-CODE", "RopePositionEmbedding.forward et _init_weights, normalisation separate, centres, périodes puis apply_rope"),
    step("Numéroter les centres", table("Même ligne, grille large de quatre patches", ["x0", "x1", "x2", "x3"], [
      ["(x + ½)/4", "1/8", "3/8", "5/8", "7/8"], ["u = 2(x + ½)/4 − 1", "−3/4", "−1/4", "+1/4", "+3/4"],
    ]), "Le code d’ECViT place les centres à mi-case puis normalise chaque axe par sa taille propre. Deux voisins horizontaux diffèrent ici de 1/2 dans la coordonnée normalisée. La coordonnée verticale commune n’intervient pas dans la paire de composantes horizontale suivie."),
    step("Tourner une seule paire", table("Première période du code, P = 1, angle = 2πu", ["u", "angle", "rotation de (1, 0)"], [
      ["requête en x1", "−1/4", "−π/2", "(0, −1)"], ["clé en x2", "+1/4", "+π/2", "(0, +1)"],
    ]), "Choisissons la même paire initiale (1, 0) dans q et k. Son produit scalaire après rotation vaut −1, soit cos(π). Déplacer les deux patches d’une colonne dans cette grille conserve la différence d’angle et cette contribution au score brut."),
    step("Doubler la largeur", table("Comparer un intervalle d’une case à un intervalle normalisé constant", ["largeur", "distance en cases", "écart u", "produit"], [
      ["voisins initiaux", "4", "1", "1/2", "−1"], ["nouveaux voisins", "8", "1", "1/4", mark("0")], ["deux cases", "8", "2", "1/2", mark("−1")],
    ]), "À largeur 8, un pas donne 2/8 de coordonnée normalisée et un angle relatif de π/2. Deux pas redonnent π. Pour cette période, l’écart normalisé détermine le résultat. Le score d’une tête complète additionne de nombreuses paires, avec leurs périodes et leurs contenus propres."),
  ),
  "registre-visuel": guide("Un registre retiré peut-il transmettre le contenu du patch droit ?", source("ECVIT-CODE", "VisionTransformer.forward, ajout du registre et x[:, 1:] ; Attention.forward, préfixe et scaled_dot_product_attention"),
    step("Attribuer les rôles", table("Trois positions de séquence, deux positions de l’image", ["registre R", "patch G", "patch D"], [
      ["adresse image", "aucune", "gauche", "droite"], ["valeur au départ", "0", "2", mark("8")],
    ]), "Cet exemple isole deux lectures successives et omet les autres branches du bloc. Les coefficients sont fixés pour suivre un trajet. Au premier passage, seul le registre change. Au second, le patch gauche lira ce registre."),
    step("Écrire puis relire", table("Toutes les lectures d’une étape prennent les valeurs de l’étape précédente", ["R", "G", "D"], [
      ["départ", "0", "2", "8"], ["après R ← (G + D)/2", mark("5"), "2", "8"], ["après G ← (G + R)/2", "5", mark("3,5"), "8"],
    ]), "Le registre calcule (2 + 8)/2 = 5. À l’étape suivante, G vaut (2 + 5)/2 = 3,5. En retirant R, la carte spatiale devient [3,5 ; 8]. G contient désormais une contribution du patch droit sans l’avoir lu directement au second passage."),
    step("Mesurer la transmission", table("Ajouter 4 au patch D seulement", ["nouveau D", "R au 1er passage", "G au 2e passage"], [
      ["sans intervention", "8", "5", "3,5"], ["D augmenté", "12", "7", mark("4,5")], ["différence", "+4", "+2", mark("+1")],
    ]), "La moitié du changement arrive dans R, puis la moitié de cette moitié dans G. Le gain du chemin D → R → G vaut 1/4. Effacer R de la sortie ne supprime pas un transfert déjà réalisé pendant les blocs. Les poids d’attention appris peuvent produire d’autres gains."),
    step("Remonter les deux routes de gauche", graph("Trajets de G et de D jusqu’à la sortie gauche", [
      ["g", "G initial", 0, 0], ["d", "D initial", 0, 1], ["direct", "G conservé", 1, 0], ["r", "registre", 1, 1], ["out", "G final", 2, 0],
    ], [["g", "direct", "copie"], ["g", "r", "moitié"], ["d", "r", "moitié"], ["direct", "out", "moitié"], ["r", "out", "moitié"]]), "G atteint la sortie par deux routes. La directe pèse 1 × 1/2, celle qui passe par le registre pèse 1/2 × 1/2. En les réunissant, G final vaut 3/4 de G initial + 1/4 de D initial. Pour (2, 8), on retrouve 1,5 + 2 = 3,5."),
  ),
  ecdet: guide("À quel moment ECDet perd-il la différence entre ses deux derniers blocs ?", source("EDGE", "Figure 3 et §3.2, moyenne des deux dernières profondeurs, pyramide puis AIFI et CCFF", 6),
    step("Superposer les profondeurs", table("Une ligne de trois patches, une seule composante suivie", ["gauche", "centre", "droite"], [
      ["bloc 11", "2", mark("8"), "2"], ["bloc 12", "2", mark("4", "amber"), "2"], ["moyenne", "2", "6", "2"],
    ]), "Pour chaque couple (position, canal), ECDet additionne les valeurs des blocs 11 et 12, puis divise par deux. Les chiffres sont construits. Le patch central apporte un signal plus fort dans les deux blocs, avec des intensités différentes."),
    step("Modifier les contributions", table("Deux interventions au patch central", ["bloc 11", "bloc 12", "valeur fusionnée"], [
      ["départ", "8", "4", "6"], ["dernier bloc +2", "8", "6", mark("7")], ["bloc 11 −2 et bloc 12 +2", "6", "6", mark("6", "amber")],
    ]), "Une variation isolée du dernier bloc traverse la fusion avec un facteur 1/2. Des variations opposées et égales disparaissent exactement dans la moyenne. Ce raisonnement intervient au niveau des cartes fournies à la fusion. Il ne suppose pas qu’une variation des poids d’un bloc laisse l’autre intact."),
    step("Suivre la carte fusionnée", table("Image de 256 × 256 et pas du niveau", ["grille", "positions", "opération en aval"], [
      ["pas 8", "32 × 32", "1 024", "fusion multi-échelle"], ["pas 16", "16 × 16", "256", "fusion multi-échelle"], ["pas 32", "8 × 8", "64", mark("attention AIFI puis fusion")],
    ]), "Les trois niveaux dérivent de la même carte fusionnée au pas 16. Dans la dernière intervention, toute cette carte est identique au départ si les autres composantes sont fixes. À paramètres et inférence déterministe identiques, ni l’interpolation ni les modules suivants ne peuvent retrouver lequel des deux blocs portait le 8."),
    step("Dessiner le trajet vers l’encodeur", graph("La carte la plus grossière traverse AIFI avant la fusion multi-échelle", [
      ["base", "carte moyenne 16 × 16", 0, 1], ["p8", "pas 8 · 32 × 32", 1, 0], ["p16", "pas 16 · 16 × 16", 1, 1], ["p32", "pas 32 · 8 × 8", 1, 2],
      ["aifi", "AIFI", 2, 2], ["ccff", "fusion CCFF", 3, 1],
    ], [["base", "p8", "agrandir et projeter"], ["base", "p16", "projeter"], ["base", "p32", "réduire et projeter"], ["p32", "aifi", "attention à 64 positions"], ["aifi", "ccff", "contexte"], ["p16", "ccff", "niveau moyen"], ["p8", "ccff", "niveau fin"]]), "À l’entrée d’AIFI, une tête peut former 64 × 64 affinités. Ce calcul se déroule sur une carte enracinée dans la moyenne précédente. Les branches aux pas 8 et 16 fournissent à CCFF des échantillonnages différents de cette source."),
  ),
  "c2f-gtr": guide("Retrouver les canaux du deuxième bottleneck dans une concaténation", source("GTR-C2F", "_C2f.__init__ et forward, self.c, ordre des append, torch.cat et largeur d’entrée de cv2"),
    step("Séparer les canaux", table("Un C2f de sortie 256, expansion e = 0,5 et trois bottlenecks", ["opération", "canaux par position"], [
      ["branche A", "première moitié de cv1", "128"], ["branche B", "seconde moitié de cv1", "128"], ["chaque bottleneck", "transforme la dernière branche", "128"],
    ]), "La largeur interne vaut 256 × 0,5 = 128. La première projection fournit 256 canaux, découpés en deux moitiés. B alimente le premier bottleneck. Chacun des trois résultats successifs est ajouté à la liste sans effacer les précédents."),
    step("Indexer la liste", {
      kind: "timeline", title: "Les cinq blocs contigus à l’entrée de cv2", unit: "canaux", end: 640,
      lanes: [{ label: "Bornes droites exclues", spans: [
        { start: 0, end: 128, label: "A", tone: "muted" }, { start: 128, end: 256, label: "B", tone: "accent" },
        { start: 256, end: 384, label: "B₁", tone: "amber" }, { start: 384, end: 512, label: "B₂", tone: "green" }, { start: 512, end: 640, label: "B₃", tone: "accent" },
      ] }],
    }, "Le canal 384 est le premier de B₂. À chaque position spatiale, cv2 reçoit (2 + 3) × 128 = 640 valeurs et les projette vers 256 sorties. L’ordre est important, car chaque poids du noyau 1 × 1 correspond à une adresse précise."),
    step("Échanger deux branches", table("Une sortie de cv2 avant normalisation et activation, autres poids nuls", ["canal 0 (poids −1)", "canal 384 (poids +1)", "somme"], [
      ["ordre du code", "A₀ = 2", "B₂,₀ = 7", mark("5")], ["B₁ et B₂ permutés", "A₀ = 2", "B₁,₀ = 3", mark("1", "amber")],
    ]), "Conserver 640 canaux et les mêmes nombres ne suffit pas à préserver le calcul. En échangeant les blocs de 128 valeurs sans déplacer les poids associés, on remplace 7 − 2 par 3 − 2. Échanger aussi les deux blocs de coefficients de cv2 restaurerait la somme d’origine."),
  ),
  gtr: guide("Retrouver la cellule qui initialise une hypothèse de GTR", source("GTR", "Annexe B.1–B.2, équations 5 à 7, concaténation de la mémoire et sélection des requêtes", 18),
    step("Construire la mémoire", table("Image 640 × 640, mémoire formée dans l’ordre des pas 8, 16, 32", ["grille", "nombre de lignes", "indices inclus"], [
      ["pas 8", "80 × 80", "6 400", "0 à 6 399"], ["pas 16", "40 × 40", "1 600", "6 400 à 7 999"], ["pas 32", "20 × 20", "400", "8 000 à 8 399"],
    ]), "Les trois profondeurs 4, 8 et 12 du tronc alimentent chaque niveau du projecteur. Le décodeur reçoit ensuite les niveaux spatiaux aplatis. Une ligne de cette mémoire désigne donc à la fois un niveau et une cellule dans ce niveau."),
    step("Décoder un indice retenu", table("Le tri des scores a retenu la ligne 6 692 de la mémoire", ["calcul", "résultat"], [
      ["niveau", "6 400 ≤ 6 692 < 8 000", "pas 16"], ["indice dans le niveau", "6 692 − 6 400", "292"], ["ligne y", "quotient de 292 / 40", "7"], ["colonne x", "reste de 292 / 40", mark("12")],
    ]), "En supposant un parcours par lignes comme dans l’aplatissement du tenseur spatial, l’indice 6 692 désigne (x = 12, y = 7) au pas 16. Le score sélectionne cette hypothèse initiale. La boîte peut ensuite être déplacée et redimensionnée par le décodeur."),
    step("Refaire l’adresse à une autre taille", table("Même cellule (12, 7) du niveau au pas 16", ["largeur au pas 16", "origine du niveau", "ligne de mémoire"], [
      ["image 640 × 640", "40", "6 400", "6 400 + 7 × 40 + 12 = 6 692"], ["image 320 × 320", "20", "1 600", mark("1 600 + 7 × 20 + 12 = 1 752")],
    ]), "À 320, la mémoire ne comporte que 1 600 + 400 + 100 = 2 100 lignes. Reporter aveuglément 6 692 sort de ses limites. Le nombre d’hypothèses ordinaires du décodeur reste fixé à 300 dans les variantes du tableau 16, bien que leurs indices d’origine dépendent de la grille et des scores."),
  ),
  "lars-edgecrafter": guide("Quand la longueur d’un pas LARS cesse-t-elle d’être constante ?", source("LARS", "§4, p. 4, équations 4 à 6 et algorithme 1, taux local et décroissance des poids"),
    step("Dimensionner le pas", table("Poids w = (10, 0), taux global 1 et coefficient de confiance 0,1", ["calcul", "valeur"], [
      ["gradient g", "(3, 4)", "norme 5"], ["taux local", "0,1 × 10 / 5", "0,2"], ["déplacement", "−0,2 × (3, 4)", mark("(−0,6 ; −0,8)")],
    ]), "Sans inertie ni régularisation, la norme du pas vaut 1, soit 10 % de la norme des poids avant mise à jour. La direction vient du gradient. Multiplier toutes ses composantes par dix diviserait le taux local par dix et laisserait le déplacement identique."),
    step("Ajouter la régularisation", table("Coefficient β = 0,1 et gradient opposé aux poids", ["g", "βw", "direction de mise à jour g + βw"], [
      ["cas A", "(−1, 0)", "(1, 0)", mark("(0, 0)", "amber")], ["cas B", "(−2, 0)", "(1, 0)", mark("(−1, 0)")],
    ]), "Dans la forme régularisée du papier, le taux local divise 0,1 × ‖w‖ par ‖g‖ + β‖w‖. Le vecteur effectivement multiplié est g + βw. Dans le cas A, le dénominateur vaut 1 + 1 = 2 et les directions s’annulent entièrement."),
    step("Vérifier le déplacement réel", table("Sans inertie, déplacement = −taux local × (g + βw)", ["taux local", "déplacement", "nouveau premier poids"], [
      ["cas A", "1/2", "(0, 0)", "10"], ["cas B", "1/3", "(+1/3, 0)", mark("10 + 1/3")],
    ]), "Doubler le gradient de A à B a désormais un effet visible. Le terme βw reste fixé et rompt l’invariance d’échelle du cas sans régularisation. Comme ‖g + βw‖ ≤ ‖g‖ + β‖w‖, la norme du pas dans cet exercice est bornée par 1 et peut tomber à zéro."),
  ),
  "edgecrafter-gtr": guide("Isoler le coût du mélange des patches dans une comparaison", source("GTR", "§3.3, tableau 5, remplacement de trois blocs GLA de GTR-L par une attention softmax", 9),
    step("Compter des interactions", table("Un bloc, une tête et une grille de 4 × 4 patches sans préfixe", ["positions", "travail compté", "total"], [
      ["attention globale", "16", "16 clés par requête", "256 couples"], ["récurrence", "16", "1 mise à jour par patch", "16 mises à jour"],
    ]), "La première colonne compte les mêmes patches. La dernière utilise deux unités différentes. Une mise à jour de la matrice d’état de GTR et une comparaison entre requête et clé possèdent des coûts arithmétiques différents."),
    step("Agrandir les deux axes", table("Même largeur de tête, passage de 4 × 4 à 8 × 8", ["ancien compte", "nouveau compte", "facteur"], [
      ["attention globale", "256", "64² = 4 096 couples", mark("×16")], ["récurrence", "16", "64 mises à jour", mark("×4")],
    ]), "Ces facteurs décrivent la croissance de chaque opération quand le nombre de patches quadruple. Pour comparer des détecteurs complets, il reste notamment le stem, les projections, la fusion des échelles, le décodeur et le comportement des noyaux sur le GPU."),
    step("Contrôler le changement d’architecture", table("GTR-L sur COCO, remplacement de trois blocs sur douze, tableau 5", ["latence médiane", "AP boîtes", "AP petits"], [
      ["12 blocs GLA", "1,908 ms", "55,5", "36,8"], ["softmax dans les 3 derniers", "2,117 ms", "55,6", "37,2"], ["softmax dans les 3 premiers", "2,094 ms", "55,4", "35,5"],
    ]), "Sur la RTX 4090 des auteurs, insérer l’attention dans les trois derniers blocs ajoute 0,209 ms et 0,1 point d’AP comparé à la ligne GLA. Avec trois remplacements au début, l’AP baisse de 0,1 point. L’expérience concerne les variantes entraînées de GTR-L. Elle ne mesure pas directement la latence relative d’ECDet et de GTR."),
  ),
  "mesures-vision": guide("Deux détecteurs changent de rang selon la question posée", source("GTR", "Annexe E.2.3, Warm-up and statistics, événements CUDA, minimum, moyenne et médiane", 34),
    step("Conserver chaque mesure", table("Même série de cinq images, un passage par image, durées construites en ms", ["image 1", "image 2", "image 3", "image 4", "image 5"], [
      ["détecteur A", "2", "2", "3", "3", mark("25", "amber")], ["détecteur B", "4", "4", "4", "4", "4"],
    ]), "Les valeurs sont déjà triées pour A. Il est plus rapide sur les quatre premières images et plus lent sur la cinquième. Conserver les mesures individuelles permet de compter les victoires par image ou de sommer le temps écoulé."),
    step("Comparer les deux centres", table("Durée typique par rang et durée moyenne pondérant également les images", ["médiane, rang 3", "somme", "moyenne"], [
      ["A", mark("3 ms"), "35 ms", "7 ms"], ["B", "4 ms", "20 ms", mark("4 ms")],
    ]), "Tirer une image au hasard donne à chaque ligne un poids égal à 1/5 dans la moyenne. En revanche la médiane se lit à un rang fixe. A gagne au rang central et B termine les cinq inférences successives en 15 ms de moins, hors autres coûts."),
    step("Chercher le point d’égalité", bars("Temps cumulé de A si seule sa cinquième mesure varie", "ms", 35, [
      ["cinquième = 5 ms", 15], ["cinquième = 10 ms", 20, "green"], ["cinquième = 25 ms", 35, "amber"], ["référence B", 20],
    ]), "Les quatre premières mesures de A totalisent 10 ms. Son temps cumulé rejoint celui de B lorsque la cinquième vaut 10 ms. Sa médiane reste à 3 ms dans les trois cas. Les auteurs de GTR comparent leurs médianes après échauffement. Une estimation de durée totale pour un lot d’images exige une statistique adaptée à cette autre question."),
  ),
}
