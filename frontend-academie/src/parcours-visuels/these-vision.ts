import { visionSources as sources } from "../content/these-vision"
import type { Cell, Tone, Visual } from "../ateliers/types"
import type { VisualGuide } from "./types"

const mark = (text: string, tone: Tone = "green"): Cell => ({ text, tone })
const table = (title: string, columns: string[], rows: [string, ...Cell[]][]): Visual => ({
  kind: "matrix", title, columns, rows: rows.map(([label, ...cells]) => ({label, cells})),
})
const step = (label: string, visual: Visual, explanation: string): VisualGuide["steps"][number] => ({
  label, visual, explanation,
})

export const guides: Record<string, VisualGuide> = {
  "orientation-axiale": {
    title: "Tracer l’axe d’une règle, puis échanger ses extrémités", source: sources.csl,
    steps: [
      step("Placer les deux repères", table("Vue de dessus de la règle sur le quadrillage", ["x = 0", "x = 1", "x = 2", "x = 3"], [
        ["y = 3", "·", "·", "·", mark("B")], ["y = 2", "·", "·", mark("╱"), "·"],
        ["y = 1", "·", mark("╱"), "·", "·"], ["y = 0", mark("A"), "·", "·", "·"],
      ]), "L’axe x va vers la droite et l’axe y vers le haut. En suivant la règle de A vers B, on avance de trois cases à droite et de trois vers le haut. Le vecteur (3, 3) fait un angle de 45° avec l’axe x."),
      step("Inverser le parcours", table("Les deux flèches sur la même règle", ["Δx", "Δy", "angle de la flèche", "angle modulo 180°"], [
        ["A → B", "+3", "+3", "45°", mark("45°")], ["B → A", "−3", "−3", "225°", mark("45°")],
      ]), "Le vecteur change de signe quand on permute A et B. En retirant un demi-tour à 225°, on retrouve 45°. Le sens de la flèche a changé et la droite tracée au premier pas est toujours la même."),
      step("Comparer trois poses", table("Même règle, trois orientations dans le repère", ["angle axial", "famille", "distance à la première pose"], [
        ["à plat horizontalement", "0°", mark("O"), "0°"], ["à la verticale de l’image", "90°", mark("O"), "90°"], ["en diagonale", "45°", mark("D", "accent"), "45°"],
      ]), "Les poses exactement horizontale et verticale appartiennent toutes deux à O. La diagonale appartient à D. Le seul label O efface une différence géométrique de 90°. Un seuil de classement précis pour une pose intermédiaire demanderait une règle d’annotation supplémentaire."),
    ],
  },
  "direction-hierarchique": {
    title: "Trois décisions possibles devant la même vue d’un vélo", source: sources.axes,
    steps: [
      step("Lire les deux experts", table("Scores normalisés pour l’axe puis pour chaque expert", ["p(axe)", "LR | axe", "FR | axe", "UD | axe"], [
        ["O", mark("0,55"), mark("0,40"), "0,37", "0,23"], ["D", "0,45", "0,05", "0,43", mark("0,52", "accent")],
      ]), "Le vélo peut être vu de côté (LR), dans la profondeur (FR) ou dans le sens haut–bas (UD). Les trois probabilités conditionnelles somment à un dans chaque ligne. La variante hiérarchique décrite dans la thèse sélectionne d’abord l’axe, puis le meilleur résultat de son expert. Elle choisit ici O, puis LR puisque 0,40 dépasse 0,37 et 0,23 dans la ligne O."),
      step("Former les six paires", table("Produits p(axe) × p(direction | axe)", ["LR", "FR", "UD"], [
        ["O × direction", "0,2200", "0,2035", "0,1265"], ["D × direction", "0,0225", "0,1935", mark("0,2340")],
      ]), "Pour la paire D et UD, le produit vaut 0,45 × 0,52 = 0,234. C’est le maximum des six cases. Si l’objectif est de trouver la paire la plus probable, on retient donc (D, UD). Le choix de l’axe seul au premier pas avait déjà écarté cette possibilité."),
      step("Additionner les axes", {
        kind: "bars", title: "Probabilité marginale de chaque direction", unit: "de probabilité", max: 1,
        bars: [
          { label: "LR", value: 0.2425, tone: "muted" }, { label: "FR", value: 0.397, tone: "green" }, { label: "UD", value: 0.3605, tone: "accent" },
        ],
      }, "Pour calculer la direction marginale, on additionne les probabilités des deux paires compatibles. FR rassemble 0,2035 + 0,1935 = 0,397 et arrive en tête. Le maximum joint et la marginalisation servent ici de comparateurs pédagogiques. Classer ces règles par qualité demanderait des prédictions et des annotations sur plusieurs instances."),
    ],
  },
  "masque-instance": {
    title: "Séparer deux tasses le long d’une ligne de quatre pixels", source: sources.yolact,
    steps: [
      step("Lire les prototypes", table("Une ligne d’image traverse les tasses de gauche à droite", ["x0", "x1", "x2", "x3"], [
        ["carte P₁", "3", "2", "1", "0"], ["carte P₂", "0", "1", "2", "3"],
      ]), "On prélève quatre valeurs dans chacune des deux cartes apprises pour cette image fictive. Aux pixels centraux, les deux cartes répondent. La grille de prototypes est commune aux deux tasses."),
      step("Assembler par tasse", table("Sommes pondérées avant la sigmoïde", ["x0", "x1", "x2", "x3"], [
        ["A · 0,8 P₁ − 0,8 P₂", "+2,4", mark("+0,8"), "−0,8", "−2,4"], ["B · −0,8 P₁ + 0,8 P₂", "−2,4", "−0,8", mark("+0,8"), "+2,4"],
      ]), "En x1, la tasse A reçoit 0,8 × 2 − 0,8 × 1 = 0,8. Pour B, les signes des coefficients sont inversés. Le même pixel reçoit donc −0,8 pour B. Une instance peut renforcer une carte et en soustraire une autre."),
      step("Appliquer le seuil", table("Scores de masque et pixels retenus au seuil de 0,5", ["x0", "x1", "x2", "x3"], [
        ["σ pour A", mark("0,917"), mark("0,690"), "0,310", "0,083"], ["σ pour B", "0,083", "0,310", mark("0,690", "accent"), mark("0,917", "accent")],
        ["masque de A", "1", "1", "0", "0"], ["masque de B", "0", "0", "1", "1"],
      ]), "On suppose ici que les boîtes couvrent ces quatre pixels. La sigmoïde est supérieure à 0,5 là où la somme est positive. Les masques se séparent au centre dans cet exemple. Chaque instance étant seuillée indépendamment, d’autres coefficients pourraient produire un recouvrement."),
      step("Déplacer une limite de boîte", table("La boîte de A commence désormais en x1", ["x0", "x1", "x2", "x3"], [
        ["dans la boîte de A", "non", "oui", "oui", "oui"], ["masque final de A", mark("0", "amber"), mark("1"), "0", "0"], ["masque final de B", "0", "0", "1", "1"],
      ]), "Le pixel x0 avait le score le plus élevé de la tasse A. Le recadrage l’exclut désormais malgré ce score. La boîte et les coefficients jouent ainsi deux rôles distincts dans la forme finale."),
    ],
  },
  "points-visibles-oks": {
    title: "Du décalage d’un moyeu à la similarité du vélo", source: sources.coco,
    steps: [
      step("Apparier les rôles", table("Coordonnées dans un dessin de vélo, en pixels", ["référence (x, y)", "prédiction (x, y)", "v"], [
        ["selle", "(12, 4)", "(12, 4)", "2"], ["moyeu avant", "(20, 10)", "(23, 14)", "1"], ["moyeu arrière", "inconnue", "(4, 9)", "0"],
      ]), "Le moyeu avant est occulté mais annoté. Ses coordonnées peuvent donc être comparées. Le moyeu arrière a une prédiction sans position de référence et reste hors de la moyenne. La selle et le moyeu avant constituent les deux termes du calcul."),
      step("Transformer les distances", table("Aire A = 625 px² et tolérance k = 0,20 pour les deux rôles", ["Δx, Δy", "d²", "exp(−d²/50)"], [
        ["selle", "0, 0", "0 px²", mark("1")], ["moyeu avant", "3, 4", "25 px²", mark("0,607")],
      ]), "La distance entre les deux positions du moyeu est de cinq pixels. Le dénominateur vaut 2 × 625 × 0,2² = 50 px². Les unités se simplifient et le moyeu apporte exp(−25/50), soit environ 0,6065."),
      step("Noter la paire", table("Décisions à deux seuils illustratifs", ["similarité", "seuil", "condition satisfaite"], [
        ["seuil bas", "0,8033", "0,75", mark("oui")], ["seuil haut", "0,8033", "0,85", mark("non", "amber")],
      ]), "L’OKS du vélo vaut (1 + 0,6065)/2 ≈ 0,8033. Ce nombre permet de tester une paire à différents seuils. Calculer une précision moyenne réclamerait encore les autres instances, les détections en excès, leurs confiances et les règles d’appariement."),
      step("Changer l’échelle de l’image", table("Agrandissement uniforme ×2 de l’image et des coordonnées", ["d du moyeu", "aire", "exposant"], [
        ["original", "5 px", "625 px²", "−25/50"], ["agrandi", "10 px", "2 500 px²", mark("−100/200")],
      ]), "Avec les mêmes tolérances, doubler les longueurs quadruple l’aire de référence et les distances au carré. Le rapport reste −0,5 pour le moyeu et la similarité du vélo vaut toujours environ 0,8033. Maintenir une erreur de cinq pixels au lieu de l’agrandir aurait donné un résultat différent."),
    ],
  },
  "assignation-multitache": {
    title: "Attribuer trois positions à deux vélos voisins", source: sources.tood,
    steps: [
      step("Classer pour chaque vélo", table("Score de classe s commun aux deux vélos, IoU u et produit s × u", ["position P", "position Q", "position R"], [
        ["s pour la classe vélo", "0,80", "0,70", "0,90"], ["u pour A", "0,90", "0,80", "0,20"], ["s × u pour A", mark("0,72"), mark("0,56"), "0,18"],
        ["u pour B", "0,70", "0,30", "0,85"], ["s × u pour B", mark("0,56", "accent"), "0,21", mark("0,765", "accent")],
      ]), "Les trois positions sont admissibles et on en présélectionne deux par vélo. Pour A, P puis Q ont les meilleurs produits. Pour B, R puis P arrivent en tête. P figure donc sur deux listes, tandis que R ne figure que sur celle de B."),
      step("Trancher le conflit", table("Une instance cible par position positive", ["cibles présélectionnées", "recouvrements à départager", "attribution"], [
        ["P", "A et B", "A = 0,90 · B = 0,70", mark("A")], ["Q", "A", "une seule cible", "A"], ["R", "B", "une seule cible", mark("B", "accent")],
      ]), "Dans cet exemple, la règle de conflit garde la boîte au plus grand recouvrement avec P. A obtient P. A dispose ainsi de deux positions positives, B d’une seule. Le nombre retenu après arbitrage peut donc être inférieur au nombre présélectionné pour un objet."),
      step("Distribuer les annotations", {
        kind: "graph", title: "Le même indice alimente les cibles de la position P",
        nodes: [
          {id: "p", label: "Position P", column: 0, row: 1}, {id: "a", label: "Indice A", column: 1, row: 1, tone: "green"},
          {id: "box", label: "Boîte A", column: 2, row: 0}, {id: "mask", label: "Masque A", column: 2, row: 1}, {id: "axis", label: "Axe A", column: 2, row: 2},
        ],
        edges: [{from: "p", to: "a"}, {from: "a", to: "box"}, {from: "a", to: "mask"}, {from: "a", to: "axis"}],
      }, "La perte de boîte à P utilise la boîte de A. La perte de masque récupère le masque de A au même indice, même si la silhouette du vélo B traverse la boîte. Si l’axe de A n’a pas été annoté, on exclut ce terme de la perte pour P. Utiliser l’axe de B introduirait une cible étrangère."),
    ],
  },
}
