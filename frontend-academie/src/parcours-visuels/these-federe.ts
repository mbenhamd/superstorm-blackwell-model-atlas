import { bars, mark, matrix, time, tokens } from "../ateliers/language-format"
import type { Visual } from "../ateliers/types"
import { publications } from "../content/these-federe"
import type { VisualGuide } from "./types"

const step = (label: string, visual: Visual, explanation: string) => ({ label, visual, explanation })

export const guides: Record<string, VisualGuide> = {
  fedavg: {
    title: "Suivre un poids du serveur jusqu’à sa validation",
    source: publications.fedavg,
    steps: [
      step("Distribuer le poids 4", {
        kind: "graph", title: "Deux copies indépendantes du même état au début du tour",
        nodes: [
          { id: "s", label: "Serveur · 4", column: 0, row: 0 },
          { id: "a", label: "A · 2 notes", column: 1, row: 0 },
          { id: "b", label: "B · 6 notes", column: 1, row: 1 },
          { id: "wa", label: "A rend 2", column: 2, row: 0, tone: "amber" },
          { id: "wb", label: "B rend 6", column: 2, row: 1, tone: "green" },
        ],
        edges: [{ from: "s", to: "a" }, { from: "s", to: "b" }, { from: "a", to: "wa" }, { from: "b", to: "wb" }],
      }, "Lire les branches séparément. Les deux clubs reçoivent le même coefficient, puis chacun le modifie en consultant ses propres notes. Le serveur a besoin ici du poids final et de l’effectif qui lui correspond."),
      step("Additionner les mouvements", tokens("L’origine commune permet de transmettre seulement le changement", [
        ["A", "2 − 4 = −2", "× 1/4", mark("−0,5", "amber")],
        ["B", "6 − 4 = +2", "× 3/4", mark("+1,5", "green")],
        ["Serveur", "départ 4", "−0,5 + 1,5", mark("arrivée 5")],
      ]), "Un même client peut renvoyer le poids 2 ou le déplacement −2 selon le format convenu. Si le message contient un déplacement, le serveur réapplique la référence une seule fois après la somme pondérée."),
      step("Tester le poids diffusé", bars("Sur une note de validation fictive de valeur 5", "erreur au carré", 9, [
        ["A seul · poids 2", 9, "amber"], ["B seul · poids 6", 1], ["Réseau agrégé · poids 5", 0, "green"],
      ]), "Ce modèle constant prédit son poids. La moyenne pondérée des erreurs clientes vaut (9 + 3 × 1)/4 = 3. L’erreur du poids effectivement diffusé vaut (5 − 5)² = 0. Une moyenne de métriques clientes répond donc à une autre question."),
    ],
  },
  "pas-locaux": {
    title: "Tenir le compte des lectures, des pas et des échanges",
    source: publications.cadence,
    steps: [
      step("Placer les échanges", time("Chaque segment se termine par une agrégation", "microlots par client", 12, [
        ["4 tours", [[0, 3, "T1"], [3, 6, "T2", "green"], [6, 9, "T3"], [9, 12, "T4", "green"]]],
        ["3 tours", [[0, 4, "T1"], [4, 8, "T2", "green"], [8, 12, "T3"]]],
      ]), "La longueur totale de chaque ligne représente les douze mêmes microlots. Au bout de trois lectures, le premier calendrier rediffuse de nouveaux poids. Dans le second, le client utilise encore sa copie locale pour le quatrième microlot."),
      step("Regarder un seul tour", tokens("L’optimiseur attend trois gradients de microlot", [
        ["Tour de 3", "accumuler", "accumuler", mark("appliquer", "green")],
        ["Tour de 4", "accumuler", "accumuler", mark("appliquer", "green"), mark("reliquat", "amber")],
      ]), "Chaque case représente un microlot de deux exemples. Si la frontière abandonne le reliquat, le quatrième microlot du tour long contribue au calcul d’un gradient qui ne modifiera aucun poids."),
      step("Vérifier le bilan", matrix("Compter sur tout le calendrier, pour un client", ["Exemples vus", "Pas", "Agrégations"], [
        ["4 × 3, accumulation par 3", "24", mark("4"), "4"],
        ["3 × 4, accumulation par 3", "24", mark("3", "amber"), "3"],
        ["4 × 3, un pas par microlot", "24", mark("12", "green"), "4"],
        ["3 × 4, un pas par microlot", "24", mark("12", "green"), "3"],
      ]), "Comparer les deux dernières lignes isole mieux le placement des échanges. Les deux premières changent aussi le nombre de pas. La règle de fin de tour fait partie de la définition de l’expérience."),
      step("Suivre la mémoire locale", matrix("Même poids reçu, deux redémarrages de l’optimiseur", ["Vitesse avant", "Vitesse après", "Poids après"], [
        ["Vitesse locale conservée", "2", "0,5 × 2 + 1 = 2", mark("9")],
        ["Vitesse remise à zéro", "0", "0,5 × 0 + 1 = 1", mark("9,5", "amber")],
      ]), "Dans cet exemple indépendant, le prochain tour distribue le poids 10. Les deux clients lisent le même gradient 1 et appliquent w ← w − 0,5v avec v ← 0,5v + g. Restaurer les poids ne suffit pas à définir le prochain pas lorsque l’optimiseur conserve une vitesse."),
    ],
  },
  "derive-clients": {
    title: "Lire la direction d’une moyenne de déplacements",
    source: publications.derive,
    steps: [
      step("Comparer les objectifs", matrix("Les deux clients ne cherchent pas le même minimum", ["Pente au départ", "Minimum"], [
        ["A", "0 + 2 = +2", "−2"], ["B", "2 × 0 − 2 = −2", "+1"], ["Objectif commun", "(2 − 2)/2 = 0", mark("0", "green")],
      ]), "La pente de B change deux fois plus vite avec w que celle de A. La moyenne de leurs minima vaut −0,5, tandis que le minimum de la perte globale est 0. À lui seul, le signe opposé des deux gradients ne signale donc aucune erreur."),
      step("Dérouler les déplacements", tokens("Deux pas locaux de taille 0,5 avant la moyenne", [
        ["Position de A", "0", "−1", mark("−1,5", "amber")],
        ["Position de B", "0", "+1", mark("+1", "green")],
        ["Moyenne", "0", "0", mark("−0,25")],
      ]), "La ligne « moyenne » permet de voir ce qui se passerait si l’on agrégeait à cet instant. À la colonne centrale cette moyenne est seulement observée. La réinjecter avant le deuxième pas changerait les deux trajectoires."),
      step("Décomposer l’annulation", bars("Après deux pas, amplitudes depuis le même départ", "unité de poids", 1.5, [
        ["Amplitude du delta de A", 1.5, "amber"], ["Amplitude du delta de B", 1, "green"],
        ["Moyenne des amplitudes", 1.25], ["Amplitude de la moyenne", 0.25],
      ]), "La moyenne des amplitudes conserve les deux distances. La moyenne des déplacements tient compte de leurs signes. Le rapport 0,25/1,25 = 0,2 signifie que 20 % de l’amplitude moyenne subsiste après agrégation. Les déplacements de sens opposés en ont annulé 80 %. Si tous les déplacements sont nuls, le rapport est indéfini."),
      step("Relier à la perte commune", matrix("Évaluer les deux points sur les mêmes objectifs", ["Perte A", "Perte B", "Moyenne"], [
        ["Départ 0", "2", "1", mark("1,5", "green")],
        ["Arrivée −0,25", "1,53125", "1,5625", mark("1,546875", "amber")],
      ]), "Toutes les pertes de cette table sont mesurées au poids du serveur, y compris les colonnes A et B. Le rapport d’annulation décrit les deltas, tandis que cette table donne le coût du point finalement retenu."),
    ],
  },
  fedprox: {
    title: "Voir où agit le rappel et quand sa référence change",
    source: publications.prox,
    steps: [
      step("Comparer trois candidats", matrix("Le coût d’un poids change avec sa distance à 2", ["Perte de tâche", "Pénalité, μ = 2", "Total"], [
        ["w = 2", "8", "0", "8"], ["w = 3", "4,5", "1", mark("5,5", "green")], ["w = 4", "2", "4", "6"],
      ]), "Pour la tâche seule, passer de 3 à 4 est avantageux. Le terme proximal (w − 2)² augmente de 3 pendant ce mouvement. Une fois les deux coûts additionnés, w = 3 obtient une meilleure valeur que w = 4."),
      step("Lire le gradient au deuxième pas", {
        kind: "bars", title: "En w = 3, deux pentes de signes contraires", unit: "unité de gradient", min: -3, max: 2,
        bars: [
          { label: "Tâche · w − 6", value: -3, tone: "accent" },
          { label: "Rappel · 2(w − 2)", value: 2, tone: "amber" },
          { label: "Gradient total", value: -1, tone: "green" },
        ],
      }, "Le gradient −1 produit un déplacement positif de 0,25 au taux choisi. La pénalité peut donc ralentir le mouvement vers 6 tout en laissant le client s’éloigner encore du poids initial."),
      step("Changer de tour", tokens("Le prochain tour diffuse, par hypothèse, un nouveau poids de 3", [
        ["Référence du nouveau tour", "w = 3", "rappel 2(3 − 3) = 0", mark("prochain w = 3,75", "green")],
        ["Ancienne référence conservée", "w = 3", "rappel 2(3 − 2) = 2", mark("prochain w = 3,25", "amber")],
      ]), "Le calcul suppose le même client et un gradient de tâche encore égal à −3. Une référence correcte reste fixe entre les pas locaux d’un tour et se renouvelle à la réception du modèle suivant."),
    ],
  },
  "statistiques-batchnorm": {
    title: "Reconstruire les moments d’un canal, puis choisir ceux de l’évaluation",
    source: publications.fedbn,
    steps: [
      step("Calculer sur chaque client", tokens("Deux valeurs par client et une dispersion locale identique", [
        ["Client A", "1", "3", mark("m = 2"), "v = 1"],
        ["Client B", "5", "7", mark("m = 6", "amber"), "v = 1"],
      ]), "Diviser chaque somme de carrés centrés par deux donne la variance de la population locale observée. Les clients ont la même dispersion autour de moyennes différentes."),
      step("Recentrer les deux groupes", matrix("La réunion tient compte de la distance à la moyenne commune 4", ["Variance locale", "(m local − 4)²", "Contribution à parts égales"], [
        ["A", "1", "(2 − 4)² = 4", "(1 + 4)/2 = 2,5"],
        ["B", "1", "(6 − 4)² = 4", "(1 + 4)/2 = 2,5"],
        ["Réunion", "1 en moyenne", "4 en moyenne", mark("variance = 5", "green")],
      ]), "La variance du mélange égale la moyenne pondérée des variances locales plus la variance pondérée des moyennes. Cette identité concerne ici les quatre activations complètes, avec les mêmes conventions de calcul et leurs effectifs connus."),
      step("Charger un état pour x = 3", matrix("Avec γ = 1 et β = 0, trois politiques produisent trois sorties", ["Moyenne", "Variance", "Sortie arrondie"], [
        ["État A", "2", "1", "+1"], ["État B", "6", "1", "−3"], ["Moments réunis", "4", "5", mark("−0,447")],
      ]), "L’activation est la même dans les trois lignes et ε est négligeable devant la variance. La dernière valeur est (3 − 4)/√5. Elle suppose une calibration sur le mélange spécifié, ce qui diffère d’une évaluation personnalisée avec FedBN."),
      step("Composer le modèle évalué", matrix("État requis avec des couches BatchNorm locales", ["Chez le client A", "Chez le client B"], [
        ["Couches hors BatchNorm", "poids communs", "poids communs"],
        ["Échelle et décalage", "γA, βA", "γB, βB"],
        ["Moments à l’inférence", "mA, vA", "mB, vB"],
        ["État de l’optimiseur", "sert à reprendre le calcul", "sert à reprendre le calcul"],
      ]), "Les trois premières lignes définissent le modèle d’inférence. L’optimiseur intervient si l’on poursuit l’entraînement. Publier un score pour un site exige d’indiquer quels paramètres affines et quels moments ont été employés."),
    ],
  },
}
