import type { Cell, Tone, Visual } from "../ateliers/types"
import type { Citation } from "../types"
import type { VisualGuide } from "./types"

const cite = (id: string, at: string, page?: number): Citation => ({ id: "ACA-VIS-" + id, at, ...(page ? { page } : {}) })
const focus = (text: string, tone: Tone = "green"): Cell => ({ text, tone })
const matrix = (title: string, columns: string[], rows: [string, ...Cell[]][]): Visual => ({
  kind: "matrix", title, columns, rows: rows.map(([label, ...cells]) => ({ label, cells })),
})
const bars = (title: string, unit: string, max: number, rows: [string, number, Tone?][]): Visual => ({
  kind: "bars", title, unit, max, bars: rows.map(([label, value, tone]) => ({ label, value, tone })),
})
const picture = (title: string, name: string, alt: string): Visual => ({
  kind: "image", title, file: "figures/ateliers/vis-" + name + ".svg", alt,
})
const spatial = (title: string, name: string, alt: string): Visual => ({
  kind: "image", title, file: "figures/ateliers/pas-vision-" + name + ".svg", alt,
})
const frame = (label: string, visual: Visual, explanation: string): VisualGuide["steps"][number] => ({ label, visual, explanation })
const guide = (title: string, source: Citation, ...steps: VisualGuide["steps"]): VisualGuide => ({ title, source, steps })

