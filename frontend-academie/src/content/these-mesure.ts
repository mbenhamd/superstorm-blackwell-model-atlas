import type { Citation, Lesson } from "../types"

export const references = {
  selection: { id: "ACA-THESE-CAWLEY", at: "§ 4, figure 2. Évolution de l’erreur de validation croisée et de l’erreur de test pendant la sélection.", page: 7 },
  paires: { id: "ACA-THESE-BOUTHILLIER", at: "Annexe C.1–C.2. Sources de variation et appariement des entraînements.", page: 15 },
  budget: { id: "ACA-THESE-FEDAVG", at: "Algorithme 1, p. 1277. La boucle des tours contient les boucles sur les époques et les mini-lots des clients." },
  checkpoint: { id: "ACA-THESE-DETECTRON2-CHECKPOINT", at: "Detectron2 v0.6, engine/hooks.py, BestCheckpointer.__init__ et _best_checking. Métrique, sens, période et itération." },
  sorties: { id: "ACA-VIS-COCO", at: "COCOeval.evaluateImg et accumulate. Appariement par type de sortie et seuil, annotations ignorées, rappel et précision." },
} satisfies Record<string, Citation>

export const lessons: Lesson[] = [
  {
    id: "jeu-de-selection", chapter: "these", title: "Jeu de sélection et test indépendant",
    question: "Deux dossiers contiennent des photos différentes. Lequel permet encore de tester le modèle choisi ?",
    definition: "Le jeu de sélection, souvent appelé validation, sert à trancher entre des choix de développement, par exemple entre deux seuils de décision. Le test indépendant sert à estimer la performance du système déjà choisi sur des observations réservées à cet usage. L’indépendance dépend à la fois de la provenance des observations et de l’historique des décisions.",
    steps: [
      { label: "Définir l’unité", detail: "Pour évaluer sur de nouvelles feuilles d’herbier, attribuer toutes les photos d’une même feuille à un seul ensemble. Si la question porte sur de nouvelles séances de prise de vue, séparer aussi les séances. Une séparation par nom de fichier peut laisser passer des vues presque identiques." },
      { label: "Attribuer les rôles", detail: "L’entraînement ajuste les paramètres. Les résultats de validation orientent ensuite le choix du modèle, de l’époque et du seuil. Un réglage guidé à la main constitue lui aussi une décision de sélection.", lesson: "choix-du-checkpoint" },
      { label: "Geler avant de mesurer", detail: "Consigner les poids, le seuil, les exclusions et la métrique avant d’ouvrir le test. Publier le nombre d’observations et le score obtenu avec cette décision." },
      { label: "Dater une réutilisation", detail: "Si une erreur vue sur le test motive une correction, conserver la première mesure avec sa date et son modèle. Évaluer la version corrigée sur le même lot répond désormais à une question de développement. Une confirmation indépendante de la correction demande d’autres observations réservées." },
    ],
    example: "Deux seuils classent correctement 23 puis 25 feuilles sur les 30 de validation. On retient le second. Sur les 30 nouvelles feuilles réservées au test, il en classe 21 correctement. Le résultat de sélection est 25/30 et la mesure du système gelé est 21/30.",
    caveat: "L’écart entre ces deux fractions ne donne pas à lui seul la taille du biais de sélection. Les feuilles échantillonnées diffèrent aussi. La portée du test dépend des espèces, des séances et des conditions qu’il couvre.",
    sources: [references.selection, references.checkpoint],
    aliases: ["validation", "jeu de développement", "holdout", "test indépendant", "fuite de données", "biais de sélection"],
    related: ["choix-du-checkpoint", "comparaison-appariee", "metrique-par-sortie"],
  },
  {
    id: "comparaison-appariee", chapter: "these", title: "Comparer deux méthodes par paires",
    question: "Comment savoir si le gain observé vient du changement de méthode ou d’un tirage plus favorable ?",
    definition: "Dans une comparaison appariée, chaque répétition donne deux mesures liées par des conditions communes. On identifie la paire avant de regarder les scores et on calcule, dans cette paire, le score de B moins celui de A. La liste de ces écarts conserve l’effet observé pour chaque condition.",
    steps: [
      { label: "Choisir le contraste", detail: "Par exemple, modifier seulement le calendrier du taux d’apprentissage. Fixer la partition, le modèle, la métrique et la règle de choix du checkpoint dans les deux branches.", lesson: "choix-du-checkpoint" },
      { label: "Associer les tirages", detail: "Une graine initialise un générateur pseudo-aléatoire. Dans chaque paire, partager les poids initiaux et les tirages pertinents, comme l’ordre des lots. Refaire la paire avec une autre graine. Deux programmes peuvent consommer les nombres aléatoires dans un ordre différent. Vérifier les valeurs ou les identifiants réellement partagés." },
      { label: "Compter le budget", detail: "Préciser l’unité contrôlée, par exemple 60 mises à jour de 8 exemples, soit 480 présentations par branche, sans accumulation. En fédéré, compter aussi les clients participants et les pas locaux. Un même nombre de tours peut recouvrir des budgets différents." },
      { label: "Soustraire dans la paire", detail: "Joindre les résultats par identifiant de répétition. Rapporter le nombre de paires complètes, les écarts signés, leur moyenne et leur dispersion. Une paire incomplète doit rester identifiable." },
    ],
    example: "Sur trois répétitions, A obtient 71, 83 et 76 réponses justes sur 100. B en obtient 73, 86 et 74 dans le même ordre de graines. Les différences valent +2, +3 et −2 points de pourcentage. Le gain moyen de +1 point coexiste avec une baisse sur la troisième paire.",
    caveat: "Trois graines sur une partition fixe renseignent sur la variation entre entraînements dans cette partition. Une conclusion sur de nouveaux sites demande aussi un échantillonnage adapté des sites. Le temps de calcul peut différer même à nombre de mises à jour identique.",
    sources: [references.paires, references.budget],
    aliases: ["graines appariées", "seeds appariés", "comparaison à budget égal", "paired comparison", "différence intra-paire"],
    related: ["jeu-de-selection", "choix-du-checkpoint", "metrique-par-sortie"],
  },
  {
    id: "choix-du-checkpoint", chapter: "these", title: "Choisir un checkpoint",
    question: "Peut-on retrouver un fichier de poids qui réalise tous les meilleurs scores d’un tableau ?",
    definition: "Un checkpoint est une sauvegarde de l’état du modèle à une étape identifiée. Une règle de sélection associe les mesures d’un ensemble de validation à un seul état candidat. Les scores de ses différentes sorties se lisent alors sur une même ligne du journal.",
    steps: [
      { label: "Lister les candidats", detail: "Fixer les étapes évaluées, la version de validation et la variante des paramètres, par exemple les poids courants ou leur copie lissée par moyenne exponentielle. Une sauvegarde intermédiaire et la dernière sauvegarde peuvent contenir des valeurs différentes." },
      { label: "Écrire la règle", detail: "Choisir avant l’évaluation le critère, son sens et le départage en cas d’égalité. Par exemple, maximiser le nombre d’étiquettes de forme correctes puis garder la première époque atteignant ce maximum. Employer la même règle dans les méthodes comparées.", lesson: "jeu-de-selection" },
      { label: "Suivre la ligne", detail: "Retrouver l’identifiant du checkpoint retenu et rapporter pour cette même sauvegarde le score de forme et celui de couleur. Le maximum de chaque colonne décrit une enveloppe sur les étapes, utile pour lire la trajectoire.", lesson: "metrique-par-sortie" },
    ],
    example: "Aux époques 2, 4 et 6, le nombre de formes correctes sur 12 vaut 8, 10 et 10. Les couleurs correctes sur 10 valent 9, 7 et 8. La règle « meilleure forme, puis première époque » retient l’époque 4 et donc 7 couleurs correctes. Aucun des trois états ne réalise le couple (10, 9).",
    caveat: "La meilleure valeur dépend des étapes effectivement évaluées. Pour les mesures à égalité, appliquer le départage aux valeurs à la précision prévue. Un nom de fichier comme best.pt demande encore une métrique, un identifiant d’état et une date de sélection.",
    sources: [references.checkpoint, references.selection],
    aliases: ["best checkpoint", "dernier état", "meilleure époque", "maxima par sortie", "best.pt", "last.pt"],
    related: ["jeu-de-selection", "comparaison-appariee", "metrique-par-sortie"],
  },
  {
    id: "metrique-par-sortie", chapter: "these", title: "Mesurer chaque sortie avec son dénominateur",
    question: "Que compte une réussite lorsque seules certaines vignettes portent une annotation de couleur ?",
    definition: "Une métrique par sortie fixe la cible, l’unité d’observation et la règle de calcul pour une sortie précise. Pour un taux de réussite, on divise les succès de cette sortie par le nombre d’annotations admissibles. Une moyenne par sortie donne un même poids à chaque taux. Un taux calculé en regroupant les comptes donne un même poids à chaque annotation admissible.",
    steps: [
      { label: "Nommer l’unité", detail: "Une vignette de l’exercice a une étiquette de forme et parfois une étiquette de couleur. Une même vignette peut donc donner deux décisions évaluées. Définir les exclusions avant le calcul et compter les références disponibles pour chaque sortie." },
      { label: "Définir la réussite", detail: "Pour un attribut déjà associé à une vignette, vérifier l’égalité avec son étiquette. En détection, préciser comment une prédiction est associée à un objet. Les boîtes et les masques utilisent des géométries différentes. Leur précision moyenne (AP) résume une courbe précision-rappel construite avec les prédictions classées par confiance.", lesson: "ap-detection" },
      { label: "Choisir le résumé", detail: "Conserver les scores et effectifs par sortie. Une moyenne pondérée peut répondre à une question supplémentaire si ses poids ont un sens. Pour compter les objets qui satisfont tous les critères à la fois, il faut garder les correspondances objet par objet sur les références complètes." },
    ],
    example: "Sur 12 vignettes, 9 formes sont correctes. Quatre de ces vignettes ont aussi une référence de couleur, dont 1 est prédite correctement. Les deux taux valent 75 % et 25 %. Leur moyenne vaut 50 %. Le calcul groupé compte 10 succès sur 16 décisions, soit 62,5 %.",
    caveat: "Avec zéro référence admissible, le taux de la sortie est indéfini. Ramener cette valeur à zéro ou inclure les huit couleurs inconnues parmi les erreurs changerait le calcul. Une AP, une erreur en pixels et un taux de réussite ont chacun une construction propre.",
    sources: [references.sorties],
    aliases: ["dénominateur", "métrique marginale", "macro-moyenne", "micro-moyenne", "mesure conjointe", "annotations manquantes", "couverture"],
    related: ["ap-detection", "choix-du-checkpoint", "comparaison-appariee"],
  },
]
