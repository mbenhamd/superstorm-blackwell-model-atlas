import type { Cell, MatrixScale, Tone, Visual } from "../ateliers/types"
import type { VisualGuide } from "./types"

type Row = [string, Cell[]]

function matrix(title: string, columns: string[], rows: Row[], scale?: MatrixScale): Visual {
  return { kind: "matrix", title, columns, rows: rows.map(([label, cells]) => ({ label, cells })), scale }
}

function lanes(title: string, rows: Row[]): Visual {
  return { kind: "tokens", title, lanes: rows.map(([label, cells]) => ({ label, cells })) }
}

function bars(title: string, unit: string, min: number, max: number, entries: [string, number, Tone?][]): Visual {
  return { kind: "bars", title, unit, min, max, bars: entries.map(([label, value, tone]) => ({ label, value, tone })) }
}

function image(file: string, title: string, alt: string): Visual {
  return { kind: "image", title, file: "figures/ateliers/" + file + ".svg", alt }
}

function step(label: string, visual: Visual, explanation: string): VisualGuide["steps"][number] {
  return { label, visual, explanation }
}

const cell = (text: string, tone: Tone): Cell => ({ text, tone })
const fashion = { id: "ACA-FASHION-TEST", at: "Images et étiquettes IDX du jeu de test, indices 0 et 1" }
const torch = { id: "ACA-TORCH-QUICK", at: "Quickstart, définition de NeuralNetwork et évaluation par lots" }
const pixels = { min: 0, max: 255, label: "Intensité de l’octet" }

