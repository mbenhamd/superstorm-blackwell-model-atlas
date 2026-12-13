import { publications } from "../content/these-federe"
import { mark, matrix, python, state, test } from "./language-format"
import type { CaseStudy } from "./types"

export const cases: Record<string, CaseStudy> = {
  fedavg: {
    simple: "Le serveur associe chaque valeur reçue à la fraction des exemples que représente son client. Un client peut donc déplacer la moyenne même si un autre s’est déplacé d’autant dans le sens opposé.",
    real: {
      title: "Un rôle de Shakespeare par client",
      detail: "McMahan et ses coauteurs regroupent les répliques par personnage et par pièce pour entraîner un modèle de langue. Un rôle principal et un personnage qui parle deux fois fournissent des volumes de texte différents. Cette partition donne un sens concret au choix de pondération.",
      source: { ...publications.fedavg, at: "§ 3, Language modeling, partition des répliques de Shakespeare entre les clients." },
    },
    title: "Donner une voix à chaque client ou à chaque exemple",
    setup: "Deux clubs de lecture apprennent chacun une valeur à partir de notes. Ils partent du poids 4. A dispose de 2 notes et rend 2. B dispose de 6 notes et rend 6. Les deux clubs participent.",
    states: [
      state("Même influence par club", matrix("Une voix pour chacun des deux modèles", ["Poids reçu", "Fraction", "Contribution"], [
        ["Club A", "2", "1/2", "1"], ["Club B", "6", "1/2", "3"], ["Serveur", "—", "1", mark("4")],
      ]), "Multiplier chaque poids reçu par 1/2 et additionner les deux contributions.", "Le serveur reste à 4. Cette règle donne autant d’influence à une collection de deux notes qu’à une collection de six."),
      state("Même influence par note", matrix("La part des exemples détermine la contribution", ["Poids reçu", "Fraction", "Contribution"], [
        ["Club A", "2", "2/8", "0,5"], ["Club B", "6", "6/8", "4,5"], ["Serveur", "—", "1", mark("5", "green")],
      ]), "Calculer les fractions sur les huit notes représentées. Les poids locaux et le point initial sont identiques au premier calcul.", "La valeur rediffusée est 5. La contribution de B pèse trois fois celle de A à valeur reçue égale."),
    ],
    insight: "Le poids d’agrégation décrit l’importance accordée à un client dans l’objectif. Il faut le distinguer du poids appris par le modèle, ici un simple nombre.",
    challenge: test("Si A transmet −2 et B +2, quelle opération manque avant de diffuser le résultat ?", "Ces nombres sont des déplacements depuis 4. Leur moyenne pondérée par effectif vaut +1. Le serveur l’ajoute une fois à la référence du tour et diffuse 5."),
    source: publications.fedavg,
    code: python("Reconstruire le même modèle depuis deux formats de message", `depart = 4
clients = [(2, 2), (6, 6)]  # (effectif, paramètre local)
total = sum(n for n, w in clients)
poids = sum(n * w for n, w in clients) / total
delta = sum(n * (w - depart) for n, w in clients) / total
print(poids, depart + delta)`, "5.0 5.0", "L’égalité repose sur une référence commune et des fractions dont la somme vaut un."),
  },
  "pas-locaux": {
    simple: "Le client peut lire un microlot et accumuler son gradient sans encore changer ses poids. Une frontière de tour placée dans cette accumulation peut modifier le nombre de pas effectués.",
    real: {
      title: "Le budget dans l’algorithme de McMahan",
      detail: "Les auteurs donnent séparément le nombre d’époques locales et la taille de lot. À taille de lot identique, une époque chez un client riche en exemples comporte davantage de mises à jour. L’atelier ajoute une règle explicite d’accumulation pour examiner une autre différence de budget.",
      source: publications.cadence,
    },
    title: "Placer les frontières dans douze microlots",
    setup: "Chaque client traite la même suite de douze microlots de deux exemples. Trois microlots complets déclenchent un pas. Toute accumulation inachevée est abandonnée au moment où le serveur distribue les prochains poids. Aucun pas complet n’est refusé.",
    states: [
      state("4 tours × 3 microlots", matrix("Chaque frontière suit un pas complet", ["Microlots vus", "Pas appliqués", "Microlots abandonnés"], [
        ["Par tour", "3", "1", "0"], ["Sur 4 tours", "12", mark("4", "green"), "0"],
      ]), "Regrouper les lots trois par trois. La taille d’un tour atteint exactement le seuil d’accumulation.", "Par client, quatre pas incorporent les gradients des vingt-quatre présentations d’exemples."),
      state("3 tours × 4 microlots", matrix("Un microlot reste en attente à chaque frontière", ["Microlots vus", "Pas appliqués", "Microlots abandonnés"], [
        ["Par tour", "4", "1", "1"], ["Sur 3 tours", "12", mark("3", "amber"), mark("3", "amber")],
      ]), "Déplacer les frontières après les microlots 4, 8 et 12, en gardant la règle des groupes de trois.", "Par client, les vingt-quatre présentations ont lieu. Dix-huit contribuent à des pas appliqués. La cadence et le budget de mises à jour ont changé ensemble."),
    ],
    insight: "Un bilan par client doit indiquer l’exposition, les pas appliqués, les reliquats et les agrégations. Les exemples lus et les gradients incorporés aux poids peuvent différer.",
    challenge: test("Comment comparer ces deux cadences en appliquant douze pas dans les deux cas ?", "Appliquer un pas après chaque microlot dans les deux exécutions. À taux, données, ordre et état initial appariés, les clients effectuent douze pas chacun, avec quatre ou trois agrégations. Cette comparaison porte sur ce nouvel optimiseur sans accumulation."),
    source: publications.cadence,
    code: python("Compter les pas et les reliquats à chaque tour", `for tours, microlots in [(4, 3), (3, 4)]:
    pas_par_tour, reste = divmod(microlots, 3)
    vus = tours * microlots * 2
    print(vus, tours * pas_par_tour, tours * reste)`, "24 4 0\n24 3 3", "Les colonnes donnent les présentations d’exemples, le nombre de pas appliqués et les microlots abandonnés par client."),
  },
  "derive-clients": {
    simple: "Deux clients peuvent lire des pentes opposées en un même point. Dès qu’ils suivent ces pentes séparément, leurs points de calcul changent. La prochaine moyenne peut alors s’écarter de la trajectoire partagée.",
    real: {
      title: "La figure de dérive dans SCAFFOLD",
      detail: "Karimireddy et ses coauteurs représentent deux clients, leurs minima locaux et le minimum global. La figure compare la direction d’une moyenne de mises à jour locales à celle d’un pas commun. Le contre-exemple scalaire ci-dessous permet de refaire le calcul avec deux évaluations de gradient par client.",
      source: publications.derive,
    },
    title: "Partir de l’optimum et mesurer le déplacement",
    setup: "Départ w = 0, taux 0,5 et clients de même poids. A suit la pente w + 2 et B la pente 2w − 2. Leur moyenne vaut 1,5w. Le point 0 minimise donc déjà la perte globale. On calcule les gradients exacts, sans tirage de lots ni momentum.",
    states: [
      state("Moyenner après chaque pas", matrix("Au deuxième pas, les deux clients repartent de zéro", ["Après le pas 1", "Départ du pas 2", "Après le pas 2"], [
        ["Client A", "−1", "0", "−1"], ["Client B", "+1", "0", "+1"], ["Moyenne", "0", "0", mark("0", "green")],
      ]), "Au premier pas, les contributions s’annulent. Redistribuer leur moyenne avant de recalculer les pentes.", "Le serveur reste au minimum global. L’annulation complète constitue ici le résultat attendu."),
      state("Moyenner après deux pas", matrix("Au deuxième pas, chaque client conserve sa position", ["Après le pas 1", "Départ du pas 2", "Après le pas 2"], [
        ["Client A", "−1", "−1", "−1,5"], ["Client B", "+1", "+1", "+1"], ["Moyenne", "0", "états locaux", mark("−0,25", "amber")],
      ]), "Conserver les copies locales pour le second pas. En +1, B a une pente nulle. En −1, la pente de A vaut encore +1.", "Avec les mêmes quatre évaluations de gradient, le serveur quitte le minimum. L’écart apparaît au deuxième pas, lorsque les clients évaluent leurs pentes en deux points différents."),
    ],
    insight: "La distance entre modèles locaux décrit leur séparation. L’écart à la trajectoire synchronisée et la variation de perte commune indiquent ensuite si cette séparation a changé le résultat.",
    challenge: test("La norme de la moyenne des déplacements vaut 0,25, contre une norme moyenne de 1,25. Que signifie leur rapport ?", "Le rapport vaut 0,2. Il reste 20 % de l’amplitude moyenne après agrégation, soit 80 % d’annulation. Pour juger la qualité, il faut leur point de départ et une perte ou une validation commune. Ici, une annulation totale aurait maintenu l’optimum."),
    source: publications.derive,
    code: python("Exécuter les deux calendriers sur les mêmes pertes", `pentes = [lambda w: w + 2, lambda w: 2 * w - 2]
for intervalle in (1, 2):
    etats = [0.0, 0.0]
    for pas in (1, 2):
        etats = [w - 0.5 * g(w) for w, g in zip(etats, pentes)]
        if pas % intervalle == 0:
            moyenne = sum(etats) / 2
            etats = [moyenne, moyenne]
    perte = ((moyenne + 2)**2 / 2 + (moyenne - 1)**2) / 2
    print(intervalle, moyenne, perte)`, "1 0.0 1.5\n2 -0.25 1.546875", "Seul l’intervalle entre deux moyennes change. La dernière colonne évalue la même perte globale au poids effectivement distribué."),
  },
  fedprox: {
    simple: "Le rappel commence à zéro puisque le client démarre exactement au modèle reçu. Au fil des pas, le gradient du rappel croît avec le déplacement depuis cette référence.",
    real: {
      title: "Travail local variable dans FedProx",
      detail: "Dans l’expérience de Li et ses coauteurs, certains clients peuvent accomplir seulement une partie du travail local prévu. Leur figure 1 distingue l’acceptation d’un travail partiel et l’ajout d’un coefficient proximal positif. Ici, deux pas identiques isolent le coefficient.",
      source: { ...publications.prox, page: 9, at: "Figure 1 et § 5.3, comparaisons sous hétérogénéité simulée des systèmes et des données." },
    },
    title: "Modifier uniquement la force du rappel",
    setup: "Un client apprend un poids w sur la perte (w − 6)²/2. Le serveur lui envoie 2. On gèle cette référence, on applique deux pas de gradient de taux 0,25 et on conserve la même règle d’agrégation.",
    states: [
      state("μ = 0", matrix("Seule la pente de la tâche contribue", ["w avant", "Gradient total", "w après"], [
        ["Pas 1", "2", "−4", "3"], ["Pas 2", "3", "−3", mark("3,75")],
      ]), "À chaque pas, soustraire le quart de la pente w − 6.", "Le déplacement après deux pas vaut +1,75."),
      state("μ = 2", matrix("Le rappel intervient au deuxième pas", ["w avant", "Gradient total", "w après"], [
        ["Pas 1", "2", "−4 + 0", "3"], ["Pas 2", "3", "−3 + 2", mark("3,25", "green")],
      ]), "Ajouter 2(w − 2) au gradient de tâche. La référence du deuxième calcul vaut toujours 2.", "Le déplacement vaut +1,25. Le client s’est moins éloigné de l’état reçu."),
    ],
    insight: "Pour μ = 2, le rappel agit en sens opposé au gradient de tâche au second pas. La distance parcourue baisse dans cet exemple. Le serveur doit encore évaluer le modèle qu’il forme avec l’ensemble des retours.",
    challenge: test("Que se passe-t-il si la référence est remplacée par le poids courant juste avant chaque calcul ?", "Le terme μ(w − référence) vaut alors zéro à chaque pas. Même avec μ = 2, l’implémentation produit 3,75 et perd l’effet proximal."),
    source: publications.prox,
    code: python("Rejouer les deux pas avec deux coefficients", `reference = 2.0
for mu in (0, 2):
    w = reference
    for _ in range(2):
        gradient = (w - 6) + mu * (w - reference)
        w -= 0.25 * gradient
    print(mu, w, w - reference)`, "0 3.75 1.75\n2 3.25 1.25", "Chaque ligne recommence avec le même poids et la même perte de tâche. La troisième colonne montre le delta que le client peut transmettre."),
  },
  "statistiques-batchnorm": {
    simple: "Les poids appris en amont déterminent ce qu’un canal reçoit. Ses moyennes et variances mémorisées doivent être interprétées avec ces poids. Changer les unes sans les autres peut modifier fortement la sortie.",
    real: {
      title: "Chiffres manuscrits et chiffres photographiés dans FedBN",
      detail: "Les auteurs associent des jeux de chiffres de plusieurs domaines à des clients distincts, par exemple MNIST et SVHN. La tâche de classification reste commune, alors que la distribution des images change. FedBN laisse les couches de normalisation propres à chaque client.",
      source: { ...publications.fedbn, page: 6, at: "§ 5, jeux de chiffres et architecture de classification. L’annexe C décrit les états partagés." },
    },
    title: "Croiser deux couches avec leurs statistiques",
    setup: "Deux réseaux reçoivent les entrées 1 et 3. Dans A, la couche amont donne h(x) = x. Dans B, elle donne h(x) = x + 4. Les moyennes de référence sont donc 2 et 6, les variances de population valent 1. On fixe γ = 1 et β = 0. Les sorties sont arrondies en négligeant ε devant 1.",
    states: [
      state("Paires d’origine", { kind: "bars", title: "Sortie pour la même entrée x = 3", unit: "sortie normalisée", min: -3, max: 5, bars: [
        { label: "Poids A, moyenne A", value: 1, tone: "green" }, { label: "Poids B, moyenne B", value: 1, tone: "green" },
      ] }, "Pour A, calculer (3 − 2)/1. Pour B, calculer (7 − 6)/1.", "Les deux réseaux produisent environ +1. Le décalage amont est compensé par le décalage de la moyenne."),
      state("Moyennes échangées", { kind: "bars", title: "Seules les moyennes sont échangées", unit: "sortie normalisée", min: -3, max: 5, bars: [
        { label: "Poids A, moyenne B", value: -3, tone: "amber" }, { label: "Poids B, moyenne A", value: 5, tone: "amber" },
      ] }, "Pour A, calculer (3 − 6)/1. Pour B, calculer (7 − 2)/1. Les paramètres affines et les variances restent identiques.", "Les sorties deviennent environ −3 et +5. Le croisement révèle la dépendance fonctionnelle entre les états finaux d’un même réseau."),
    ],
    insight: "Une chute après échange de statistiques signale que les états doivent fonctionner ensemble. Pour étudier l’apprentissage, il faudrait aussi comparer les trajectoires obtenues sous des politiques de normalisation différentes.",
    challenge: test("Comment vérifier l’effet d’une recalibration sans utiliser les exemples de test pour la régler ?", "Geler les poids, définir un lot de calibration distinct du test, recalculer les statistiques puis évaluer les deux versions sur le même test. Garder les paramètres affines et l’ordre des exemples de calibration explicites."),
    source: publications.bn,
    code: python("Évaluer les quatre combinaisons", `from math import sqrt

x = 3
for decalage in (0, 4):
    activation = x + decalage
    for moyenne in (2, 6):
        sortie = (activation - moyenne) / sqrt(1 + 1e-5)
        print(decalage, moyenne, round(sortie, 3))`, "0 2 1.0\n0 6 -3.0\n4 2 5.0\n4 6 1.0", "La première colonne identifie les poids amont, la deuxième les statistiques chargées. Le calcul inclut un ε positif avant l’arrondi."),
  },
}
