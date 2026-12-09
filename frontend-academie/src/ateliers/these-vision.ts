import { visionSources as sources } from "../content/these-vision"
import type { CaseStudy, Cell, Visual } from "./types"

const focus = (text: string): Cell => ({ text, tone: "green" })
const table = (title: string, columns: string[], rows: [string, ...Cell[]][]): Visual => ({
  kind: "matrix", title, columns, rows: rows.map(([label, ...cells]) => ({ label, cells })),
})
const stencil = (title: string, pattern: string[]): Visual => ({
  kind: "matrix", title, columns: ["x0", "x1", "x2", "x3", "x4"],
  rows: pattern.map((line, y) => ({
    label: "y" + y, cells: [...line].map(bit => bit === "1" ? focus("1") : "0"),
  })),
})

export const cases: Record<string, CaseStudy> = {
  "orientation-axiale": {
    simple: "Faire pivoter une règle de 180° échange ses deux extrémités. L’image peut alors montrer les graduations à l’envers, mais la droite qui porte le grand côté reste la même.",
    real: {
      title: "L’angle du grand côté",
      detail: "Yang et Yan comparent deux conventions de rectangle tourné. Dans celle qui utilise le grand côté, une demi-rotation suffit pour parcourir tous les axes. Leur étude de la frontière angulaire explique pourquoi une soustraction ordinaire peut exagérer l’erreur.",
      source: sources.csl,
    },
    title: "Deux règles presque parallèles", setup: "La référence vaut 179°. On change uniquement l’angle prédit, mesuré dans le même repère. Chaque angle représente une droite sans flèche.",
    states: [
      {
        label: "Passer par 0°",
        visual: table("Traverser la borne de l’intervalle", ["référence", "prédiction", "écart"], [
          ["soustraction", "179°", "1°", "178°"], ["trajet court", "179° → 180°", "0° → 1°", focus("2°")],
        ]),
        operation: "L’écart absolu vaut 178°. Suivre l’autre trajet revient à tourner d’un degré jusqu’à 180°, puis d’un degré depuis l’axe équivalent à 0°.",
        result: "Les axes sont distants de 2°. Une perte fondée directement sur 178° pénaliserait fortement deux droites presque parallèles.",
      },
      {
        label: "Approcher la verticale",
        visual: table("Comparer les deux trajets jusqu’à 91°", ["calcul", "distance"], [
          ["direct", "179 − 91", focus("88°")], ["via 180°", "(180 − 179) + 91", "92°"],
        ]),
        operation: "Placer la prédiction à 91°. Comparer le trajet direct au trajet passant par la borne, puis retenir le plus court.",
        result: "La distance axiale vaut 88°. Les deux droites sont presque perpendiculaires. Toutes deux restent proches d’un axe du repère et peuvent recevoir l’étiquette O.",
      },
    ],
    insight: "Le passage à une classe grossière fait perdre la distance exacte entre les droites. Le choix de la représentation dépend de la question posée à l’annotation.",
    challenge: { question: "Quel écart maximal peut-on observer entre deux axes sans flèche dans le plan ?", answer: "90°. Les deux trajets entre deux orientations ont une longueur totale de 180°. Le plus court atteint son maximum lorsque les deux mesurent 90°." },
    source: sources.csl,
    code: {
      title: "Calculer la distance entre deux axes", language: "Python 3",
      snippet: `def ecart_axial(a, b):
    ecart = abs((a % 180) - (b % 180))
    return min(ecart, 180 - ecart)

print([ecart_axial(179, b) for b in (1, 91, -1)])`,
      expected: "[2, 88, 0]", why: "Le modulo traite aussi les angles négatifs. −1° et 179° décrivent exactement la même droite.",
    },
  },
  "direction-hierarchique": {
    simple: "Deux groupes lisent la même vue d’un vélo. L’un donne les directions plausibles sous l’hypothèse d’un axe O, l’autre sous l’hypothèse D. Le choix du groupe intervient dans la décision finale.",
    real: {
      title: "Des prédicteurs de point de vue spécialisés",
      detail: "Dans Render for CNN, les couches de représentation sont communes aux objets, puis chaque catégorie dispose de ses propres sorties de point de vue. Seul le groupe de la catégorie annotée contribue à la perte de point de vue de l’exemple. Dans l’exercice, le critère de sélection du groupe est l’axe.",
      source: sources.render,
    },
    title: "Suivre le groupe sélectionné", setup: "Les directions possibles sont gauche–droite (LR), avant–arrière (FR) et haut–bas (UD). À l’inférence, une photo donne les scores d’axe O = 0,40 et D = 0,60. Son annotation d’entraînement aurait été O et LR.",
    states: [
      {
        label: "Axe annoté à l’entraînement",
        visual: table("Calcul de la perte de direction uniquement dans le groupe O", ["LR", "FR", "UD"], [
          ["O · annoté", focus("0,80"), "0,15", "0,05"], ["D", "0,10", "0,70", "0,20"],
        ]),
        operation: "Pour une entropie croisée par expert masqué, lire le score de la direction vraie LR dans le groupe O. La perte directionnelle vaut −ln(0,80).",
        result: "La valeur est environ 0,223. Les logits du groupe D ne reçoivent aucun gradient de cette perte pour cette photo. Les caractéristiques partagées reçoivent le gradient provenant du groupe O.",
      },
      {
        label: "Axe prédit à l’inférence",
        visual: table("Décodage de la même photo en deux décisions", ["score O", "score D", "choix"], [
          ["axe", "0,40", focus("0,60"), "D"], ["direction dans D", "—", "0,10 / 0,70 / 0,20", focus("FR")],
        ]),
        operation: "Le score d’axe de 0,60 envoie la photo au groupe D. Dans ce groupe, FR a le score maximal de 0,70.",
        result: "La sortie est (D, FR). Le passage de l’axe annoté à l’axe prédit suffit à changer la direction retenue, sans modifier les scores internes des deux experts.",
      },
    ],
    insight: "Évaluer la direction avec l’axe vrai isole l’expert. Évaluer la direction avec l’axe prédit inclut les erreurs de sélection. Les deux valeurs répondent à des questions différentes.",
    challenge: { question: "Une erreur d’axe change-t-elle nécessairement la direction ?", answer: "Elle change le groupe consulté. Si LR arrivait en tête dans les deux groupes, la direction retenue serait LR dans les deux cas." },
    source: sources.axes,
  },
  "masque-instance": {
    simple: "Une boîte autour d’un cadre recouvre le bois et son ouverture. Un masque peut garder le bois tout en laissant voir le fond au centre.",
    real: {
      title: "Des contours propres à chaque région",
      detail: "Mask R-CNN apprend un masque binaire dans chaque région positive. YOLACT assemble des cartes partagées avec des coefficients propres à chaque objet. Dans les deux cas, la sortie à comparer à l’annotation est un ensemble de pixels rattaché à une instance.",
      source: sources.mask,
    },
    title: "Mesurer le contour d’un cadre", setup: "Le cadre annoté forme la bordure d’une grille 5 × 5. Son ouverture centrale est un carré de 3 × 3. La boîte prédite est exacte dans les deux états. Chaque cellule vaut un pixel.",
    states: [
      {
        label: "Remplir toute la boîte",
        visual: stencil("Masque prédit plein, 1 pour un pixel attribué au cadre", ["11111", "11111", "11111", "11111", "11111"]),
        operation: "La référence contient 25 − 9 = 16 pixels de bois. Les 16 sont dans la prédiction pleine qui contient aussi les 9 pixels de fond.",
        result: "L’IoU du masque vaut 16/25 = 0,64. L’IoU de la boîte vaut 1.",
      },
      {
        label: "Ouvrir le centre",
        visual: stencil("Masque prédit creux, avec un coin manquant", ["01111", "10001", "10001", "10001", "11111"]),
        operation: "Retirer les neuf pixels de l’ouverture et le coin supérieur gauche. Il reste quinze pixels, tous inclus dans les seize pixels de la référence.",
        result: "L’IoU du masque atteint 15/16 = 0,9375. Les extrémités de la boîte restent aux mêmes coordonnées.",
      },
    ],
    insight: "L’ouverture appartient au fond même si elle est entièrement entourée par le cadre. Une bonne boîte autorise plusieurs contours et plusieurs scores de segmentation.",
    challenge: { question: "Quel serait le score si l’on rétablissait le coin, mais aussi un pixel au centre ?", answer: "L’intersection contiendrait les seize pixels corrects et l’union dix-sept pixels. L’IoU vaudrait 16/17, soit environ 0,941." },
    source: sources.yolact,
  },
  "points-visibles-oks": {
    simple: "Un repère peut être annoté même si une autre pièce le cache. Pour calculer une distance, l’évaluateur lit les rôles et les coordonnées annotés. Un score de confiance produit par le modèle répond à une autre question.",
    real: {
      title: "Les points comptés par COCO",
      detail: "Dans computeOks, lorsqu’une référence comporte au moins un point annoté, le masque vg > 0 dépend des annotations. Le calcul utilise les coordonnées prédites, l’aire de référence et les tolérances des rôles. YOLO-Pose utilise une expression de type OKS dans sa perte de coordonnées.",
      source: sources.coco,
    },
    title: "Le moyeu occulté compte-t-il ?", setup: "Sur un vélo fictif, la selle est annotée et localisée exactement. Le moyeu est prédit à quatre pixels de sa position de référence lorsqu’elle est annotée. Pour les deux rôles, A = 100 px² et k = 0,2, d’où 2 A k² = 8 px².",
    states: [
      {
        label: "Occulté et annoté",
        visual: table("Deux références utilisables", ["v annoté", "distance", "contribution"], [
          ["selle", "2", "0 px", "1"], ["moyeu", "1", "4 px", focus("0,135")],
        ]),
        operation: "Le moyeu avec v = 1 entre dans la moyenne. Sa contribution vaut exp(−16/8) ≈ 0,1353.",
        result: "La similarité de cette paire vaut (1 + 0,1353)/2 ≈ 0,568. La seule occultation du moyeu n’a pas supprimé son annotation.",
      },
      {
        label: "Sans annotation du moyeu",
        visual: table("Une seule référence utilisable", ["v annoté", "distance", "contribution"], [
          ["selle", "2", "0 px", focus("1")], ["moyeu", "0", "indéfinie", "exclue"],
        ]),
        operation: "Retirer l’annotation du moyeu. La moyenne porte sur le seul repère encore annoté, la selle.",
        result: "Le score passe à 1. L’amélioration apparente vient du changement de dénominateur, alors que le modèle a fourni les mêmes coordonnées.",
      },
      {
        label: "Moyeu prédit puis écarté",
        visual: table("Effet d’une moyenne conditionnée aux points retenus", ["annoté", "prédiction retenue", "contribution interne"], [
          ["selle", "oui", "oui", focus("1")], ["moyeu", "oui", "non", "exclue"],
        ]),
        operation: "Repartir des deux rôles annotés du premier état. Supposer que le moyeu prédit ne franchit pas le filtre de confiance. Appliquer maintenant la convention interne étudiée pour AKIS, qui écarte aussi ce rôle du dénominateur de la paire.",
        result: "La moyenne sur les points conservés vaut 1/1 = 1 et la couverture des rôles annotés vaut 1/2 = 50 %. L’OKS COCO calculé sur les coordonnées initiales des deux rôles valait 0,568. Le point bien placé suffit à la première valeur malgré le moyeu perdu.",
      },
    ],
    insight: "Comparer des similarités exige de préciser quels points entrent dans la moyenne. Si les cas difficiles reçoivent moins d’annotations, une moyenne élevée peut décrire surtout les rôles faciles à localiser.",
    challenge: { question: "Si le modèle baisse sa confiance sur le moyeu mais conserve ses coordonnées, que devient le premier calcul ?", answer: "La similarité de cette paire reste environ 0,568. Le masque v > 0 vient de la référence. Un éventuel filtrage de la détection entière modifierait une étape ultérieure." },
    source: sources.coco,
    code: {
      title: "Moyenner les repères annotés", language: "Python 3",
      snippet: `from math import exp

def similarite(points, aire, tolerance):
    termes = [exp(-(distance**2) / (2 * aire * tolerance**2))
              for distance, visibilite in points if visibilite > 0]
    return sum(termes) / len(termes) if termes else None

for v in [1, 0]:
    print(round(similarite([(0, 2), (4, v)], 100, 0.2), 3))`,
      expected: "0.568\n1.0", why: "Ce calcul illustratif renvoie None en l’absence de repère annoté. L’évaluateur COCO traite séparément les instances sans points annotés et leur statut pour l’accumulation.",
    },
  },
  "assignation-multitache": {
    simple: "Deux positions peuvent bien reconnaître le même arrosoir tout en le cadrant avec une précision différente. Choisir la position positive fixe l’endroit où toutes ses annotations pourront superviser la prédiction.",
    real: {
      title: "L’alignement de classe et de localisation dans TOOD",
      detail: "TOOD classe les ancres de chaque objet avec le produit du score de classe élevé à la puissance α et de l’IoU élevée à la puissance β. Ce classement détermine quelles ancres deviennent positives. Les exposants ci-dessous servent à isoler l’effet du recouvrement.",
      source: sources.tood,
    },
    title: "Changer le poids du recouvrement", setup: "Deux positions admissibles P et Q couvrent le même arrosoir annoté. On garde seulement la meilleure. P donne s = 0,90 et u = 0,50. Q donne s = 0,60 et u = 0,70. On fixe α = 1.",
    states: [
      {
        label: "IoU à la puissance 1",
        visual: table("Classement selon s × u", ["s", "u", "produit"], [
          ["position P", "0,90", "0,50", focus("0,450")], ["position Q", "0,60", "0,70", "0,420"],
        ]),
        operation: "Multiplier les deux valeurs de chaque ligne. L’avantage de P sur le score de classe compense sa boîte moins précise.",
        result: "P devient positive. La boîte, le masque et les attributs de l’arrosoir servent de cibles à P.",
      },
      {
        label: "IoU à la puissance 2",
        visual: table("Classement selon s × u²", ["s", "u²", "produit"], [
          ["position P", "0,90", "0,25", "0,225"], ["position Q", "0,60", "0,49", focus("0,294")],
        ]),
        operation: "Garder les mêmes prédictions et mettre u au carré avant de calculer le produit. La localisation plus précise de Q a davantage de poids dans le rapport entre les deux scores.",
        result: "Q devient positive pour le même objet. Aucun masque ni attribut prédit n’a participé au classement.",
      },
    ],
    insight: "Changer un exposant modifie les exemples qui fournissent un gradient, même si les fonctions de perte de chaque branche restent identiques. Une nouvelle assignation demande une évaluation pour connaître son effet sur la qualité.",
    challenge: { question: "Quel candidat choisirait-on en ne gardant que le meilleur score de classe ?", answer: "P, car 0,90 dépasse 0,60. Cette sélection écarterait toute information sur la localisation de la boîte." },
    source: sources.tood,
  },
}