export const guides: Record<string, VisualGuide> = {
  "papier-edgecrafter": guide("Du vecteur d’un pixel au masque d’une instance", cite("EDGE", "§3.4.2, ECInsSeg, Mask head", 9),
    frame("Repérer les pixels", matrix("Carte partagée par les deux requêtes", ["x = 0", "x = 1"], [
      ["y = 0", "(2, 0)", "(1, 1)"], ["y = 1", focus("(−1, 2)"), "(−2, −1)"],
    ]), "ECInsSeg calcule un produit scalaire entre une requête projetée et le descripteur de chaque pixel. Pour le suivre à la main, on construit ici une carte de 2 × 2 pixels avec des vecteurs de deux composantes. En bas à gauche, on donne au pixel (0, 1) les valeurs (−1, 2). Les deux requêtes reliront les mêmes quatre vecteurs."),
    frame("Interroger le coin", matrix("Deux lectures du pixel (0, 1)", ["1er produit", "2e produit", "somme"], [
      ["q₁ = (1, 0)", "1 × (−1)", "0 × 2", focus("−1", "amber")], ["q₂ = (0, 1)", "0 × (−1)", "1 × 2", focus("2")],
    ]), "Le score est un produit scalaire. La première requête extrait la composante de gauche, la seconde celle de droite. Le passage de −1 à 2 provient entièrement de ce changement de lecture."),
    frame("Se déplacer sur la carte", matrix("Deux scores par cellule, dans l’ordre q₁ puis q₂", ["x = 0", "x = 1"], [
      ["y = 0", "(2, 0)", focus("(1, 1)")], ["y = 1", "(−1, 2)", "(−2, −1)"],
    ]), "Reprendre chaque requête à chaque position. En haut à droite, les deux scores valent 1. En haut à gauche, q₂ donne exactement 0. Le seuil choisi dans cet exemple est strictement supérieur à zéro."),
    frame("Dessiner les masques", spatial("Superposer les deux masques obtenus", "edgecrafter-masques", "Sur les deux grilles de l’exercice, q₁ retient la rangée du haut et q₂ le haut droit et le bas gauche. Dans la superposition, le pixel (1, 0) en haut à droite appartient aux deux masques. Le bas droit reste vide."), "q₁ dessine la rangée du haut. q₂ dessine la diagonale allant du haut droit au bas gauche. Leur case commune reçoit deux décisions positives, car chaque instance a son propre masque. Avec un seuil inclusif à zéro, q₂ gagnerait aussi le haut gauche."),
  ),
  "papier-gtr": guide("Raccorder les colonnes de deux fenêtres", cite("GTR", "Annexe D.1.7, Ground-truth-aligned evaluation protocol, fusion des fenêtres", 29),
    frame("Placer les origines", spatial("Replacer les fenêtres sur la ligne de six colonnes", "gtr-fenetres", "La fenêtre A occupe x0 à x3, la fenêtre B x2 à x5. Une bande verticale désigne le recouvrement en x2 et x3. En colonne globale 2, l’indice local est 2 dans A et 0 dans B."), "GTR couvre une image de 640 × 853 pixels avec deux fenêtres de 640 × 640, puis moyenne leurs prédictions dans la partie commune. Pour isoler cette opération, le dessin réduit l’image à six colonnes et chaque fenêtre à quatre. L’indice local 0 de B tombe à la même adresse globale que l’indice local 2 de A. Les profondeurs utilisées ensuite sont fictives."),
    frame("Aligner les lectures", matrix("Deux estimations dans les colonnes x2 et x3, en mètres", ["x0", "x1", "x2", "x3", "x4", "x5"], [
      ["A", "1", "2", "3", "4", "·", "·"], ["B", "·", "·", "3", "4", "5", "6"], ["lectures", "1", "1", focus("2"), focus("2"), "1", "1"],
    ]), "En x2, 3 m et 3 m estiment la même profondeur. Leur somme doit être divisée par deux. En x5, B fournit seule 6 m, donc le diviseur vaut un. La ligne reconstituée monte de 1 à 6 m."),
    frame("Décaler B de deux mètres", matrix("Somme puis moyenne aux mêmes coordonnées", ["x0", "x1", "x2", "x3", "x4", "x5"], [
      ["B biaisée", "·", "·", "5", "6", "7", "8"], ["somme A + B", "1", "2", "8", "10", "7", "8"], ["fusion", "1", "2", focus("4"), focus("5"), "7", "8"],
    ]), "La première lecture de B passe de 3 à 5. En x2, la moyenne de A et B vaut (3 + 5)/2 = 4 m. En x4, aucun autre avis ne corrige les 7 m de B."),
    frame("Localiser le biais", bars("Excès par rapport au plan idéal, de gauche à droite", "m", 2, [
      ["x0", 0], ["x1", 0], ["x2", 1, "amber"], ["x3", 1, "amber"], ["x4", 2, "red"], ["x5", 2, "red"],
    ]), "Soustraire les profondeurs idéales [1, 2, 3, 4, 5, 6]. L’erreur de B entre pour moitié dans les deux colonnes centrales et en totalité à droite. Un biais commun aux deux fenêtres traverserait aussi la moyenne en totalité. L’alignement sur les profondeurs de référence intervient plus tard dans le protocole publié."),
  ),
  "papier-detr": guide("Attribuer le pixel (12, 8) à une seule région", cite("DETR", "§4.4, DETR for panoptic segmentation, inférence", 16),
    frame("Situer la frontière", picture("Le pixel suivi entre tasse et soucoupe", "panoptique-0", "La loupe désigne le pixel (12, 8) sur la frontière commune aux deux masques."), "DETR applique un seuil global de 0,85 avant de comparer les scores de masque en chaque pixel. La tasse, la soucoupe, leurs scores et le pixel (12, 8) sont construits pour suivre ces deux décisions. On suppose les régions restantes assez grandes pour franchir le filtre de taille."),
    frame("Admettre les objets", bars("Confiance pour l’objet entier, seuil 0,85", "de confiance", 1, [
      ["Tasse", 0.91, "green"], ["Soucoupe", 0.9, "green"], ["Seuil", 0.85, "amber"],
    ]), "Le filtre global conserve la tasse (0,91) et la soucoupe (0,90). Il ouvre la compétition pour chaque pixel de leurs masques. Cette décision porte sur chaque détection entière."),
    frame("Comparer en (12, 8)", bars("Score du masque à la position suivie", "de score", 1, [
      ["Tasse", 0.70, "green"], ["Soucoupe", 0.60, "muted"],
    ]), "Consulter maintenant les deux scores locaux. En ce point précis, 0,70 dépasse 0,60. La tasse reçoit le pixel. Le même calcul doit être refait ailleurs avec les scores propres à chaque position."),
    frame("Retirer la tasse", spatial("Comparer le propriétaire au même endroit du dessin", "detr-frontiere", "Le carré en (12, 8) affiche T pour tasse quand la confiance de la tasse vaut 0,91, puis S pour soucoupe quand elle tombe à 0,82. Le seuil global est 0,85. Le score local gagnant passe de 0,70 à 0,60."), "Abaisser uniquement la confiance de la tasse à 0,82 la retire avant le vote. La soucoupe reçoit alors (12, 8), même avec son score local de 0,60 inchangé. Ce déplacement de frontière se produit à l’étape de sélection des objets."),
  ),
  convolution: guide("À quelle adresse écrire la réponse du filtre ?", cite("CS231N", "Convolutional Layer, receptive field, parameter sharing et activation map"),
    frame("Positionner la fenêtre", matrix("Le premier indice de la fenêtre donne l’adresse de sortie", ["x0", "x1", "x2", "x3", "x4"], [
      ["ligne", focus("1"), focus("1"), "7", "7", "7"], ["poids", "−1", "+1", "·", "·", "·"],
    ]), "On représente le bord d’une tablette par la ligne de cinq intensités [1, 1, 7, 7, 7] et le filtre [−1, +1]. Le changement se trouve entre les colonnes 1 et 2. La première fenêtre commence en 0. Elle soustrait deux intensités égales, donc écrit 1 − 1 = 0 dans la première sortie."),
    frame("Atteindre le bord", matrix("Les mêmes poids avancent d’une case", ["x0", "x1", "x2", "x3", "x4"], [
      ["ligne", "1", focus("1"), focus("7"), "7", "7"], ["poids", "·", "−1", "+1", "·", "·"], ["produits", "·", "−1", "+7", "·", "·"],
    ]), "La fenêtre commence maintenant en 1. Elle voit les deux côtés du bord et additionne −1 et +7. Elle écrit +6 à l’adresse 1, même si la première case claire a l’adresse 2 dans l’image."),
    frame("Compléter la carte", bars("Sortie indexée par le début de fenêtre", "d’intensité", 6, [
      ["début 0", 0], ["début 1", 6, "green"], ["début 2", 0], ["début 3", 0],
    ]), "Aux deux derniers emplacements, les couples [7, 7] se compensent. Avec cinq pixels et un noyau de largeur deux, le dernier départ valide est 3. Un départ en 4 demanderait une lecture hors de la ligne."),
    frame("Déplacer la frontière", matrix("Le pic suit le changement de paire", ["0", "1", "2", "3"], [
      ["paires lues", "1 → 1", "1 → 1", focus("1 → 7"), "7 → 7"], ["nouvelle carte", "0", "0", focus("+6"), "0"],
    ]), "Remplacer la colonne 2 par 1 donne [1, 1, 1, 7, 7]. La paire montante commence désormais en 2. La hauteur du pic reste fixée par la différence d’intensité, tandis que son adresse suit la frontière."),
  ),
  "champ-recepteur": guide("Remonter du centre aux pixels qui l’alimentent", cite("RF", "Computing receptive field size, couches successives et région d’entrée"),
    frame("Fixer le centre", picture("Un premier carré 3 × 3 dans l’image 9 × 9", "champ-0", "Une croix au milieu d’une grille 9 × 9 désigne le centre des neuf entrées d’une fenêtre."), "Pour cet exemple géométrique de deux convolutions 3 × 3, on choisit une grille de 9 × 9 et on numérote les lignes et les colonnes de 0 à 8. Le centre (4, 4) lit les colonnes 3 à 5 et les lignes 3 à 5. Un premier noyau 3 × 3 de pas 1 peut donc y faire arriver neuf pixels."),
    frame("Remonter trois branches", matrix("Coupe horizontale à la ligne du centre", ["x2", "x3", "x4", "x5", "x6"], [
      ["via x3", focus("lu"), "lu", "lu", "·", "·"], ["via x4", "·", "lu", "lu", "lu", "·"], ["via x5", "·", "·", "lu", "lu", focus("lu")],
    ]), "Après deux couches, chacun des trois centres intermédiaires a lui-même trois entrées horizontales. Le pixel x4 arrive par trois chemins. À l’extrémité x6, un seul chemin atteint le centre, via x5."),
    frame("Réunir les fenêtres", picture("Le second filtre porte la couverture à 5 × 5", "champ-1", "Le carré de dépendance de la croix s’étend désormais de deux pixels dans les quatre directions."), "La même union vaut verticalement. Les couples possibles vont de (2, 2) à (6, 6), soit 25 pixels distincts. Multiplier neuf par neuf dénombrerait les chemins avec répétition."),
    frame("Tester la limite", matrix("Distance maximale sur un axe, autour de (4, 4)", ["(6, 4)", "(7, 4)", "(7, 7)"], [
      ["2 couches", focus("possible"), "hors champ", "hors champ"], ["3 couches", "possible", focus("possible"), focus("possible")],
    ]), "Atteindre (7, 7) exige trois déplacements diagonaux d’une case. Une troisième couche 3 × 3 permet ce trajet. La présence d’un chemin exprime une possibilité d’influence. Sa contribution effective dépend des poids."),
  ),
  stride: guide("Suivre les centres qui passent à côté de la cerise", cite("CS231N", "Convolutional Layer, spatial arrangement et stride"),
    frame("Localiser le signal", bars("Intensité de la ligne avant lecture", "d’intensité", 8, [
      ["x0", 0], ["x1", 0], ["x2", 0], ["x3", 8, "green"], ["x4", 0], ["x5", 0],
    ]), "On construit une ligne de six positions avec une intensité de 8 en x3 et zéro ailleurs. Le noyau choisi a une seule case et recopie exactement la valeur qui se trouve sous son centre. Une lecture à chaque position conserve donc le pic 8 à l’indice 3."),
    frame("Avancer par deux", matrix("Centres issus de l’origine 0", ["x0", "x1", "x2", "x3", "x4", "x5"], [
      ["valeur", "0", "0", "0", focus("8", "amber"), "0", "0"], ["sortie associée", "n° 0", "·", "n° 1", "·", "n° 2", "·"],
    ]), "Avec un pas de deux, le centre suivant x2 est x4. La colonne claire reste entre les deux lectures. Chacune des trois sorties vaut zéro, exactement comme pour une ligne noire."),
    frame("Déplacer la tache", matrix("Une colonne de déplacement, trois sorties comparées", ["centre x0", "centre x2", "centre x4"], [
      ["tache en x3", "0", "0", "0"], ["tache en x4", "0", "0", focus("8")],
    ]), "Décaler la cerise de x3 à x4 la fait coïncider avec la troisième lecture. Son intensité de 8 réapparaît à l’indice de sortie 2. L’origine des centres et leur espacement déterminent ensemble les positions visibles ici."),
  ),
  stem: guide("Repérer les deux trous entre les trois fenêtres du stem", cite("EDGE", "§3.2 et tableau 8, conv stem et dilation du dernier étage"),
    frame("Remonter une fenêtre", matrix("Portée d’un centre avant le dernier étage, sur un axe", ["premier pixel", "centre", "dernier pixel"], [
      ["fenêtre centrale", "−7", focus("0"), "+7"], ["largeur incluse", "7 à gauche", "1 au centre", "7 à droite"],
    ]), "L’ablation d’EdgeCrafter emploie trois premiers étages 3 × 3 de pas 2, puis fait varier la dilation du dernier étage. On suit ici un axe loin des bords. Après les trois étages, le champ atteint successivement 3, 7 puis 15 positions, et les centres sont espacés de 2³ = 8 pixels dans l’image source. Ces deux distances ont des rôles différents dans le calcul suivant."),
    frame("Rapprocher les couvertures", matrix("Dilation 1, trois intervalles inclusifs", ["à gauche", "au centre", "à droite"], [
      ["centre lu", "−8", "0", "+8"], ["intervalle", "−15 à −1", "−7 à +7", "+1 à +15"], ["union", "de −15", "sans trou", "à +15"],
    ]), "Ajouter sept pixels de part et d’autre de chacun des trois centres. Le premier intervalle chevauche le deuxième, et le deuxième chevauche le troisième. Les 31 positions de −15 à +15 ont chacune au moins un chemin."),
    frame("Espacer les centres", matrix("Dilation 2, deux discontinuités", ["gauche", "trou", "milieu", "trou", "droite"], [
      ["positions", "−23 à −9", focus("−8", "amber"), "−7 à +7", focus("+8", "amber"), "+9 à +23"], ["combien", "15", "1", "15", "1", "15"],
    ]), "Les trois coefficients lisent maintenant les centres −16, 0 et +16. Aucun de leurs intervalles n’inclut −8 ou +8. L’enveloppe mesure 47 positions, dont 45 accessibles. Le pas 2 de sortie conserve 16 pixels entre deux centres de sortie."),
  ),
  "patch-visuel": guide("Deux lectures du même reflet", cite("VIT", "§3.1, équation 1 et figure 1, projection des patches"),
    frame("Situer le reflet", picture("Le patch gris dans la peau du fruit", "patch-0", "Le coin inférieur droit du patch vaut 6, ses trois voisins valent 2."), "Pour illustrer la projection de ViT, on construit un patch gris de deux lignes sur deux colonnes et on choisit les poids de deux mesures. Lire de gauche à droite, puis de haut en bas, donne quatre entrées dans un ordre déterminé, [2, 2, 2, 6]. Le dernier nombre représente le reflet."),
    frame("Aligner les coefficients", matrix("Chaque ligne fabrique une composante du descripteur", ["haut g.", "haut dr.", "bas g.", "bas dr."], [
      ["pixels", "2", "2", "2", focus("6")], ["moyenne", "¼", "¼", "¼", "¼"], ["contraste", "−1", "0", "0", focus("+1")],
    ]), "La moyenne attribue le même poids à toute la surface. Le contraste additionne seulement deux coins avec des signes opposés. Les deux lignes de cette projection sont choisies pour l’exercice."),
    frame("Former le vecteur", matrix("Contributions des pixels à chaque lecture", ["trois premiers", "dernier", "sortie"], [
      ["moyenne", "½ + ½ + ½", "1,5", focus("3")], ["contraste", "−2 + 0 + 0", "6", focus("4")],
    ]), "La moyenne vaut 12/4 = 3 et le contraste vaut 6 − 2 = 4. Le patch devient un seul vecteur (3, 4). Son adresse sur la grille des patches et ses deux composantes décrivent des choses différentes."),
    frame("Intensifier un seul coin", bars("Variation due au passage du dernier pixel de 6 à 10", "unités", 4, [
      ["Intensité locale", 4, "amber"], ["Moyenne", 1, "accent"], ["Contraste", 4, "green"],
    ]), "L’ajout de quatre unités en bas à droite vaut +1 pour la moyenne (poids ¼) et +4 pour le contraste (poids 1). Le nouveau vecteur vaut (4, 8). Un même changement local atteint chaque composante selon son coefficient."),
  ),
  iou: guide("Compter chaque colonne une seule fois", cite("GIOU", "§3, Intersection over Union, intersection et réunion des boîtes"),
    frame("Poser les rectangles", matrix("Une ligne des trois lignes identiques", ["x0", "x1", "x2", "x3", "x4"], [
      ["cible", "C", "C", "C", "C", "·"], ["prédiction", "·", "P", "P", "P", "P"],
    ]), "On choisit deux cadres de quatre colonnes sur trois lignes pour compter le recouvrement case par case. Décaler la prédiction d’une colonne laisse x1, x2 et x3 en commun. Le dessin ne montre qu’une ligne, à répéter trois fois en hauteur."),
    frame("Séparer commun et couvert", matrix("Décompte horizontal après superposition", ["x0", "x1", "x2", "x3", "x4"], [
      ["intersection", "·", focus("1"), focus("1"), focus("1"), "·"], ["union", "1", "1", "1", "1", "1"],
    ]), "Une colonne couverte par les deux cadres contribue une seule fois à l’union. Les aires correspondantes sont 3 × 3 = 9 dans l’intersection et 5 × 3 = 15 dans l’union. L’IoU vaut 9/15 = 0,60."),
    frame("Éloigner la prédiction", bars("Surfaces après un décalage de trois colonnes", "cases", 21, [
      ["Cible", 12], ["Prédiction", 12], ["Commun", 3, "green"], ["Union", 21, "amber"],
    ]), "Après le déplacement, seule x3 appartient encore aux deux boîtes. Le numérateur perd six cases et le dénominateur en gagne six, puisque l’union vaut 12 + 12 − 3. Le rapport descend à 3/21 = 1/7."),
    frame("Suivre tout le déplacement", matrix("Du recouvrement parfait à la séparation", ["d = 0", "d = 1", "d = 2", "d = 3", "d = 4"], [
      ["colonnes communes", "4", "3", "2", "1", "0"], ["colonnes couvertes", "4", "5", "6", "7", "8"], ["IoU", "1", "3/5", focus("1/3"), "1/7", "0"],
    ]), "La hauteur commune s’élimine dans tous les rapports de cette coupe. Avec un seuil de 0,50, le déplacement d’une à deux colonnes fait basculer le verdict. Quand les deux rectangles se touchent seulement par le bord, leur surface commune vaut zéro."),
  ),
  "ap-detection": guide("D’une liste triée aux 101 niveaux de rappel", cite("COCO", "COCOeval.evaluateImg et accumulate, enveloppe de précision et recThrs"),
    frame("Conserver l’ordre", matrix("Une seule pomme annotée au seuil d’IoU 0,50", ["rang 1", "rang 2"], [
      ["score", "0,90", "0,40"], ["verdict", focus("vrai"), "faux"], ["objets trouvés", "1 sur 1", "1 sur 1"],
    ]), "On applique l’échantillonnage COCO à un classement fictif de deux boîtes, une seule pomme annotée et un seul seuil d’IoU de 0,50. La boîte correcte apparaît avant le faux fruit. Après la première proposition, on a retrouvé la seule pomme. Le faux positif suivant allonge la liste sans augmenter le nombre d’objets retrouvés."),
    frame("Construire l’enveloppe", matrix("Le meilleur préfixe qui atteint le rappel demandé", ["rappel 0", "rappel 0,50", "rappel 1"], [
      ["préfixe suffisant", "rang 1", "rang 1", "rang 1"], ["meilleure précision", focus("1/1"), focus("1/1"), focus("1/1")],
    ]), "À chacun des 101 rappels entre 0 et 1, le préfixe de longueur un convient et donne une précision de 1. Ajouter le faux résultat ferait baisser la précision à 1/2. L’enveloppe retient la meilleure valeur atteignable, donc l’AP vaut 1."),
    frame("Inverser le classement", matrix("Le faux fruit monte à 0,95", ["vrais cumulés", "rappel", "précision"], [
      ["rang 1 · faux", "0", "0", "0/1"], ["rang 2 · vrai", "1", "1", focus("1/2")],
    ]), "Pour atteindre un rappel positif, il faut désormais aller jusqu’au rang 2. Sa précision de 1/2 est aussi la meilleure disponible pour le rappel demandé 0. La moyenne des 101 valeurs identiques vaut donc 0,50."),
    frame("Ajouter une pomme manquée", matrix("Bon classement initial, mais deux pommes annotées", ["rappels demandés", "quantité", "précision retenue"], [
      ["accessibles", "0,00 à 0,50", focus("51"), "1"], ["inaccessibles", "0,51 à 1,00", focus("50", "amber"), "0"],
    ]), "Replacer la bonne boîte au premier rang et ajouter une deuxième pomme sans détection. Le rappel maximal devient 1/2. Les deux bornes de 0 à 0,50 incluses donnent 51 niveaux de rappel, d’où une AP de 51/101 ≈ 0,505 pour cette classe à ce seul seuil."),
  ),
  "appariement-hongrois": guide("Essayer les deux attributions et retrouver le point de bascule", cite("DETR", "§3.1, équations 1 à 3, coût global avant la perte"),
    frame("Lire les coûts", matrix("Chaque ligne doit utiliser une colonne distincte", ["pomme", "poire"], [
      ["Q1", focus("1", "amber"), "2"], ["Q2", "3", "8"],
    ]), "La case Q1–pomme coûte seulement 1. L’accepter oblige à donner la poire à Q2. Les valeurs sont des pénalités de cet exercice, et chaque objet doit recevoir exactement une des deux requêtes."),
    frame("Énumérer les solutions", matrix("Les deux solutions complètes", ["Q1 reçoit", "Q2 reçoit", "coût total"], [
      ["directe", "pomme · 1", "poire · 8", "9"], ["croisée", "poire · 2", "pomme · 3", focus("5")],
    ]), "La solution croisée paie une unité de plus sur Q1, mais en économise cinq sur Q2. Le gain net est de quatre unités. Les futures cibles sont la poire pour Q1 et la pomme pour Q2."),
    frame("Abaisser le coût de Q2", bars("Q2–poire passe de 8 à 2", "de coût", 9, [
      ["Directe avant", 9, "muted"], ["Croisée avant", 5, "muted"], ["Directe après", 3, "green"], ["Croisée après", 5, "amber"],
    ]), "Le coût croisé ignore la case Q2–poire et reste à 5. Le coût direct devient 1 + 2 = 3. Une seule case modifiée suffit à changer l’objet attribué à chacune des deux requêtes."),
    frame("Trouver l’égalité", matrix("Quel coût x pour Q2–poire ?", ["x = 3", "x = 4", "x = 5"], [
      ["directe · 1 + x", "4", focus("5"), "6"], ["croisée · 2 + 3", "5", focus("5"), "5"], ["minimum", "directe", "les deux", "croisée"],
    ]), "Le point de bascule est x = 4. À cet endroit, le coût minimal est bien défini et deux affectations l’atteignent. Le total seul ne permet alors plus de retrouver quel couple le solveur a retenu."),
  ),
  "groupes-requetes": guide("Réaliser deux affectations sur une seule pomme", cite("GTR-MATCH", "HungarianMatcher.forward, découpage des coûts par groupe et attribution par groupe"),
    frame("Poser une annotation", bars("Coûts des quatre requêtes vers la même pomme", "de coût", 4, [
      ["Q1", 4], ["Q2", 1, "green"], ["Q3", 2], ["Q4", 3],
    ]), "Le matcher de GTR peut traiter chaque groupe séparément. Pour voir la frontière de groupe, on construit quatre coûts vers une seule pomme, dans l’ordre Q1 à Q4. Dans un groupe unique, le minimum est 1. Q2 reçoit la pomme et les trois autres requêtes n’obtiennent pas de boîte à cet appel."),
    frame("Tracer la frontière", matrix("Deux problèmes d’affectation indépendants", ["premier candidat", "second candidat", "cible"], [
      ["groupe A", "Q1 · 4", focus("Q2 · 1"), "pomme"], ["groupe B", focus("Q3 · 2"), "Q4 · 3", "même pomme"],
    ]), "Diviser la liste après Q2. La cible complète est disponible dans les deux groupes. Q3 peut maintenant gagner dans B car le coût inférieur de Q2 appartient exclusivement au groupe A."),
    frame("Compter ce qui change", matrix("Une seule image et une seule annotation", ["groupes", "objets annotés", "paires positives"], [
      ["concours unique", "1", "1", "1"], ["concours séparés", "2", "1", focus("2")], ["image vide, 2 groupes", "2", "0", "0"],
    ]), "On obtient deux paires d’entraînement, Q2–pomme et Q3–pomme. Le décompte d’instances de la scène vaut toujours un. Si l’image est vide, séparer les groupes ne crée aucun couple positif."),
  ),
  "requete-objet": guide("Suivre l’adresse qui accompagne le score au décodeur", cite("GTR-DECODE", "GTRTransformer._select_topk, branche default et sélection par indice"),
    frame("Comparer les classes", matrix("Trois positions et deux scores bruts par position", ["pomme", "poire"], [
      ["gauche", focus("3"), "1"], ["centre", "0", focus("2")], ["droite", focus("1"), "0"],
    ]), "La sélection par défaut du décodeur GTR prend le maximum sur les classes avant de choisir les positions. On lui donne ici trois régions fictives, deux classes et un budget de deux places. À chaque adresse, garder la plus grande valeur de sa ligne. On obtient trois scores de position, 3 pour la gauche, 2 pour le centre et 1 pour la droite."),
    frame("Attribuer deux places", matrix("Ordre décroissant des trois maxima", ["adresse", "score", "destination"], [
      ["1re", "gauche", "3", focus("requête")], ["2e", "centre", "2", focus("requête")], ["3e", "droite", "1", "écartée"],
    ]), "Le budget de deux places fixe la coupure entre les rangs 2 et 3. Le décodeur rassemble les caractéristiques et les ancres aux adresses retenues. Il pourra ensuite affiner les hypothèses."),
    frame("Faire entrer le reflet", bars("Nouveaux maxima quand le score pomme à droite passe de 1 à 4", "de score", 4, [
      ["Droite", 4, "green"], ["Gauche", 3, "green"], ["Centre", 2, "amber"],
    ]), "La droite prend le premier rang et la gauche le deuxième. Le centre perd sa place avec exactement les mêmes scores qu’au départ. La sélection dépend donc aussi des scores des positions concurrentes."),
  ),
  "pertes-detection": guide("Isoler la pénalité produite par un déplacement de 0,1", cite("GTR-CONFIG", "GTRCriterion.weight_dict, loss_bbox et loss_giou dans gtr_x.yml"),
    frame("Placer les deux intervalles", matrix("Coupe horizontale de deux boîtes de largeur 0,5", ["bord gauche", "centre", "bord droit"], [
      ["cible", "0,20", "0,45", "0,70"], ["prédiction", "0,30", focus("0,55"), "0,80"],
    ]), "Les poids 5 pour L1 et 2 pour la perte GIoU viennent de la configuration de GTR-X. Les boîtes de cet exercice sont construites en fractions de largeur d’image. On place le premier bord en 0,20 pour pouvoir lire le décalage. Les boîtes ont la même hauteur aux mêmes ordonnées. Seul le centre horizontal diffère, de 0,10, donc la distance L1 centre–taille vaut 0,10."),
    frame("Calculer le recouvrement", matrix("Le même décalage sur deux tailles d’objet", ["largeur commune", "largeur de l’union", "IoU"], [
      ["boîtes de 0,5", "0,5 − 0,1 = 0,4", "0,5 + 0,1 = 0,6", focus("2/3")], ["boîtes de 0,2", "0,2 − 0,1 = 0,1", "0,2 + 0,1 = 0,3", focus("1/3", "amber")],
    ]), "La hauteur commune s’élimine dans les deux rapports. L’union remplit le plus petit rectangle englobant, donc la correction de GIoU vaut zéro ici. Réduire les deux largeurs augmente la fraction de l’objet perdue pour un même décalage."),
    frame("Pondérer les deux erreurs", matrix("Contributions géométriques pour une paire attribuée", ["5 × L1", "2 × (1 − GIoU)", "somme"], [
      ["largeur 0,5", "1/2", "2/3", focus("7/6 ≈ 1,167")], ["largeur 0,2", "1/2", "4/3", focus("11/6 ≈ 1,833", "amber")],
    ]), "Le terme de coordonnées ajoute 0,5 dans les deux cas. Toute la différence vient du recouvrement. Ces deux termes isolent l’effet de la taille avec les poids du critère de GTR-X. La perte d’entraînement complète contient aussi d’autres termes et des normalisations."),
  ),
  "profondeur-monoculaire": guide("Étalonner le relief avec les références de l’image", cite("GTR", "Annexe D.1.7, Ground-truth-aligned evaluation protocol, équations 10 à 12", 29),
    frame("Mesurer l’erreur brute", matrix("Trois surfaces dont l’ordre est correct", ["avant", "milieu", "fond"], [
      ["référence (m)", "1", "2", "4"], ["prédiction (m)", "2", "4", "8"], ["écart (m)", "1", "2", "4"], ["écart / référence", focus("1"), focus("1"), focus("1")],
    ]), "Pour isoler l’effet de l’alignement utilisé par GTR, on invente trois distances de référence (1, 2 et 4 m) et on double chacune dans la prédiction. Le fond est quatre mètres trop loin et l’avant un mètre trop loin. Après division par la distance de référence de chaque surface, tous les écarts valent 1. Leur moyenne AbsRel vaut 1."),
    frame("Comparer en logarithme", matrix("Logarithmes en base 2 pour lire les écarts à la main", ["avant", "milieu", "fond"], [
      ["log₂ référence", "0", "1", "2"], ["log₂ prédiction", "1", "2", "3"], ["correction à ajouter", focus("−1"), focus("−1"), focus("−1")],
    ]), "Comme chaque prédiction est deux fois trop grande, l’écart en logarithme est constant. L’ajustement affine qui aligne les trois points a une pente de 1 et une ordonnée à l’origine de −1 avec cette base."),
    frame("Revenir en mètres", matrix("Exponentier la valeur corrigée", ["avant", "milieu", "fond"], [
      ["log₂ corrigé", "0", "1", "2"], ["profondeur corrigée", "2⁰ = 1", "2¹ = 2", "2² = 4"], ["erreur relative", focus("0"), focus("0"), focus("0")],
    ]), "Soustraire 1 en log₂ revient à diviser les distances par deux. L’AbsRel après alignement vaut zéro. Ce résultat utilise les vraies profondeurs de cette image pour choisir la correction."),
    frame("Faire varier la pente", matrix("Seconde prédiction pour les mêmes trois surfaces", ["avant", "milieu", "fond"], [
      ["prédiction (m)", "1", "4", "16"], ["log₂ prédiction", "0", "2", "4"], ["après pente ½", focus("0"), focus("1"), focus("2")],
    ]), "Cette fois, les distances prédites sont les carrés des distances vraies exprimées en mètres. Une pente de ½ en log₂ corrige la déformation. Le protocole permet donc aussi de modifier les rapports entre profondeurs. La qualité métrique brute demande une lecture avant cet ajustement."),
  ),
  "parcours-gtr": guide("Compter les transitions entre le reflet A et le centre B", cite("GTR", "§2.1, Directional scanning et récurrence par tête"),
    frame("Numéroter par lignes", matrix("Rangs de visite, dans la grille d’origine", ["x0", "x1", "x2"], [
      ["y0", "1", "2", focus("3 · A")], ["y1", "4", focus("5 · B", "accent"), "6"], ["y2", "7", "8", "9"],
    ]), "Pour isoler l’ordre de balayage de GTR, on construit une grille 3 × 3 avec une mémoire scalaire qui retient la moitié à chaque visite. A est le seul patch qui écrit 1, tous les autres écrivent 0. La mémoire part de zéro. Dans cet ordre, A est lu au rang 3. À la fin de la première ligne, son écriture voyage vers le début de la suivante."),
    frame("Transporter l’indice", matrix("Mise à jour S ← S/2 + écriture", ["rang 3 · A", "rang 4", "rang 5 · B"], [
      ["ancien état", "0", "1", "1/2"], ["écriture", "1", "0", "0"], ["nouvel état", "1", "1/2", focus("1/4")],
    ]), "Pour atteindre B, le signal passe par deux rétentions successives, la première au rang 4, la seconde en B. Il vaut donc (1/2)² = 1/4 à la lecture du centre."),
    frame("Numéroter par colonnes", matrix("La scène est fixe, les rangs se déplacent", ["x0", "x1", "x2"], [
      ["y0", "1", "4", focus("7 · A")], ["y1", "2", focus("5 · B", "accent"), "8"], ["y2", "3", "6", "9"],
    ]), "La mémoire atteint maintenant B deux visites avant A. Les cinq premières écritures valent zéro. Dans ce parcours isolé, le reflet ne peut donc pas avoir contribué à B, quelle que soit la rétention choisie."),
    frame("Changer la rétention", matrix("Part de A au passage en B", ["A avant B ?", "transitions", "part en B"], [
      ["lignes · rétention ½", "oui", "2", "1/4"], ["lignes · rétention ¼", "oui", "2", focus("1/16")], ["colonnes · rétention ¼", "non", "A à venir", "0"],
    ]), "L’ordre décide d’abord si un chemin existe. S’il existe, la rétention décide combien de l’écriture subsiste. Les autres blocs du réseau et la convolution spatiale peuvent apporter un contexte supplémentaire."),
  ),
  "gla-visuelle": guide("Distinguer ce que la mémoire garde et ce qu’elle écrit", cite("GTR", "§2.1, Key-only gated recurrence, définition de l’état S"),
    frame("Légender la mémoire", matrix("État entrant réduit à deux lignes et une colonne", ["ancien état", "écriture du patch"], [
      ["ligne couleur", focus("8"), "0"], ["ligne forme", "6", focus("+2")],
    ]), "Les deux noms servent à repérer les lignes de ce calcul construit. À l’arrivée du patch, deux quantités sont disponibles pour chacune, l’ancienne valeur et un ajout. La rétention porte sur l’ancienne valeur."),
    frame("Garder puis ajouter", matrix("Rétention de moitié sur les deux lignes", ["retenu", "ajout", "nouvel état"], [
      ["couleur", "½ × 8 = 4", "0", focus("4")], ["forme", "½ × 6 = 3", "+2", focus("5")],
    ]), "Pour la forme, l’écriture arrive après l’oubli. Diviser par deux après avoir additionné 6 et 2 donnerait 4 et atténuerait par erreur le nouveau signal. L’état correct est (4, 5)."),
    frame("Changer une porte", matrix("Rétention de ¼ seulement sur la ligne couleur", ["ancien", "retenu", "nouvel état"], [
      ["couleur", "8", "2", focus("2", "amber")], ["forme", "6", "3", focus("5")],
    ]), "Une lecture de la première ligne par (1, 0) renvoie maintenant 2 avant le facteur d’échelle de la tête. Une lecture de la seconde par (0, 1) renvoie encore 5. L’oubli sélectif peut donc rester invisible à une lecture qui interroge uniquement l’autre ligne."),
  ),
  "spatial-swiglu": guide("Suivre la valeur 6 de sa case jusqu’à la porte", cite("GTR", "§2.1, Spatial SwiGLU, équation 1"),
    frame("Trouver le seul voisin lu", matrix("Noyau 3 × 3 appliqué au centre de la grille", ["gauche", "centre", "droite"], [
      ["haut", "0", "0", "0"], ["milieu", "0", "0", focus("+1")], ["bas", "0", "0", "0"],
    ]), "Dans cet exemple à un seul canal, le coefficient de droite vaut 1 et les huit autres valent zéro. La valeur de la voisine droite vaut 6. Le résultat spatial au centre vaut donc 6 quel que soit le signal de la porte."),
    frame("Réunir les branches", {
      kind: "graph", title: "Les deux chemins qui arrivent au produit du centre",
      nodes: [
        { id: "v", label: "Voisine droite · 6", column: 0, row: 0, tone: "green" },
        { id: "z", label: "Centre · z = 0", column: 0, row: 1, tone: "amber" },
        { id: "sp", label: "Valeur copiée · 6", column: 1, row: 0, tone: "green" },
        { id: "si", label: "SiLU(0) = 0", column: 1, row: 1, tone: "amber" },
        { id: "out", label: "Produit · 0", column: 2, row: 0, tone: "accent" },
      ],
      edges: [{ from: "v", to: "sp" }, { from: "z", to: "si" }, { from: "sp", to: "out" }, { from: "si", to: "out" }],
    }, "Le chemin supérieur amène la mesure de la voisine. Le chemin inférieur calcule la porte à partir du centre. Le produit vaut 6 × 0 = 0 malgré la présence d’une valeur non nulle sur le premier chemin."),
    frame("Ouvrir la porte", matrix("Seule l’entrée z de la porte change", ["sigmoïde(z)", "SiLU(z)", "sortie"], [
      ["z = 0", "1/2", "0", "0"], ["z = ln 3", "3/4", "¾ ln 3", focus("4,5 ln 3 ≈ 4,944")],
    ]), "Avec z = ln 3, la sigmoïde vaut 3/(1 + 3). La porte multiplie cette fraction par z, puis le produit spatial la multiplie par 6. La projection finale est l’identité dans cet exemple. Une voisine à −6 fournirait la valeur opposée avec cette même porte."),
  ),
  "attention-visuelle": guide("Passer des affinités aux contributions du fruit et du reflet", cite("ECVIT-CODE", "Attention.forward, scaled_dot_product_attention sur q, k et v"),
    frame("Distinguer scores et valeurs", matrix("Une requête, deux sources spatiales", ["cerise", "reflet"], [
      ["score déjà mis à l’échelle", "0", "0"], ["valeur transportée", focus("2"), focus("10")],
    ]), "Pour décomposer le calcul d’ECViT, on fixe ici deux scores d’attention à zéro et leurs valeurs à 2 et 10. Dans cette tête réduite à deux sources, on les appelle cerise et reflet. Le score décide de la part de chaque source. La valeur est le nombre que cette source apporte à la somme. Ici les deux scores sont égaux, mais les valeurs diffèrent."),
    frame("Partager le poids", matrix("Exponentier, normaliser, multiplier", ["cerise", "reflet"], [
      ["exponentielle", "1", "1"], ["part", "1/2", "1/2"], ["contribution", "½ × 2 = 1", "½ × 10 = 5"],
    ]), "Les deux exponentielles ont pour somme 2. On partage donc le poids à parts égales. La lecture finale vaut 1 + 5 = 6, et le reflet fournit cinq fois la contribution de la cerise."),
    frame("Augmenter une affinité", matrix("Seul le score de la cerise devient ln 3", ["cerise", "reflet"], [
      ["exponentielle", "3", "1"], ["part", focus("3/4"), "1/4"], ["contribution", "¾ × 2 = 1,5", "¼ × 10 = 2,5"],
    ]), "Le dénominateur commun vaut maintenant 4. La part du reflet baisse même si son score est resté à 0. La somme passe à 4 et se rapproche de la valeur de la cerise."),
    frame("Égaliser les valeurs", matrix("Si les deux sources transportent 8", ["part cerise", "part reflet", "somme"], [
      ["scores égaux", "½ × 8", "½ × 8", focus("8")], ["cerise favorisée", "¾ × 8", "¼ × 8", focus("8")],
    ]), "Toute répartition de parts totalisant un redonne 8 dans ce cas. Une sortie identique peut donc provenir de deux cartes d’attention différentes."),
  ),
  pyramide: guide("Retrouver les quatre lectures dans les deux cellules d’origine", cite("ECVIT-CODE", "ViTAdapter.forward, interpolation bilinéaire avec align_corners=False"),
    frame("Cartographier les centres", matrix("Coordonnées de lecture pour un agrandissement par deux", ["j = 0", "j = 1", "j = 2", "j = 3"], [
      ["x dans la source", "−0,25", focus("0,25"), focus("0,75"), "1,25"],
    ]), "L’adaptateur d’ECDet utilise l’interpolation bilinéaire avec align_corners=False. On en isole un axe avec deux valeurs choisies, 0 et 8, aux coordonnées 0 et 1. Pour quatre sorties, la coordonnée lue est (j + 0,5)/2 − 0,5. Les deux positions centrales tombent entre les mesures disponibles."),
    frame("Pondérer les deux mesures", matrix("Interpolation aux centres intérieurs", ["poids de 0", "poids de 8", "valeur"], [
      ["x = 0,25", "3/4", "1/4", focus("2")], ["x = 0,75", "1/4", "3/4", focus("6")],
    ]), "À un quart du chemin entre les centres, la mesure de droite apporte 8 × ¼. Aux trois quarts du chemin, elle apporte 8 × ¾. Les poids de chaque ligne totalisent un."),
    frame("Compléter les bords", bars("Profil interpolé avec prolongement des extrêmes", "unités", 8, [
      ["j = 0", 0], ["j = 1", 2], ["j = 2", 6], ["j = 3", 8, "green"],
    ]), "Les lectures en −0,25 et 1,25 reprennent la valeur du bord le plus proche. La sortie entière vaut [0, 2, 6, 8]. Quatre positions sont disponibles pour la suite, et les deux positions intermédiaires sont entièrement déterminées par les mesures d’origine."),
  ),
  "noyau-gtr": guide("Reconstruire l’état entrant du second morceau", cite("GTR", "§2.3, équation 3 et annexe E.3.1, résumés et états frontières"),
    frame("Couper la séquence", matrix("Quatre écritures, deux morceaux", ["A₁", "A₂", "B₁", "B₂"], [
      ["écriture", "8", "0", "0", "4"], ["rétention", "½", "½", "½", "½"],
    ]), "Pour suivre les états frontières utilisés par le noyau de GTR, on remplace la mémoire matricielle par un nombre et on choisit quatre écritures [8, 0, 0, 4]. L’état suit la règle S ← S/2 + écriture et part de zéro. Chaque morceau peut résumer ce qu’il fera à un état entrant s encore inconnu."),
    frame("Propager la variable s", matrix("Effet des deux visites dans chaque morceau", ["après 1 visite", "après 2 visites"], [
      ["A · écritures 8, 0", "s/2 + 8", focus("s/4 + 4")], ["B · écritures 0, 4", "s/2", focus("s/4 + 4")],
    ]), "Les deux formules finales sont identiques ici pour des raisons différentes. L’ajout de 8 dans A est divisé par deux à la visite suivante. L’ajout de 4 dans B arrive directement à la fin. Les sorties intermédiaires restent différentes."),
    frame("Raccorder les morceaux", matrix("États calculés à chaque visite", ["A₁", "A₂", "B₁", "B₂"], [
      ["avec raccord", "8", focus("4"), "2", focus("5")], ["B remis à zéro", "8", "4", "0", "4"],
    ]), "Parti de zéro, A livre 4 à la frontière. Injecter 4 dans la formule de B donne 4/4 + 4 = 5. Sauter le raccord donne 4 à la fin, car les deux rétentions auraient encore dû transporter une unité de l’ancien état."),
  ),
  "distillation-edgecrafter": guide("Chercher le compromis entre les deux couches du maître", cite("EDGE", "§3.3, Feature-alignment distillation et objectif à deux cibles"),
    frame("Projeter un patch", matrix("Même vecteur élève (1, 3), une sortie par projection", ["canal 1", "canal 2", "sortie z"], [
      ["poids (1, 0)", "1 × 1", "0 × 3", "1"], ["poids (0, 2)", "0 × 1", "2 × 3", focus("6")],
    ]), "Dans EdgeCrafter, les deux derniers blocs du maître supervisent la même projection de l’élève. On choisit ici un seul patch, deux cibles scalaires fictives (5 et 7) et un vecteur élève (1, 3). L’adaptateur de cet exercice fournit un nombre z. Ce nombre sert dans les deux comparaisons."),
    frame("Comparer aux deux cibles", matrix("Pénalités par couche pour le même z", ["(z − 5)²", "(z − 7)²", "somme"], [
      ["z = 1", "16", "36", "52"], ["z = 6", focus("1"), focus("1"), "2"],
    ]), "Pour z = 1, les écarts −4 et −6 sont tous deux importants. Pour z = 6, les écarts +1 et −1 auraient une somme nulle. Les élever au carré avant de les additionner conserve les deux erreurs."),
    frame("Tester les deux extrémités", bars("Perte cumulée autour du point médian", "de perte", 4, [
      ["z = 5", 4, "amber"], ["z = 6", 2, "green"], ["z = 7", 4, "amber"],
    ]), "Coller exactement à l’une des cibles éloigne l’autre de deux unités, soit une perte totale de 4. Le compromis z = 6 minimise la somme, égale à 2(z − 6)² + 2. Le minimum de 2 provient du désaccord des cibles dans ce patch construit."),
  ),
  "distillation-gtr": guide("Comparer les descripteurs à la même adresse", cite("GTR", "§2.2, équation 2, moyenne des distances quadratiques entre patches"),
    frame("Associer les adresses", matrix("Une dimension après projection de l’élève", ["gauche", "droite"], [
      ["maître", "1", "5"], ["élève aligné", "1", "5"], ["écart local", focus("0"), focus("0")],
    ]), "GTR compare les descripteurs des patches correspondants après projection de l’élève. On réduit la carte à deux positions avec des valeurs fixées à 1 et 5. La cible du patch gauche est donc 1. Le patch droit a sa propre cible. Les deux couples concordent, donc la perte moyenne vaut zéro."),
    frame("Retourner seulement l’élève", matrix("Les valeurs sont toutes présentes, mais permutées", ["gauche", "droite"], [
      ["maître", "1", "5"], ["élève retourné", focus("5", "amber"), focus("1", "amber")], ["élève − maître", "+4", "−4"],
    ]), "Le vecteur 5 arrive du mauvais côté. Les deux cartes ont encore la même moyenne 3. Comparer les moyennes ou sommer les écarts signés effacerait complètement l’inversion."),
    frame("Former la perte locale", matrix("Carré à chaque adresse, puis moyenne des carrés", ["gauche", "droite", "moyenne"], [
      ["élève seul retourné", "4² = 16", "(−4)² = 16", focus("16")], ["deux cartes retournées", "0² = 0", "0² = 0", focus("0")],
    ]), "La moyenne porte sur deux positions et chaque écart est élevé au carré auparavant. Retourner les deux cartes ensemble rétablit les bonnes paires, parcourues dans l’ordre inverse. Cette perte contrôle donc aussi la correspondance spatiale."),
  ),
}
