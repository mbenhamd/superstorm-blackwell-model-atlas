import type { Citation, Lesson } from "../types"

export const visionSources = {
  axes: { id: "ACA-THESE-AXES-COCO", at: "Annotation Format, rubriques Axis And Direction IDs et Axialor" },
  csl: { id: "ACA-THESE-CSL", at: "§3, figure 2, angle porté par le grand côté et périodicité", page: 5 },
  render: { id: "ACA-THESE-RENDER", at: "Annexe, architecture de la tête de point de vue et rétropropagation par catégorie", page: 12 },
  yolact: { id: "ACA-THESE-YOLACT", at: "§3.3, Mask Assembly, équation 1 et recadrage des masques", page: 4 },
  mask: { id: "ACA-VIS-MASK", at: "§3, branche de masque appliquée à chaque région d’intérêt" },
  coco: { id: "ACA-VIS-COCO", at: "COCOeval.computeOks, distances, aire et sélection vg > 0, puis evaluateImg et accumulate" },
  pose: { id: "ACA-THESE-YOLO-POSE", at: "§3, équations 3 et 4, perte de coordonnées et confiance d’un repère", page: 5 },
  tood: { id: "ACA-THESE-TOOD", at: "§3.2.1, Anchor alignment metric et Training sample assignment, équation 9", page: 5 },
} satisfies Record<string, Citation>

