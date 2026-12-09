import { bars, cell, lanes, matrix } from "../ateliers/hardware-visuals"
import { references } from "../content/these-mesure"
import type { VisualGuide } from "./types"

export const guides: Record<string, VisualGuide> = {
  "jeu-de-selection": {
    title: "Suivre une décision depuis les feuilles jusqu’au test",
    source: references.selection,
    steps: [
      {
        label: "Séparer les feuilles",
        visual: lanes("Deux vues d’une feuille voyagent ensemble",
          ["Entraînement", "feuille A · recto", "feuille A · verso"],
          ["Sélection", "feuille B · recto", "feuille B · verso"],
          ["Test réservé", cell("feuille C · recto", "accent"), cell("feuille C · verso", "accent")]),
        explanation: "Ces trois feuilles illustrent l’affectation des lots. Si le verso de C entrait dans l’entraînement, le recto de C ne représenterait plus une nouvelle feuille. Répartir les feuilles avant de fabriquer les vues maintient la séparation à l’unité choisie.",
      },
      {
        label: "Choisir avec la validation",
        visual: bars("Exemple sur les 30 feuilles du lot de sélection", "feuilles correctes", 30,
          ["Seuil 0,40", 23], ["Seuil 0,60", 25, "green"]),
        explanation: "Le critère fixé compte une décision correcte par feuille. Deux réussites supplémentaires suffisent ici à retenir le seuil 0,60. Ce score dépend donc du choix entre les deux candidats.",
      },
      {
        label: "Ouvrir le lot réservé",
        visual: matrix("Le seuil voyage vers le test, le score est recalculé", ["Seuil appliqué", "Succès", "Feuilles"],
          ["Sélection", "0,60", "25", "30"],
          ["Test après gel", "0,60", cell("21", "accent"), "30"]),
        explanation: "On applique la décision aux nouvelles feuilles sans ajuster le seuil. Sur ce lot le classifieur a raison 21 fois sur 30. Si l’on se sert des neuf erreurs pour modifier le système, cette modification devra faire l’objet d’une nouvelle évaluation indépendante.",
      },
    ],
  },
  "comparaison-appariee": {
    title: "D’où vient l’écart d’une paire d’entraînements ?",
    source: references.paires,
    steps: [
      {
        label: "Partager le départ",
        visual: {
          kind: "graph", title: "La graine 11 fournit les conditions communes",
          nodes: [
            { id: "tirage", label: "Graine 11", column: 0, row: 0 },
            { id: "init", label: "Poids initiaux", column: 1, row: 0 },
            { id: "lots", label: "Ordre des lots", column: 1, row: 1 },
            { id: "a", label: "Méthode A", column: 2, row: 0, tone: "accent" },
            { id: "b", label: "Méthode B", column: 2, row: 1, tone: "green" },
          ],
          edges: [{ from: "tirage", to: "init" }, { from: "tirage", to: "lots" },
            { from: "init", to: "a" }, { from: "init", to: "b" }, { from: "lots", to: "a" }, { from: "lots", to: "b" }],
        },
        explanation: "On sauvegarde le tirage des poids et la liste des lots puis on les donne aux deux branches. Seul leur calendrier de taux d’apprentissage change. Une nouvelle paire partira d’une autre graine.",
      },
      {
        label: "Vérifier l’unité du budget",
        visual: matrix("Deux décomptes pour une même quantité de données", ["Pas", "Exemples / pas", "Présentations"],
          ["A prévu", "60", "8", "480"],
          ["B prévu", "60", "8", "480"],
          ["Variante", cell("120", "amber"), cell("4", "amber"), "480"]),
        explanation: "On suppose des lots complets et une mise à jour par lot. La variante lit autant d’exemples que A, mais ajuste deux fois plus souvent ses poids. La comparaison prévue garde les deux premières lignes.",
      },
      {
        label: "Reporter les écarts signés",
        visual: {
          kind: "bars", title: "Réponses correctes de B moins celles de A sur 100", unit: "pts", min: -4, max: 4,
          bars: [{ label: "Graine 11", value: 2, tone: "green" }, { label: "Graine 47", value: 3, tone: "green" },
            { label: "Graine 89", value: -2, tone: "amber" }, { label: "Moyenne", value: 1, tone: "accent" }],
        },
        explanation: "Pour la graine 11, B donne 73 réponses correctes contre 71 pour A. Répéter la soustraction sur deux autres graines fournit +3 et −2 points. La somme +3 divisée par trois donne +1 point par paire en moyenne.",
      },
    ],
  },
  "choix-du-checkpoint": {
    title: "Passer d’une courbe de validation à un seul fichier",
    source: references.checkpoint,
    steps: [
      {
        label: "Définir les fichiers admissibles",
        visual: lanes("Une sauvegarde évaluée toutes les deux époques",
          ["Époques", "1", "2", "3", "4", "5", "6"],
          ["Poids courants", "·", cell("E2", "accent"), "·", cell("E4", "accent"), "·", cell("E6", "accent")]),
        explanation: "On observe ici trois états des poids courants. La cadence fait partie de la règle de sélection. Une éventuelle crête à l’époque 3 n’entre pas dans la liste des trois candidats.",
      },
      {
        label: "Appliquer le départage",
        visual: bars("Formes correctes sur les douze références", "formes", 12,
          ["E2", 8], ["E4", 10, "green"], ["E6", 10]),
        explanation: "E4 est le premier état à atteindre le maximum de dix formes. E6 atteint aussi dix, sans dépasser ce maximum. Avec un départage par première époque, le choix reste E4.",
      },
      {
        label: "Rattacher la seconde mesure",
        visual: matrix("Les deux mesures de la sauvegarde E4", ["Source du score", "Réussites", "Effectif"],
          ["Forme", cell("E4", "green"), "10", "12"],
          ["Couleur", cell("E4", "green"), "7", "10"]),
        explanation: "On suit l’identifiant E4 jusque dans les résultats de couleur. Lire à sa place les neuf couleurs correctes de E2 formerait un couple de scores impossible à reproduire en chargeant E4.",
      },
    ],
  },
  "metrique-par-sortie": {
    title: "Passer des étiquettes isolées aux réussites conjointes",
    source: references.sorties,
    steps: [
      {
        label: "Lire les références présentes",
        visual: lanes("Quatre vignettes numérotées, sept étiquettes connues",
          ["Vignette", "1", "2", "3", "4"],
          ["Forme", "rond", "carré", "rond", "carré"],
          ["Couleur", "bleu", "rouge", "bleu", cell("inconnue", "muted")]),
        explanation: "Les références de forme couvrent les quatre vignettes. Le dénominateur de couleur vaut trois. L’absence de couleur sur la quatrième laisse sa forme parfaitement évaluable.",
      },
      {
        label: "Marquer la réussite de chaque sortie",
        visual: matrix("Résultats au niveau de la vignette", ["1", "2", "3", "4"],
          ["Forme", cell("juste", "green"), "erreur", cell("juste", "green"), cell("juste", "green")],
          ["Couleur", cell("juste", "green"), cell("juste", "green"), "erreur", "hors calcul"]),
        explanation: "On obtient 3/4 pour la forme et 2/3 pour la couleur. Additionner les comptes donne 5/7 décisions correctes. Cette fraction donne du poids aux deux décisions lorsqu’une vignette porte les deux références.",
      },
      {
        label: "Exiger les deux à la fois",
        visual: {
          kind: "graph", title: "Seule la vignette 1 passe les deux critères",
          nodes: [
            { id: "complets", label: "Complètes · 1, 2, 3", column: 0, row: 0 },
            { id: "formes", label: "Forme juste · 1, 3", column: 1, row: 0, tone: "accent" },
            { id: "couleurs", label: "Couleur juste · 1, 2", column: 1, row: 1, tone: "accent" },
            { id: "deux", label: "Deux justes · 1", column: 2, row: 0, tone: "green" },
          ],
          edges: [{ from: "complets", to: "formes" }, { from: "complets", to: "couleurs" },
            { from: "formes", to: "deux" }, { from: "couleurs", to: "deux" }],
        },
        explanation: "Dans les trois vignettes entièrement annotées, les ensembles de succès ne partagent que l’identifiant 1. Une vignette entièrement correcte sur trois donne un taux conjoint de 33,3 %. Ce calcul demande les identifiants des succès et une population commune aux deux sorties.",
      },
    ],
  },
}
