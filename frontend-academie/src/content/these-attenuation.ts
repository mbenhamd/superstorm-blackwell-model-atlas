import type { Lesson } from "../types"
import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"

const publication = { id: "ACA-THESE-ATTENUATION", at: "Figures 2 et 3 et revendication 1, coefficients relatifs à une image de référence." }
const id = "descripteur-attenuation"

export const lesson: Lesson = {
  id, chapter: "these", title: "Descripteur d’atténuation relatif",
  question: "Que prédit-on lorsqu’une même région d’image peut avoir plusieurs apparences ?",
  definition: "La régression apprend à prédire des nombres. Ici, ces nombres décrivent l’écart d’apparence d’une instance par rapport à une référence comparable. Pour définir la cible, on choisit la région observée, les caractéristiques mesurées sur cette région et la règle qui les compare aux caractéristiques de référence.",
  steps: [
    { label: "Isoler l’instance", detail: "Une boîte autour d’une pièce comprend aussi le fond. Un masque suit les pixels de la pièce. Changer de support entre l’observation et la référence peut suffire à changer la moyenne calculée.", lesson: "masque-instance" },
    { label: "Construire la cible", detail: "Pour l’exercice, chaque composante vaut caractéristique observée / caractéristique de référence, avec un dénominateur strictement positif. Une valeur de 1 représente l’égalité pour cette caractéristique. La définition et l’unité des mesures doivent rester identiques dans les deux images." },
    { label: "Mesurer l’erreur", detail: "La tête de régression prédit les deux composantes. Une erreur quadratique compte leur écart numérique à la cible. Deux vecteurs de même direction peuvent avoir des amplitudes différentes et donc une erreur non nulle." },
  ],
  example: "Dans l’exemple pédagogique, une rondelle présente une intensité moyenne de 60 et un écart-type de 12, en unités de gris. Sa référence donne 80 et 16. Les deux rapports valent 0,75. La prédiction (0,60 ; 0,60) conserve la direction du vecteur et sous-estime chacune des deux composantes de 0,15.",
  caveat: "Un rapport d’intensités calculé dans une image traitée dépend de la référence et du traitement. Pour lui attribuer une signification physique, il faudrait un protocole d’acquisition et d’étalonnage adapté. Dans le manuscrit, la régression d’atténuation a le statut de proposition méthodologique. Sa performance reste à établir sur des acquisitions appariées.",
  aliases: ["dimming vector", "objet atténué", "régression d’atténuation", "référence appariée"],
  related: ["masque-instance", "vecteur", "comparaison-appariee"], sources: [publication],
}

function measurements(title: string, reference: string[], ratio: string[]): Visual {
  return { kind: "matrix", title, columns: ["Observation", "Référence", "Rapport"],
    rows: [
      { label: "Moyenne", cells: ["60", reference[0], ratio[0]] },
      { label: "Écart-type", cells: ["12", reference[1], ratio[1]] },
    ] }
}

export const study: CaseStudy = {
  title: "Que change une erreur de référence ?", simple: "La même image reçoit une autre cible si on lui associe une autre référence. Il faut donc savoir à quelle pièce et à quelles conditions correspond la mesure de départ.",
  real: { title: "La fonction de la référence dans la demande publiée GB2639871 A", detail: "Le document décrit des coefficients visuels relatifs à ceux d’une référence et la comparaison de vecteurs. Le cas de la rondelle et ses valeurs servent ici à examiner la construction d’une cible.", source: publication },
  setup: "Exercice construit. On conserve les mêmes pixels d’une rondelle et le même masque. On calcule deux caractéristiques en niveaux de gris. Seul l’enregistrement choisi comme référence change entre les deux états.",
  states: [
    { label: "Référence de la rondelle", visual: measurements("Même pièce de référence", ["80", "16"], ["0,75", "0,75"]), operation: "La même convention de mesure donne 60 / 80 et 12 / 16. Chaque comparaison porte sur la même quantité au numérateur et au dénominateur.", result: "Ces deux rapports définissent la cible de cet exemple." },
    { label: "Fiche de référence intervertie", visual: measurements("Autre référence jointe aux mêmes pixels", ["100", "16"], ["0,60", "0,75"]), operation: "La moyenne de la mauvaise référence vaut 100. Seul le premier dénominateur change. L’écart-type de référence vaut encore 16.", result: "La composante 1 passe de 0,75 à 0,60. Ce changement provient de l’appariement. Les pixels et le modèle sont identiques." },
  ],
  insight: "Pour contrôler la cible, retrouver le couple observation–référence qui a produit chaque annotation. Un bon ajustement aux cibles enregistrées peut coexister avec une erreur systématique d’appariement.",
  challenge: { question: "Si l’écart-type de la référence vaut zéro, quelle valeur attribuer au second rapport ?", answer: "La division par zéro est indéfinie. Le protocole doit prévoir le traitement de ce cas, par exemple marquer la composante indisponible et l’exclure de cette perte. Lui attribuer automatiquement zéro créerait une valeur cible artificielle." },
  source: publication,
  code: { title: "Comparer deux composantes sans perdre leur amplitude", language: "Python 3", snippet: [
    "observed = (60, 12)", "reference = (80, 16)", "target = [x / r for x, r in zip(observed, reference)]",
    "prediction = (0.60, 0.60)", "mse = sum((p - y) ** 2 for p, y in zip(prediction, target)) / len(target)",
    "print(target)", "print(f'{mse:.4f}')",
  ].join("\n"), expected: "[0.75, 0.75]\n0.0225", why: "L’erreur quadratique moyenne sur les deux composantes vaut (0,15² + 0,15²) / 2. C’est une erreur sur un exemple synthétique à références positives." },
}

export const guide: VisualGuide = {
  title: "Du couple d’images à l’erreur de prédiction", source: publication,
  steps: [
    { label: "Apparier", visual: { kind: "graph", title: "Deux entrées déterminent une cible",
      nodes: [{ id: "o", label: "Rondelle observée", row: 0, column: 0 }, { id: "r", label: "Rondelle de référence", row: 1, column: 0 }, { id: "c", label: "Deux rapports", row: 0, column: 1 }],
      edges: [{ from: "o", to: "c", label: "numérateurs" }, { from: "r", to: "c", label: "dénominateurs" }] },
      explanation: "Les deux images doivent représenter des instances comparables. Sur chacune, on mesure la moyenne et l’écart-type dans le support choisi. L’identifiant de la référence fait donc partie de l’annotation." },
    { label: "Calculer les rapports", visual: measurements("Deux caractéristiques, deux divisions", ["80", "16"], ["0,75", "0,75"]),
      explanation: "On obtient deux résultats sans unité. Leur égalité est une propriété des chiffres choisis. Une observation dont seule la dispersion change aurait un second rapport différent." },
    { label: "Examiner la prédiction", visual: { kind: "bars", title: "Même direction, amplitude plus faible", unit: "rapport", max: 1,
      bars: [{ label: "Cible · moyenne", value: 0.75 }, { label: "Prédiction · moyenne", value: 0.60, tone: "amber" },
        { label: "Cible · écart-type", value: 0.75 }, { label: "Prédiction · écart-type", value: 0.60, tone: "amber" }] },
      explanation: "La prédiction est égale à 0,8 fois la cible. Leur similarité cosinus vaut 1, puisque les deux vecteurs non nuls ont la même direction. L’écart vertical de 0,15 sur chaque composante reste visible. Une mesure sensible à la magnitude le retient." },
  ],
}