export const guides: Record<string, VisualGuide> = {
  scalaire: {
    title: "Que reste-t-il quand on extrait un pixel ?",
    source: fashion,
    steps: [
      step("Pointer", image("fond-scalaire-semelle", "Un point sur la bottine", "Sur la première image de test, un cadre entoure le pixel de la semelle à la ligne 20, colonne 17."),
        "L’origine de cette image est son coin supérieur gauche, numéroté (0, 0). Descendre de 20 lignes puis avancer de 17 colonnes situe la case. Ces deux nombres sont son adresse."),
      step("Agrandir", matrix("Les neuf pixels autour du point", ["x = 16", "x = 17", "x = 18"], [
        ["y = 19", ["156", "167", "190"]], ["y = 20", ["208", "255", "209"]], ["y = 21", ["8", "0", "0"]],
      ], pixels), "Le pixel central contient 255. Juste en dessous, à la même colonne, l’octet vaut 0. Le passage du clair au sombre apparaît dans le voisinage. Une lecture du centre seul livre uniquement son intensité."),
      step("Extraire", matrix("L’index et la tranche préservent des formes différentes", ["Résultat", "Axes restants"], [
        ["image[20]", ["28 intensités", "1 · colonnes"]], ["image[20][17:18]", ["[255]", "1 · longueur 1"]], ["image[20][17]", [cell("255", "green"), "0"]],
      ]), "La tranche part de 17 et s’arrête avant 18. Elle conserve une collection à un seul élément. En prenant son élément, on obtient un scalaire. Un même octet peut donc se trouver dans trois résultats de formes différentes."),
      step("Changer d’unité", lanes("Trois écritures du même point lumineux", [
        ["Image brute", ["255", "sur 255"]], ["Division par 255", ["1", "sur 1"]], ["Adresse", ["ligne 20", "colonne 17"]],
      ]), "Si l’on divise chaque octet par 255, l’adresse reste valable et le pixel central vaut 1. Une intensité intermédiaire, par exemple 208 à sa gauche, devient environ 0,816. La conversion change l’échelle de lecture."),
    ],
  },
  vecteur: {
    title: "Retrouver une orientation dans quatre intensités",
    source: fashion,
    steps: [
      step("Prélever une ligne", image("fond-vecteur-direct", "Quatre voisins de la semelle", "Sur la ligne 20 de la bottine, les colonnes 14 à 17 donnent, de gauche à droite, 195, 209, 208 et 255."),
        "Chaque position du vecteur hérite d’une colonne de l’image. Dans cet ordre, la première coordonnée décrit le côté gauche de la bande et la quatrième son côté droit."),
      step("Comparer les voisins", bars("Différence entre le pixel d’arrivée et celui de départ", "niveaux", -50, 50, [
        ["14 → 15", 14], ["15 → 16", -1, "amber"], ["16 → 17", 47, "green"],
      ]), "De 195 à 209, l’intensité augmente de 14. Puis elle diminue de 1 avant de remonter de 47. Le contraste entre extrémités, +60, cache donc une petite baisse au milieu."),
      step("Refaire le trajet en sens inverse", lanes("Les mêmes trois déplacements, parcourus de droite à gauche", [
        ["Colonnes visitées", ["17", "16", "15", "14"]], ["Intensités", ["255", "208", "209", "195"]], ["Écart au précédent", ["départ", "−47", "+1", "−14"]],
      ]), "Chaque paire de voisins apparaît en sens opposé. Ses deux termes changent de place dans la soustraction. La somme des différences devient −47 + 1 − 14 = −60."),
      step("Choisir ce que l’on conserve", matrix("Trois résumés de la même bande", ["Gauche → droite", "Droite → gauche"], [
        ["Somme des intensités", ["867", "867"]], ["Somme des différences", ["+60", "−60"]], ["Somme des écarts absolus", ["62", "62"]],
      ]), "La dernière ligne additionne 14, 1 et 47. Elle mesure la variation le long du trajet, même si deux changements se compensent. Pour connaître aussi l’orientation générale, il faut garder le signe du contraste."),
    ],
  },
  matrice: {
    title: "Suivre un pixel dans deux lignes de poids",
    source: torch,
    steps: [
      step("Aligner les colonnes", matrix("Un capteur par colonne, un calcul par ligne", ["Pixel gauche", "Pixel droit"], [
        ["Entrée construite", ["40", "160"]], ["Poids du contraste", ["−1", "+1"]], ["Poids de la moyenne", ["½", "½"]],
      ]), "L’entrée sert aux deux lignes. La première retire une unité de contraste pour chaque unité à gauche et en ajoute une pour chaque unité à droite. Les deux coefficients de la seconde ligne traitent les côtés à égalité."),
      step("Suivre le pixel gauche", bars("Contributions apportées par la colonne gauche", "points", -160, 160, [
        ["Au contraste", -40, "amber"], ["À la moyenne", 20],
      ]), "En suivant seulement la première colonne, 40 devient −40 dans la première sortie et +20 dans la deuxième. La colonne entière indique comment une composante d’entrée se distribue entre les sorties."),
      step("Ajouter le pixel droit", matrix("Accumulation des contributions", ["Gauche", "Droite", "Sortie"], [
        ["Contraste", ["−40", "+160", cell("120", "green")]], ["Moyenne", ["20", "80", cell("100", "green")]],
      ]), "La colonne droite ajoute [160, 80] au résultat partiel [−40, 20]. La somme le long de chaque ligne donne [120, 100]. Lire par colonnes permet de suivre une entrée, lire par lignes permet de reconstruire une sortie."),
      step("Éclairer les deux pixels", lanes("Augmenter chaque intensité de dix unités", [
        ["Entrée initiale", ["40", "160"]], ["Entrée éclaircie", ["50", "170"]], ["Sortie initiale", ["contraste 120", "moyenne 100"]], ["Nouvelle sortie", ["contraste 120", "moyenne 110"]],
      ]), "Dans la première ligne, les contributions supplémentaires −10 et +10 s’annulent. Dans la seconde, +5 et +5 s’ajoutent. Les sommes de poids, respectivement 0 et 1, prédisent la réaction à un décalage uniforme."),
    ],
  },
  tenseur: {
    title: "Quelle image, quelle ligne, quelle colonne ?",
    source: fashion,
    steps: [
      step("Choisir la photo", image("fond-tenseur-bottine", "Image 0 de la pile, une bottine", "Le point orange sur la première image Fashion-MNIST désigne la ligne 14 et la colonne 13."),
        "Dans X de forme [2, 28, 28], un premier indice sélectionne une image entière. X[0] laisse encore 28 choix de ligne et, dans chacune, 28 choix de colonne."),
      step("Garder le point", image("fond-tenseur-pull", "Image 1 de la pile, un pull", "Le cadre garde les coordonnées 14 et 13, cette fois sur le pull."),
        "La même adresse spatiale traverse maintenant le corps du pull. Elle donnait 136 sur la bottine et donne 236 ici. Changer l’indice d’image permet de comparer ces deux observations au même emplacement."),
      step("Lire à travers la pile", matrix("Choisir les indices fixes et l’axe qui varie", ["Image 0", "Image 1"], [
        ["X[:, 14, 13]", [cell("136", "accent"), cell("236", "green")]], ["X[:, 13, 14]", ["139", "230"]],
      ]), "Dans cette notation de tenseur, les deux-points gardent toutes les images. La première ligne renvoie deux scalaires rassemblés en vecteur. Inverser les indices spatiaux donne encore deux éléments, mais pointe un autre voisin sur chaque vêtement."),
      step("Insérer le canal", lanes("Adresses du pixel du pull avant et après ajout d’un axe", [
        ["Image grise empilée", ["image 1", "ligne 14", "colonne 13"]], ["Un canal explicite", ["image 1", "canal 0", "ligne 14", "colonne 13"]],
      ]), "Ajouter un axe de canal de longueur 1 change la forme en [2, 1, 28, 28]. Tant qu’on conserve les octets, ces deux adresses lisent 236. La multiplication des longueurs d’axes donne encore 1 568 valeurs."),
    ],
  },
  axes: {
    title: "Prédire quelles sommes changeront avant de toucher au pixel",
    source: fashion,
    steps: [
      step("Isoler six pixels", matrix("Bottine, image 0 du jeu de test", ["x = 12", "x = 13", "x = 14"], [
        ["y = 14", ["98", "136", "110"]], ["y = 15", ["117", "99", "111"]],
      ], pixels), "Le numéro de ligne augmente en descendant, celui de colonne en allant à droite. Suivre la colonne 13 fait rencontrer 136 puis 99. Suivre la ligne 14 fait rencontrer 98, 136 puis 110."),
      step("Descendre les colonnes", bars("Somme sur les deux lignes, à colonne fixe", "niveaux", 0, 250, [
        ["x = 12", 215], ["x = 13", 235, "green"], ["x = 14", 221],
      ]), "La barre centrale additionne 136 et 99. La hauteur du rectangle, de longueur 2, disparaît de la forme de sortie. Il reste trois valeurs indexées par x."),
      step("Traverser les lignes", bars("Somme sur les trois colonnes, à ligne fixe", "niveaux", 0, 360, [
        ["y = 14", 344, "green"], ["y = 15", 327],
      ]), "La première barre assemble maintenant 98 + 136 + 110. Les deux barres représentent deux lignes et totalisent 671, comme les trois barres de l’étape précédente."),
      step("Modifier un seul pixel", matrix("Simulation, 136 devient 146 à la ligne 14 et colonne 13", ["Avant", "Après", "Écart"], [
        ["Somme de la ligne 14", ["344", "354", "+10"]], ["Somme de la colonne 13", ["235", "245", "+10"]], ["Somme du rectangle", ["671", "681", "+10"]],
      ]), "Le pixel appartient à une ligne et à une colonne. Il change un seul total dans chacune des deux lectures du rectangle. Ajouter les deux écarts compterait la modification deux fois. Les autres lignes et colonnes gardent leurs sommes."),
    ],
  },
  lot: {
    title: "Changer les groupes en gardant les trois mêmes prédictions",
    source: torch,
    steps: [
      step("Comparer image par image", lanes("Trois décisions construites", [
        ["Article", ["A", "B", "C"]], ["Vérité", ["pull", "bottine", "sac"]], ["Prédiction", ["pull", "bottine", "pull"]],
        ["Accord", [cell("1", "green"), cell("1", "green"), cell("0", "red")]],
      ]), "L’égalité entre l’étiquette et la prédiction donne un indicateur par article. Les trois nombres 1, 1, 0 suffisent pour calculer l’exactitude. Le découpage arrive ensuite."),
      step("Former deux lots", matrix("Premier découpage", ["Articles", "Accords", "Exactitude"], [
        ["Premier lot", ["A et B", "2 sur 2", "100 %"]], ["Dernier lot", ["C", "0 sur 1", "0 %"]],
      ]), "Si l’on divise la somme des deux pourcentages par deux, on obtient 50 %. Cela donne à l’article C la moitié du poids total, tandis que A et B se partagent l’autre moitié."),
      step("Déplacer la frontière", matrix("Deuxième découpage des mêmes décisions", ["Articles", "Accords", "Exactitude"], [
        ["Premier lot", ["A", "1 sur 1", "100 %"]], ["Dernier lot", ["B et C", "1 sur 2", "50 %"]],
      ]), "Avec ce découpage, la moyenne des scores de lots devient 75 %. Aucune image n’a changé de décision. Seul l’article qui compte pour la moitié de cette moyenne a changé."),
      step("Conserver les comptes", lanes("Accumulation sur les deux découpages", [
        ["Accords", ["2 + 0 = 2", "1 + 1 = 2"]], ["Articles", ["2 + 1 = 3", "1 + 2 = 3"]], ["Exactitude globale", ["2/3", "2/3"]],
      ]), "Pour donner le même poids à chaque image, on additionne les numérateurs et les dénominateurs avant de diviser. Cette méthode utilise aussi la taille réelle d’un dernier lot incomplet."),
    ],
  },
  poids: {
    title: "Localiser l’effet d’un changement de coefficient",
    source: torch,
    steps: [
      step("Fixer les entrées", lanes("Deux caractéristiques d’une silhouette construite", [
        ["Caractéristique", ["bord vertical v", "bord horizontal h"]], ["Intensité", ["3", "2"]], ["Poids initial", ["+1", "−1"]],
      ]), "On choisit le score w × v − h. Le signe du premier coefficient donne, pour w positif, une contribution croissante avec v. Le coefficient de h est fixé à −1 et retire deux points sur cette silhouette."),
      step("Isoler la contribution", matrix("Seul w passe de 1 à 2", ["w = 1", "w = 2", "Variation"], [
        ["Terme vertical", ["3", "6", "+3"]], ["Terme horizontal", ["−2", "−2", "0"]], ["Score", ["1", "4", cell("+3", "green")]],
      ]), "Le coefficient double seulement le terme qui lui est relié. La différence des scores vaut (2 − 1) × 3. Avec le seuil de décision fixé à 3, cette variation fait passer la silhouette du dessous au-dessus du seuil."),
      step("Garder ce réglage sur trois entrées", bars("Variation du score quand w passe de 1 à 2", "points", -3, 3, [
        ["v = −3", -3, "amber"], ["v = 0", 0], ["v = +3", 3, "green"],
      ]), "Prenons désormais un contraste vertical signé, avec h encore égal à 2. Un bord dans l’autre sens donne v = −3 et le score descend. Un contraste nul annule entièrement l’effet du réglage. Le coefficient est partagé, sa contribution dépend de l’entrée."),
    ],
  },
  biais: {
    title: "Trouver l’entrée exacte où une unité s’ouvre",
    source: { id: "ACA-LNG-ATTN", page: 5, at: "§3.3, équation 2, biais avant l’activation" },
    steps: [
      step("Observer la pente", bars("Score du capteur construit avant tout décalage", "points", 0, 4, [
        ["x = 0", 0], ["x = 1", 2], ["x = 2", 4],
      ]), "Le capteur calcule z = 2x. Entre deux entrées espacées d’une unité, le score monte de deux points. À x = 0, la multiplication donne zéro."),
      step("Ajouter une constante", matrix("Même produit, puis ajout du biais −2", ["x = 0", "x = 1", "x = 2"], [
        ["2x", ["0", "2", "4"]], ["2x − 2", ["−2", "0", "2"]], ["Décalage", ["−2", "−2", "−2"]],
      ]), "Le score à entrée nulle dévoile immédiatement le biais. Chaque colonne descend de la même quantité. Entre les colonnes voisines, le score continue de monter de deux points."),
      step("Franchir la frontière", lanes("Zoom autour de l’entrée qui annule 2x − 2", [
        ["Entrée", ["0,9", "1", "1,1"]], ["Score", ["−0,2", "0", "+0,2"]], ["Unité active si z > 0", [cell("non", "muted"), cell("non", "muted"), cell("oui", "green")]],
      ]), "Résoudre 2x − 2 = 0 place la frontière à x = 1. Avec le test strict choisi ici, l’unité s’active dès qu’on dépasse 1. Doubler le coefficient de x et garder b = −2 déplacerait cette frontière à 0,5."),
    ],
  },
  "projection-affine": {
    title: "Suivre une entrée jusque dans deux neurones différents",
    source: torch,
    steps: [
      step("Lire les lignes", matrix("Une ligne de paramètres par sortie", ["Poids de x₁", "Poids de x₂", "Biais"], [
        ["Score 1", ["1", "−1", "+1"]], ["Score 2", ["2", "1", "−2"]],
      ]), "Notre entrée construite vaut [2, 1]. Les deux neurones reçoivent ces deux valeurs. Pour comprendre pourquoi ils répondent différemment, lis les paramètres horizontalement. Chaque ligne donne une règle distincte."),
      step("Construire le premier score", image("pas-projection", "La première sortie en détail", "Les deux produits 2 et −1 donnent 1. Le biais de +1 porte le score à 2."), "Le premier neurone mesure une différence. Si les deux caractéristiques prennent chacune une unité de plus, leurs effets +1 et −1 s’annulent dans cette sortie."),
      step("Perturber les deux entrées", matrix("Faire passer l’entrée [2, 1] à [3, 2]", ["Avant", "Après", "Écart"], [
        ["Score 1", ["2 − 1 + 1 = 2", "3 − 2 + 1 = 2", "0"]], ["Score 2", ["4 + 1 − 2 = 3", "6 + 2 − 2 = 6", "+3"]],
      ]), "Le second neurone ajoute deux fois la première caractéristique et une fois la seconde. La même perturbation ajoute donc trois unités à son score. Le biais compte dans chacun des deux scores mais disparaît quand on calcule leur différence."),
    ],
  },
  "produit-scalaire": {
    title: "Trouver l’endroit exact où deux passages échangent leur rang",
    steps: [
      step("Décomposer les votes", matrix("Question [2, 1] et passages de coordonnées A = [3, 1], B = [1, 3]", ["Premier produit", "Second produit", "Somme"], [
        ["A", ["2 × 3", "1 × 1", "7"]], ["B", ["2 × 1", "1 × 3", "5"]],
      ]), "Le même premier coefficient de la question multiplie la première coordonnée de chaque passage. Le second fait de même sur la seconde coordonnée. Ces deux contributions expliquent séparément les deux points d’avance de A."),
      step("Chercher l’égalité", lanes("Faire varier seulement la seconde coordonnée de la question", [
        ["Question", ["[2, 1]", "[2, 2]", "[2, 3]"]], ["Score de A", ["7", "8", "9"]], ["Score de B", ["5", "8", "11"]],
      ]), "À chaque unité ajoutée à la question, le score de A augmente de 1 et celui de B de 3. B rattrape deux points par unité. Avec [2, 2] le score seul laisse les passages à égalité."),
      step("Prédire le classement", bars("Écart signé A moins B pour trois questions", "points", -2, 2, [["[2, 1]", 2], ["[2, 2]", 0], ["[2, 3]", -2]]), "Pour une question [u, v], l’avance vaut (3u + v) − (u + 3v) = 2(u − v). Elle change de signe quand v dépasse u. L’exemple isole le mécanisme de classement d’un index fixe à deux passages."),
    ],
  },
  "somme-ponderee": {
    title: "Déplacer une part de poids entre deux thermomètres",
    steps: [
      step("Distribuer dix parts", lanes("Chaque case représente un dixième du poids total", [
        ["À égalité", ["A","A","A","A","A","B","B","B","B","B"]],
        ["Après transfert", ["A","A","A","A","A","A","A","A","A","B"]],
      ]), "A indique 10 °C et B 30 °C. Dans cette moyenne construite, une case A apporte un dixième de 10, donc 1 °C au total. Une case B apporte 3 °C. Quatre cases changent de lecture."),
      step("Compter chaque remplacement", matrix("Réaffecter quatre dixièmes", ["Avant", "Après", "Différence"], [
        ["Contribution A", ["5 °C", "9 °C", "+4 °C"]], ["Contribution B", ["15 °C", "3 °C", "−12 °C"]], ["Somme", ["20 °C", "12 °C", "−8 °C"]],
      ]), "Remplacer une case B par une case A retire 3 et ajoute 1. Quatre remplacements retirent donc 8 °C. C’est aussi 0,4 × (10 − 30). On peut calculer l’effet du transfert sans refaire toute la somme."),
      step("Situer la sortie", image("pas-melange", "Les deux moyennes sur la même règle graduée", "Le point bleu passe de 20 à 12 sur deux règles identiques allant de 10 à 30 degrés."), "Tant que les poids sont positifs ou nuls et totalisent 1, le point reste entre les deux mesures. Si B indiquait aussi 10, transférer des parts ne déplacerait plus le point. Un poids élevé renseigne sur la contribution utilisée par le calcul."),
    ],
  },
  softmax: {
    title: "Suivre le dénominateur quand un seul score change",
    steps: [
      step("Transformer un écart en rapport", lanes("Exemple avec trois boissons", [
        ["Boisson", ["thé", "café", "eau"]], ["Score", ["ln 2", "0", "0"]], ["Poids exponentiel", ["2", "1", "1"]],
      ]), "Chaque exponentielle est positive. Une différence de ln 2 entre deux scores devient un rapport de 2 entre leurs poids. À cette étape, le poids du thé vaut deux unités et le total en vaut quatre."),
      step("Partager la masse", bars("Probabilité après division par le total 4", "%", 0, 100, [["Thé", 50], ["Café", 25], ["Eau", 25]]), "Le même dénominateur intervient trois fois. Par rapport à trois scores nuls, le café passe d’un tiers à un quart alors que son score propre est resté nul. Augmenter la part du thé réduit la part disponible pour les deux autres."),
      step("Décaler tous les scores", matrix("Ajouter ln 3 partout", ["Thé", "Café", "Eau"], [
        ["Poids avant", ["2", "1", "1"]], ["Poids après", ["6", "3", "3"]], ["Part après", ["6/12", "3/12", "3/12"]],
      ]), "Ajouter la même constante multiplie tous les poids par le même facteur. Ce facteur apparaît aussi dans leur somme et se simplifie. Soustraire le maximum avant de calculer les exponentielles utilise cette propriété pour limiter les débordements numériques."),
    ],
  },
  activation: {
    title: "Reconstruire la force d’un bord en suivant ses deux signes",
    steps: [
      step("Orienter le bord", lanes("Deux profils fictifs de même contraste absolu", [
        ["Gauche → droite", ["10 → 13", "13 → 10"]], ["Droite moins gauche", ["+3", "−3"]],
      ]), "Les pixels du premier profil deviennent plus clairs vers la droite. Inverser les deux valeurs change le signe de x. Une unité qui reçoit uniquement la valeur positive de x perd le deuxième sens du bord."),
      step("Ouvrir la bonne branche", image("pas-activation", "Quelle unité fournit la hauteur ?", "À gauche de zéro, B = max(0, −x) monte jusqu’à 3 pour x = −3. À droite, A = max(0, x) monte jusqu’à 3 pour x = +3."), "La branche bleue reçoit x et la branche ocre reçoit son opposé. ReLU renvoie zéro sur une entrée négative. À x = −3, c’est donc B qui renvoie 3. À zéro, les deux sorties valent zéro."),
      step("Choisir la sortie", matrix("Deux combinaisons des mêmes activations", ["A", "B", "A + B", "A − B"], [
        ["x = +3", ["3","0","3","+3"]], ["x = −3", ["0","3","3","−3"]],
      ]), "L’addition garde la force du bord dans les deux orientations. La soustraction retrouve le sens initial. Une couche suivante peut privilégier l’une de ces propriétés en choisissant les coefficients appliqués à A et B."),
    ],
  },
  normalisation: {
    title: "Voir ce que LayerNorm conserve lorsque les valeurs se déplacent",
    steps: [
      step("Centrer un token", bars("Token [2, 6] après soustraction de sa moyenne 4", "unités", -3, 3, [["Caractéristique 1", -2], ["Caractéristique 2", 2]]), "Les deux nombres appartiennent au même token. Leur moyenne 4 sert de référence aux deux coordonnées. Ajouter 10 à chacune déplace la moyenne à 14, mais redonne exactement les écarts −2 et +2."),
      step("Calculer la dispersion", lanes("Opérations pour ce token uniquement", [
        ["Carrés des écarts", ["4","4"]], ["Variance moyenne", ["4"]], ["Écart-type", ["2"]], ["Écarts divisés par 2", ["−1","+1"]],
      ]), "Avec gain 1, biais 0 et ε nul dans ce calcul à variance positive, les entrées [2, 6] et [12, 16] donnent donc la même paire. Prendre la moyenne sur plusieurs tokens mélangerait des exemples différents."),
      step("Tester le cas uniforme", matrix("Les deux caractéristiques valent maintenant 4", ["Valeur"], [
        ["Moyenne", ["4"]], ["Écarts", ["0 et 0"]], ["Variance", ["0"]], ["Avec ε positif", ["0 / √ε = 0"]],
      ]), "Une fois les valeurs centrées, elles sont toutes nulles. Avec ε = 0 on tenterait de diviser zéro par zéro. Ajouter un ε positif rend la division définie. Avec un biais appris, la sortie à ce stade prend la valeur de ce biais."),
    ],
  },
  residuel: {
    title: "Repérer par quel chemin chaque canal arrive à l’addition",
    steps: [
      step("Conserver une copie", lanes("Une entrée alimente deux chemins", [
        ["Entrée x", ["4","1"]], ["Chemin direct", ["4","1"]], ["Branche calculée F(x)", ["−1","+2"]],
      ]), "Dans cet exemple construit, on connaît la correction renvoyée par la branche. Le chemin direct transporte les deux valeurs d’origine jusqu’à la jonction. Le signe négatif de la première correction demandera un retrait."),
      step("Assembler par position", matrix("Addition avant toute normalisation", ["Direct", "Correction", "Sortie"], [
        ["Canal 1", ["4","−1","3"]], ["Canal 2", ["1","+2","3"]],
      ]), "Il faut associer la correction −1 à la première coordonnée et +2 à la seconde. Les deux sorties valent 3 pour des raisons différentes. Un total global de 6 ne permet pas de retrouver ces chemins."),
      step("Couper la correction", bars("Écart entre la sortie modifiée et la sortie avec F(x) = 0", "unités", -2, 2, [["Canal 1", -1], ["Canal 2", 2]]), "Avec une correction nulle, la jonction transmet [4, 1]. Soustraire cette référence de [3, 3] restitue ici la branche. Dans le Transformer du papier, une normalisation suit cette jonction. Il faut relever les deux valeurs avant cette opération pour faire cette soustraction."),
    ],
  },
  "article-speculative-decoding": {
    title: "D’où sort le token de remplacement après un rejet ?",
    source: { id: "AC-SPEC-DECODE", page: 2, at: "§2.3 et algorithme 1, loi corrigée après un rejet" },
    steps: [
      step("Comparer les distributions", image("pas-residu-prob", "Un brouillon propose trop souvent A", "Le brouillon met 0,8 sur A et 0,2 sur B. La cible veut 0,5 pour chacun. Il manque 0,3 de masse à B."),
        "Prenons un vocabulaire fictif de deux tokens. Sur un grand nombre de propositions au même préfixe, q en enverrait environ 80 % vers A. Il faut en garder assez pour atteindre les 50 % voulus par la cible, puis réaffecter la masse excédentaire."),
      step("Filtrer une proposition", matrix("Une probabilité de garder par token proposé", ["q", "p", "min(1, p/q)"], [
        ["A", ["0,8","0,5","0,625"]], ["B", ["0,2","0,5","1"]],
      ]), "Pour A, un tirage uniforme de 0,60 conduit à garder la proposition et un tirage de 0,70 à la rejeter. Pour B, toutes les propositions passent. La masse des A conservés vaut 0,8 × 0,625 = 0,5."),
      step("Remplir le déficit", matrix("Masse émise à la fin de ce tirage", ["Gardée", "Réaffectée", "Totale"], [
        ["A", ["0,50","0","0,50"]], ["B", ["0,20","0,30","0,50"]],
      ]), "Le rejet arrive avec probabilité 0,30. La partie positive de p − q vaut [0, 0,30]. Une fois normalisée, elle donne B avec probabilité 1. Tirer de nouveau dans p après le rejet ajouterait 0,15 de masse à A et porterait sa fréquence à 0,65."),
    ],
  },
  "article-eagle": {
    title: "Pourquoi donner au brouillon le token qui vient d’être tiré ?",
    source: { id: "AC-EAGLE", page: 4, at: "§3, figures 5 et 6, prédiction de caractéristiques conditionnée par le token décalé" },
    steps: [
      step("Suivre l’ordre d’arrivée", lanes("Un exemple construit sur une seule coordonnée cachée", [
        ["Ce qui est connu", ["état fₜ", "token t+1 tiré"]], ["Ce qu’on cherche ensuite", ["état fₜ₊₁"]],
      ]), "L’état actuel donne des scores pour le prochain token. Un tirage dans ces scores peut produire « thé » ou « lait ». Quand le brouillon tente de prévoir le prochain état caché, le token retenu pour cette branche est déjà connu."),
      step("Masquer ce token", matrix("Deux suites équiprobables paraissent identiques au prédicteur", ["État demandé", "Prédiction z = 0", "Erreur carrée"], [
        ["Après « thé »", ["+2","0","4"]], ["Après « lait »", ["−2","0","4"]],
      ]), "Avec la même entrée il faut produire le même z. Déplacer z à +1 réduit la première erreur à 1 mais porte la seconde à 9, soit 5 en moyenne. En général la moyenne vaut z² + 4. Aucune valeur unique ne la fait descendre sous 4 dans ce jouet."),
      step("Révéler la branche choisie", lanes("Deux entrées deviennent distinguables", [
        ["Entrée du brouillon", ["fₜ et « thé »","fₜ et « lait »"]], ["Sortie possible du jouet", ["+2","−2"]], ["Erreur carrée", ["0","0"]],
      ]), "Le token levait toute l’ambiguïté dans notre table à deux issues. C’est la motivation du décalage d’un token dans EAGLE. Le modèle réel apprend une prédiction vectorielle avec ses propres pertes et la cible doit encore vérifier les propositions."),
    ],
  },
  "article-dflash": {
    title: "Pourquoi une erreur précoce prive le brouillon de plusieurs tokens",
    source: { id: "AC-DFLASH", page: 5, at: "§4.2, pondération de la perte en fonction de la position, équation 4" },
    steps: [
      step("Proposer un bloc", lanes("Un seul bloc construit après le token d’ancrage", [
        ["Entrée du bloc", ["ancre","masque","masque","masque"]], ["Propositions parallèles", ["—","du","thé","chaud"]],
      ]), "Les trois candidats sortent d’un passage du brouillon. Une position de masque représente un mot à compléter. Le vérificateur doit maintenant déterminer combien de candidats consécutifs peuvent être ajoutés au préfixe courant."),
      step("Localiser le premier désaccord", image("pas-dflash-prefixe", "Trois issues d’une vérification gloutonne", "Avec accord total les trois candidats sont gardés. Si le premier diffère, les deux derniers sont écartés même s’ils ressemblent à une suite plausible."), "Supposons que la cible choisisse « un » en premier. Les scores qu’elle avait produits plus loin dans cette vérification supposaient « du » au début. On reprend donc après le préfixe corrigé. Si le désaccord ne survient qu’à « chaud », les deux premiers candidats restent utilisables."),
      step("Relier le rejet à l’entraînement", bars("Poids construits exp(−(k−1)/2)", "poids", 0, 1, [["Rang 1",1],["Rang 2",Math.exp(-0.5)],["Rang 3",Math.exp(-1)]]), "Avec cette décroissance choisie pour l’exercice, une unité de perte au rang 1 pèse environ 2,72 fois autant qu’au rang 3. Ces coefficients pondèrent le signal d’apprentissage. Pendant le décodage, c’est la vérification effective qui décide si les tokens entrent dans la réponse."),
    ],
  },
  "article-dspark": {
    title: "Deux requêtes se disputent la dernière place de vérification",
    source: { id: "AC-DSPARK", page: 17, at: "§5.2, service asynchrone et réservation historique de la capacité ; algorithme 1 p. 8" },
    steps: [
      step("Passer du rang au préfixe", matrix("Deux requêtes et deux positions par requête", ["Confiance si le précédent passe", "Survie du préfixe"], [
        ["A₁", ["0,90","0,90"]], ["A₂", ["0,80","0,90 × 0,80 = 0,72"]], ["B₁", ["0,70","0,70"]], ["B₂", ["0,50","0,70 × 0,50 = 0,35"]],
      ]), "Le deuxième candidat d’une requête n’apporte un token que si son premier passe aussi. À capacité égale, A₂ a ici une survie légèrement supérieure à B₁. Un classement sur les seules confiances conditionnelles déformerait ce que chaque place peut rapporter."),
      step("Évaluer le prix d’une place", matrix("Profil de vitesse fictif pour les scores actuels", ["Tokens attendus par pas", "Pas/s", "Tokens/s"], [
        ["2 candidats", ["3,62","80","289,6"]], ["3 candidats", ["4,32","75","324"]], ["4 candidats", ["4,67","60","280,2"]],
      ]), "Deux positions de base émettent déjà deux tokens par pas. Avec A₁ et A₂, on espère 2 + 0,90 + 0,72. Le troisième candidat ralentit le pas mais augmente assez sa production pour gagner au total. Le quatrième ralentit trop le lot."),
      step("Réserver puis attribuer", image("pas-dspark", "L’optimum historique et l’optimum actuel diffèrent", "Le profil ancien atteint 289,6 tokens/s avec deux candidats. Le profil actuel atteint 324 tokens/s avec trois."), "Dans l’exemple historique, B₁ ne survit qu’avec probabilité 0,10, B₂ avec 0,05. Le meilleur budget deux pas plus tôt était donc deux places. Le service décrit au §5.2 réserve cette capacité, puis attribue les places à A₁ et A₂ avec les scores d’aujourd’hui. Les courbes illustrent la décision et les unités avec des données construites."),
    ],
  },
}