export const lessons: Lesson[] = [
  {
    id: "orientation-axiale", chapter: "these", title: "Orientation de l’axe projeté",
    question: "Si l’on échange les deux extrémités d’une règle, son axe a-t-il tourné ?",
    definition: "L’axe principal est une droite qui résume l’allongement de l’objet dans le plan de l’image. La thèse supervise deux catégories d’axe, O et D. L’angle continu sert ici à comprendre la géométrie d’une droite sans flèche. Les angles θ et θ + 180° désignent le même axe.",
    steps: [
      { label: "Repérer l’allongement", detail: "Sur une règle vue de dessus, deux points pris le long du grand côté suffisent à tracer la droite. Il faut fixer le sens des axes de l’image pour donner un angle signé." },
      { label: "Mesurer modulo 180°", detail: "Ramener chaque angle entre 0° inclus et 180° exclu. Pour deux angles ainsi réduits, prendre le plus petit de leur écart absolu et de son complément à 180°." },
      { label: "Choisir l’attribut à annoter", detail: "Dans la taxonomie à deux axes, O rassemble les objets proches de l’horizontale ou de la verticale, D les diagonales. Une direction sémantique comme avant–arrière ajoute une autre information sur la vue.", lesson: "direction-hierarchique" },
    ],
    example: "Deux règles inclinées de 179° et 1° par rapport à l’horizontale ont des axes distants de 2°. Une règle verticale et une règle horizontale sont séparées de 90°, bien qu’elles puissent toutes deux porter le label O.",
    caveat: "Le format d’annotation public donne les catégories O et D. Attribuer une classe aux cas frontières exige une convention d’annotation. Sur un disque vu de face, tous les diamètres se valent et la géométrie seule ne désigne aucun grand axe.",
    aliases: ["orientation axiale", "angle modulo 180", "O/D", "boîte orientée", "OBB", "Axialor"],
    sources: [visionSources.axes, visionSources.csl], related: ["direction-hierarchique", "detection", "iou"],
  },
  {
    id: "direction-hierarchique", chapter: "these", title: "Direction conditionnée par l’axe",
    question: "Quelle direction choisir quand les deux hypothèses d’axe donnent des réponses différentes ?",
    definition: "Un classifieur hiérarchique estime d’abord des scores d’axe, puis une distribution de directions pour chaque axe possible. Pour une représentation x et des probabilités normalisées, la paire (a, d) a pour probabilité p(a | x) × p(d | a, x).",
    steps: [
      { label: "Organiser les sorties", detail: "Une tête plate produit un seul groupe de D scores de direction. Avec A axes et D directions par axe, une tête conditionnelle produit A groupes de D scores, normalisés séparément." },
      { label: "Superviser le groupe annoté", detail: "Avec la perte par expert masqué, l’annotation d’axe choisit le groupe dont on compare les directions à la vérité terrain. Le gradient directionnel de cet exemple atteint ce groupe et le tronc partagé. Une classification unique sur A × D paires emploierait une autre perte." },
      { label: "Décoder la prédiction", detail: "Un décodage en deux temps choisit le meilleur axe puis la direction préférée de cet axe. Maximiser le produit joint répond à la question de la meilleure paire. Additionner les produits sur tous les axes répond à celle de la direction la plus probable." },
    ],
    example: "La variante hiérarchique d’Axialor utilise deux axes O et D et trois directions LR (gauche–droite), FR (avant–arrière) et UD (haut–bas). Dans l’exemple du vélo, choisir O à l’inférence limite la lecture à trois des six scores conditionnels de direction.",
    caveat: "Un axe mal prédit peut faire consulter un groupe peu pertinent. Une vue raccourcie peut aussi rester ambiguë même avec le bon axe. La qualité de chaque groupe dépend du nombre et de la cohérence de ses annotations.",
    aliases: ["expert masqué", "direction conditionnelle", "décodage hiérarchique", "LR FR UD", "Axialor"],
    sources: [visionSources.axes, visionSources.render], related: ["orientation-axiale", "classification", "assignation-multitache"],
  },
  {
    id: "masque-instance", chapter: "these", title: "Masque par instance",
    question: "Comment produire deux contours distincts à partir des mêmes cartes de l’image ?",
    definition: "Un masque d’instance associe une décision d’appartenance à chaque pixel pour un objet identifié. Deux objets de même classe ont chacun leur masque. YOLACT partage des cartes de base, appelées prototypes, et calcule des coefficients propres à chaque instance. AxisSegmentator reprend ce principe pour ajouter un masque à la boîte et aux attributs d’Axialor.",
    steps: [
      { label: "Produire les prototypes", detail: "À partir de l’image, une branche calcule M cartes de même taille. Pour chaque pixel, ces cartes fournissent M valeurs utilisables par toutes les instances." },
      { label: "Assembler le masque", detail: "Pour l’instance i, multiplier chaque carte par son coefficient puis additionner. La sigmoïde transforme la somme obtenue en chaque pixel en score d’appartenance compris entre 0 et 1." },
      { label: "Délimiter l’objet", detail: "À l’inférence, YOLACT limite le masque à la boîte prédite et applique un seuil. La résolution des cartes, le recadrage et le seuil peuvent chacun modifier le contour final." },
    ],
    example: "Dans une photo de deux tasses, un pixel de l’anse porte les valeurs de prototypes (3, 1). Avec les coefficients (0,5, −0,5), la première tasse obtient σ(1) ≈ 0,731. Avec les coefficients inversés, la seconde obtient σ(−1) ≈ 0,269.",
    caveat: "Un masque visible décrit la projection annotée. Pour un vélo derrière un poteau, reconstruire le morceau de roue caché demanderait une annotation de la forme complète. Une carte de prototype apprise peut combiner plusieurs motifs et n’a pas obligatoirement un sens anatomique.",
    aliases: ["segmentation d’instances", "prototypes de masques", "YOLACT", "AxisSegmentator"],
    sources: [visionSources.yolact, visionSources.mask], related: ["segmentation", "iou", "assignation-multitache"],
  },
  {
    id: "points-visibles-oks", chapter: "these", title: "Points annotés, visibilité et OKS",
    question: "Une erreur de quatre pixels a-t-elle la même importance sur tous les vélos ?",
    definition: "L’Object Keypoint Similarity (OKS) compare les coordonnées d’une prédiction à celles d’une instance annotée. Pour chaque repère pris en compte, la similarité vaut exp(−d² / (2 A k²)), où d est la distance en pixels, A l’aire de référence en pixels carrés et k la tolérance sans unité du rôle. L’OKS de la paire est la moyenne des contributions.",
    steps: [
      { label: "Identifier les rôles", detail: "Comparer un moyeu avant au moyeu avant de la même instance. Une selle, une roue arrière et une roue avant ont des rôles différents même quand leurs positions sont proches." },
      { label: "Lire la visibilité annotée", detail: "Avec au moins un repère annoté, COCO retient les références où v > 0. Un point visible vaut 2, un point annoté mais occulté vaut 1, un point sans annotation vaut 0. Les deux premiers ont le même poids dans la moyenne." },
      { label: "Normaliser puis agréger", detail: "Dans computeOks, A vient du champ area de l’annotation et k vaut deux fois le sigma du rôle. L’évaluation en précision moyenne apparie ensuite les objets à plusieurs seuils d’OKS et agrège les détections classées par confiance.", lesson: "ap-detection" },
    ],
    example: "Sur un vélo fictif d’aire 400 px² avec une tolérance k = 0,2 choisie pour l’exercice, un moyeu décalé de 4 px contribue exp(−16/32) ≈ 0,607. Une selle exactement localisée contribue 1. Si ce sont les deux seuls repères annotés, l’OKS de la paire vaut environ 0,803.",
    caveat: "AKIS, l’extension aux parties et aux points étudiée dans la thèse, utilise une similarité interne où un rôle sans prédiction retenue peut sortir du dénominateur. L’aire de normalisation y est celle de la boîte annotée. Les images sans boîte prédite sont exclues de l’agrégation étudiée. Une instance comptabilisée sans point prédit peut en revanche contribuer zéro. La moyenne résultante et la proportion au-dessus d’un seuil portent sur ce sous-ensemble. Une AP COCO exige aussi un classement des détections et une accumulation précision–rappel.",
    aliases: ["Object Keypoint Similarity", "OKS", "keypoints", "visibilité annotée", "AKIS"],
    sources: [visionSources.coco, visionSources.pose], related: ["masque-instance", "ap-detection", "assignation-multitache"],
  },
  {
    id: "assignation-multitache", chapter: "these", title: "Assignation commune aux tâches",
    question: "Quelle annotation fournit à la fois la boîte, le masque et les attributs d’une position positive ?",
    definition: "Pendant l’entraînement, une tête dense émet une prédiction à de nombreuses positions. L’assignation choisit les positions positives et leur associe un indice d’instance annotée. Réutiliser cet indice pour toutes les branches rattache leurs cibles au même objet.",
    steps: [
      { label: "Classer les candidats", detail: "Pour chaque objet et chaque position admissible, TOOD combine le score s de la classe annotée et l’IoU u de la boîte prédite avec la boîte vraie. La métrique t = sᵅ × uᵝ permet de pondérer les deux critères.", lesson: "iou" },
      { label: "Résoudre les conflits", detail: "Retenir les meilleurs candidats par objet. Si deux objets réclament une même position, appliquer une règle explicite, par exemple garder le plus grand recouvrement. Plusieurs positions peuvent encore être attribuées au même objet." },
      { label: "Distribuer les cibles", detail: "Lire la boîte, le masque et les attributs à l’indice retenu. Chaque perte utilise ensuite sa cible et son propre indicateur d’annotation disponible. Ajouter un attribut supervisé ne demande pas forcément d’inclure son score dans la sélection des positifs." },
    ],
    example: "La position p est attribuée au vélo 7 à côté du vélo 9. Sa boîte et son masque viennent de l’annotation 7. Copier l’axe du vélo 9 parce qu’il est mieux reconnu à p donnerait une supervision contradictoire.",
    caveat: "L’indice commun garantit l’identité des cibles récupérées. Une erreur dans une annotation, un mauvais choix de positif ou une mauvaise prédiction reste possible. L’assignation d’entraînement utilise les annotations, indisponibles lors de la détection sur une nouvelle image.",
    aliases: ["task-aligned assignment", "TAL", "assignation multi-tâche", "TOOD"],
    sources: [visionSources.tood, visionSources.axes], related: ["iou", "appariement-hongrois", "masque-instance"],
  },
]
