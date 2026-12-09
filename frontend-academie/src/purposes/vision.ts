import type { Purpose } from '../types'

export const purposes = {
  pixel: {
    why: "Pour retrouver un détail dans une photo, il faut connaître à la fois sa couleur et l’endroit où elle a été mesurée. La grille de pixels associe ces deux informations.",
    use: "Sur deux photos alignées d’une pomme, lire le rouge au même point de la peau permet de suivre un reflet qui s’éclaircit.",
    source: "ACA-VIS-CS231N",
  },
  "canal-image": {
    why: "Deux fruits peuvent donner la même intensité de rouge et pourtant avoir des couleurs différentes. Des canaux séparés permettent à un filtre de comparer plusieurs composantes au même endroit.",
    use: "Soustraire le vert au rouge donne 60 pour un pixel de composantes 90 et 30, contre 5 pour 90 et 85. La seconde couleur présente une dominance rouge plus faible.",
    source: "ACA-VIS-CONV",
  },
  "filtre-convolutif": {
    why: "Un bord vertical et un bord horizontal peuvent présenter le même contraste. La disposition des poids du filtre permet de choisir dans quelle direction comparer les pixels.",
    use: "Sur le côté vertical d’une étiquette claire, soustraire la colonne de gauche à celle de droite révèle le contour. Comparer les lignes du haut et du bas peut donner zéro sur le même extrait.",
    source: "ACA-VIS-CONV",
  },
  convolution: {
    why: "Un objet peut apparaître partout dans le cadre. Faire glisser les mêmes poids sur l’image permet de chercher un motif à chaque position avec une seule règle apprise.",
    use: "Sur une rangée de pixels, la différence entre voisins repère le passage du fond sombre à une tablette claire. À pas un, décaler ce bord intérieur d’une case décale aussi le pic de réponse.",
    source: "ACA-VIS-CS231N",
  },
  "padding-image": {
    why: "Un filtre centré sur le bord de l’image devrait lire des pixels hors cadre. Le remplissage fixe les valeurs à employer pour y calculer une sortie.",
    use: "Sur une feuille uniformément claire, une moyenne avec un remplissage noir assombrit le bord. Prolonger la couleur du bord conserve ici la luminosité et permet d’identifier l’origine du liseré.",
    source: "ACA-VIS-CONV",
  },
  stride: {
    why: "Mesurer chaque position produit une carte dense. Augmenter le pas espace les centres de lecture et réduit le nombre de sorties, au risque de manquer certains détails.",
    use: "Sur une ligne sombre, un filtre d’un pixel lit seulement les positions paires avec un pas de deux et un départ à zéro. Un point blanc à la position trois disparaît de sa sortie.",
    source: "ACA-VIS-CONV",
  },
  "champ-recepteur": {
    why: "Avant d’attribuer une réponse à un détail de l’image, il faut savoir si ce détail peut l’influencer. Remonter les voisinages successifs délimite les pixels accessibles.",
    use: "Avec deux filtres successifs de trois pixels de côté, sans espacement et de pas un, un pixel situé à deux colonnes du centre peut influencer la sortie centrale. À trois colonnes, il reste hors de portée.",
    source: "ACA-VIS-RF",
  },
  "resolution-spatiale": {
    why: "Un petit objet peut occuper très peu de positions dans la grille. Une entrée plus détaillée fournit davantage d’échantillons au détecteur et lui demande de traiter une grille plus grande.",
    use: "Avec GTR-S préentraîné sur Objects365, passer de 640 à 1 280 pixels de côté augmente le score COCO des petits objets et la latence médiane sur RTX 4090. Le choix dépend de la cadence visée.",
    source: "ACA-VIS-GTR",
  },
  "profondeur-visuelle": {
    why: "Les premiers et les derniers blocs transforment différemment les mêmes régions. Prélever plusieurs profondeurs permet au détecteur de combiner ces descriptions tout en conservant la correspondance des positions.",
    use: "Dans GTR, suivre la même case aux blocs 4, 8 et 12 donne trois vecteurs à fusionner. Une différence entre eux provient des transformations traversées alors que la grille garde la même taille.",
    source: "ACA-VIS-GTR",
  },
  "patch-visuel": {
    why: "Traiter chaque pixel comme un élément de séquence allongerait fortement l’entrée du Transformer. ViT regroupe les pixels de chaque carré et projette leurs valeurs en un vecteur.",
    use: "Pour une photo de 224 pixels de côté, des patches non chevauchants de 16 pixels donnent 14 rangées de 14 vecteurs. Le modèle reçoit ainsi 196 éléments spatiaux avant l’ajout du jeton de classification.",
    source: "ACA-VIS-VIT",
  },
  "token-visuel": {
    why: "Un Transformer manipule une séquence alors qu’un détecteur doit situer ses observations sur une image. Conserver la correspondance entre token, ligne et colonne permet de reconstruire la carte.",
    use: "Sur deux lignes de trois patches rangés ligne par ligne, le cinquième token se trouve en deuxième ligne, deuxième colonne. Reformer trois lignes de deux déplacerait son signal vers le coin inférieur gauche.",
    source: "ACA-VIS-ECVIT-CODE",
  },
  stem: {
    why: "Une réduction brutale peut séparer des détails voisins entre deux patches. Le stem convolutionnel combine plusieurs voisinages qui se chevauchent tout en espaçant progressivement les positions de sortie.",
    use: "Dans l’expérience sur ECDet-M, remplacer la projection en carrés disjoints par quatre convolutions de dilation un améliore le score sur les petits objets. La largeur de voisinage compte dès l’entrée du réseau.",
    source: "ACA-VIS-EDGE",
  },
  "activation-visuelle": {
    why: "Deux réponses de signes opposés peuvent s’annuler alors qu’elles signalent chacune un contraste. Une activation comme ReLU permet de traiter différemment les valeurs positives et négatives avant de les combiner.",
    use: "Deux filtres donnent +4 et −4 sur un bord. Rectifier chaque réponse avant de les additionner donne 4. Additionner d’abord puis rectifier donne zéro et efface ce signal.",
    source: "ACA-VIS-ECVIT-CODE",
  },
  backbone: {
    why: "Localiser un objet et en dessiner le contour mobilisent des indices visuels communs. Un tronc partagé extrait ces indices avant que des branches spécialisées produisent leurs réponses.",
    use: "Pour passer des boîtes d’ECDet aux contours d’ECInsSeg, la branche de masque combine une carte spatiale et les requêtes d’objet. Sa qualité se vérifie en comparant ses pixels aux masques annotés.",
    source: "ACA-VIS-EDGE",
  },
  pyramide: {
    why: "Une petite pièce et son carton occupent des surfaces très différentes dans la même photo. Une pyramide donne au détecteur plusieurs espacements de grille pour les localiser.",
    use: "Sur une image de 640 pixels de côté, les niveaux de pas 8 et 32 offrent respectivement 80 et 20 positions par axe. Le niveau fin fournit davantage de centres pour situer la petite pièce.",
    source: "ACA-VIS-EDGE",
  },
  classification: {
    why: "Trier des photos par catégorie demande une décision pour l’ensemble de chaque image. Dans ViT, un jeton rassemble de l’information issue des patches pour alimenter cette décision.",
    use: "Pour classer des photos montrant chacune un seul fruit, retenir la catégorie la mieux notée permet de séparer pommes et poires sans avoir à annoter leurs contours.",
    source: "ACA-VIS-VIT",
  },
  detection: {
    why: "La présence d’une catégorie dans une image laisse ouverts le nombre d’objets et leur emplacement. Prédire une boîte et une classe par occurrence permet de répondre aux deux questions.",
    use: "Pour inventorier trois vélos sur un support, trois boîtes distinctes permettent de les compter et de les retrouver dans la photo. Une seule boîte englobante fusionnerait les trois emplacements.",
    source: "ACA-VIS-DETR",
  },
  segmentation: {
    why: "Une boîte autour d’une pièce ajourée englobe aussi le fond visible par les trous. Un masque indique quels pixels appartiennent à la pièce et permet d’en mesurer la surface visible.",
    use: "Sur une rondelle carrée de trois pixels de côté dont le centre est vide, le masque compte huit pixels de matière. La boîte seule en couvrirait neuf.",
    source: "ACA-VIS-MASK",
  },
  iou: {
    why: "Une boîte peut englober tout l’objet et beaucoup de fond. Diviser l’aire commune par l’aire totale couverte par les deux boîtes pénalise aussi bien les débordements que les parties manquantes.",
    use: "Deux carrés de dix pixels de côté décalés horizontalement de deux pixels ont une IoU de deux tiers. Pour cette paire, la localisation satisfait un seuil de 0,50 et échoue à 0,75.",
    source: "ACA-VIS-GIOU",
  },
  "ap-detection": {
    why: "Un inventaire peut retrouver les bons produits tout en plaçant de fausses alertes en tête. La précision moyenne tient compte de l’ordre des détections et des objets retrouvés à différents niveaux de rappel.",
    use: "Pour une pomme annotée, placer sa boîte correcte avant une fausse alerte améliore l’AP par rapport à l’ordre inverse, à classe, boîtes et seuil de recouvrement identiques.",
    source: "ACA-VIS-COCO",
  },
  "requete-objet": {
    why: "Le nombre d’objets varie d’une image à l’autre. Les requêtes fournissent au décodeur plusieurs hypothèses qu’il peut affiner séparément en consultant les caractéristiques de l’image.",
    use: "Sur un plateau portant deux poires, deux requêtes peuvent proposer la même classe avec des boîtes à des endroits différents. Les emplacements de requête restants peuvent correspondre au fond dans DETR.",
    source: "ACA-VIS-DETR",
  },
  "appariement-hongrois": {
    why: "Deux prédictions peuvent préférer la même annotation alors qu’une autre attend une correspondance. Minimiser le coût de toutes les paires disjointes attribue un rôle d’apprentissage à chaque prédiction retenue.",
    use: "Avec deux tasses voisines et deux boîtes candidates, comparer les deux affectations possibles. Réserver la boîte la plus polyvalente à la seconde tasse peut réduire le coût total.",
    source: "ACA-VIS-DETR",
  },
  "groupes-requetes": {
    why: "Un seul appariement donne peu de paires positives lorsqu’une image contient peu d’objets. Répéter l’appariement dans plusieurs groupes permet de superviser plusieurs prédictions avec chaque annotation.",
    use: "Pour deux objets, les trois groupes ordinaires de GTR peuvent fournir six paires positives pendant l’entraînement. À l’inférence, un seul groupe propose les boîtes, même sur une image contenant les mêmes deux objets.",
    source: "ACA-VIS-GTR",
  },
  "attention-visuelle": {
    why: "Un détail isolé peut être ambigu. Dans ECViT, l’attention globale permet à une position d’intégrer des informations provenant de régions éloignées avec des poids qui dépendent de leur contenu et de leur position.",
    use: "Sur une photo de tasse, le descripteur de l’anse peut ainsi intégrer celui du bord opposé. Pour comprendre cette contribution, examiner le poids de lecture et la valeur transmise par ce bord.",
    source: "ACA-VIS-ECVIT-CODE",
  },
  "rope-2d": {
    why: "Deux patches visuellement proches peuvent se trouver côte à côte ou à des extrémités de l’image. Tourner certaines composantes selon la ligne et la colonne rend leur décalage accessible au calcul d’attention.",
    use: "À contenus fixés, comparer deux patches sur la même ligne, puis déplacer le second d’une colonne. Dans ECViT, la nouvelle différence de phase peut changer leur score.",
    source: "ACA-VIS-ECVIT-CODE",
  },
  "registre-visuel": {
    why: "Certaines informations concernent toute la scène. Un registre offre aux blocs d’ECViT un vecteur supplémentaire pour échanger cette information, sans lui attribuer de coordonnées sur l’image.",
    use: "Pour reconstruire une carte de 40 par 40 patches après les blocs, retirer le registre des 1 601 vecteurs. Les 1 600 autres retrouvent alors chacun leur case.",
    source: "ACA-VIS-ECVIT-CODE",
  },
  ecdet: {
    why: "Relier des régions éloignées par attention devient coûteux sur une grille fine. Dans l’encodeur hybride d’ECDet, l’attention travaille sur la carte la plus grossière, puis la fusion redistribue son contexte aux niveaux plus fins.",
    use: "Pour une entrée de 256 pixels de côté, cet encodeur compare 64 positions au pas 32. Au pas 8, il devrait en comparer 1 024 entre elles.",
    source: "ACA-VIS-EDGE",
  },
  "gla-visuelle": {
    why: "Consulter séparément chaque patch déjà lu devient coûteux sur une grande image. La récurrence de GTR les résume dans une matrice et règle la part des anciennes informations qui y subsiste.",
    use: "Pour une mémoire réduite à une valeur de 10 et une nouvelle contribution de 3, conserver la moitié du passé donne 8. Conserver seulement un dixième donne 4.",
    source: "ACA-VIS-GTR",
  },
  "parcours-gtr": {
    why: "Une position située au début d’un parcours récurrent reçoit peu d’information de ce parcours. Changer le sens et l’axe de lecture entre blocs ouvre des chemins depuis d’autres régions.",
    use: "Sur une rangée de patches, le dernier peut transmettre une information au premier lors du parcours de droite à gauche. Lors du seul parcours de gauche à droite, cette information arriverait trop tard.",
    source: "ACA-VIS-GTR",
  },
  "spatial-swiglu": {
    why: "Deux voisins verticaux peuvent être éloignés dans la séquence de lecture. Dans GTR, une branche remet les tokens sur la grille et mélange les voisins immédiats, puis une porte module leur contribution.",
    use: "Avec un filtre qui recopie le même canal du patch de droite, une valeur voisine de 6 devient disponible au centre. Si la porte du centre vaut zéro, cette branche transmet zéro.",
    source: "ACA-VIS-GTR-SWIGLU",
  },
  "c2f-gtr": {
    why: "La dernière transformation d’une carte peut atténuer un indice encore présent plus tôt. Le C2f de GTR donne à sa projection finale accès aux branches initiales et aux résultats intermédiaires.",
    use: "À une échelle donnée, suivre un contour présent juste après la séparation des branches. Même si la dernière transformation l’atténue, la projection finale peut encore le lire sur la branche initiale.",
    source: "ACA-VIS-GTR-C2F",
  },
  gtr: {
    why: "Augmenter la résolution aide à représenter les petits objets, mais multiplie les comparaisons d’une attention globale. Le tronc de GTR combine des parcours récurrents et des filtres locaux pour contextualiser une grille dense.",
    use: "Passer d’une image de 640 à 1 280 pixels de côté quadruple les positions visitées à pas 16. L’état d’une tête conserve ses dimensions tandis que les cartes à traiter grandissent.",
    source: "ACA-VIS-GTR",
  },
  "distillation-edgecrafter": {
    why: "Un petit détecteur doit apprendre quels détails conserver. Pendant l’entraînement d’ECViT, les représentations d’un enseignant spécialisé donnent à l’élève des cibles visuelles pour chaque patch.",
    use: "Si deux couches de l’enseignant donnent 5 et 7 pour une composante, une projection unique de l’élève minimise la somme des deux écarts quadratiques en donnant 6. Le détecteur doit ensuite être évalué sur ses boîtes.",
    source: "ACA-VIS-EDGE",
  },
  "lars-edgecrafter": {
    why: "Un même taux d’apprentissage peut déplacer fortement certaines couches relativement à leurs poids. LARS ajuste le multiplicateur de chaque couche selon la taille de ses poids et de son gradient.",
    use: "À poids fixés, si le gradient double, le multiplicateur local simplifié est divisé par deux. Sans inertie ni régularisation, le déplacement garde alors la même amplitude.",
    source: "ACA-VIS-LARS",
  },
  "distillation-gtr": {
    why: "Pour localiser un objet, l’élève doit aussi placer les indices visuels au bon endroit. GTR compare les vecteurs finaux de l’élève et de l’enseignant patch par patch sur la même image.",
    use: "Si l’élève intervertit le patch du fruit et celui du fond, leur moyenne globale reste identique. La comparaison par position révèle l’échange dès que leurs descripteurs diffèrent.",
    source: "ACA-VIS-GTR",
  },
  "noyau-gtr": {
    why: "Calculer chaque état après le précédent limite le travail simultané sur GPU. Le noyau de GTR prépare des résumés par blocs de tokens, puis transmet aux blocs l’état dont dépendent leurs sorties.",
    use: "En coupant un parcours en deux, faire entrer dans la seconde moitié l’état laissé par la première. Repartir de zéro effacerait, par exemple, le signal d’une zone claire rencontrée avant la coupure.",
    source: "ACA-VIS-GTR",
  },
  "edgecrafter-gtr": {
    why: "La qualité et le coût d’un détecteur dépendent à la fois de son tronc et de son entraînement. Comparer ECDet et GTR à résolution et supervision comparables aide à interpréter leurs différences.",
    use: "À 640 pixels de côté, sans préentraînement du détecteur sur Objects365, le tableau de GTR indique 54,3 points d’AP pour ECDet-M et 54,0 pour GTR-M. Cette comparaison porte sur les détecteurs complets.",
    source: "ACA-VIS-GTR",
  },
  "mesures-vision": {
    why: "Un détecteur peut produire de bonnes boîtes et répondre trop lentement pour une application. Lire ensemble qualité, résolution et périmètre du chronométrage permet de juger les deux contraintes.",
    use: "Pour traiter un flux de caméra, partir de la médiane de passage avant publiée par GTR, puis mesurer aussi le transfert et l’attente dans l’application avant de fixer une cadence.",
    source: "ACA-VIS-GTR",
  },
  "pertes-detection": {
    why: "Une catégorie correcte peut s’accompagner d’une boîte trop large ou décalée. Des pertes distinctes sur la classe, les coordonnées et le recouvrement donnent au décodeur plusieurs signaux de correction.",
    use: "Décaler horizontalement de dix pixels deux boîtes initialement exactes, larges de vingt et de cent pixels. L’erreur sur le centre est identique, tandis que le recouvrement diminue davantage pour la boîte la plus étroite.",
    source: "ACA-VIS-GTR-CONFIG",
  },
  "profondeur-monoculaire": {
    why: "Une scène peut être correctement ordonnée du proche au lointain tout en présentant des distances erronées en mètres. Examiner l’effet de l’alignement précise quelle qualité géométrique mesure un score.",
    use: "Si une étagère à deux mètres est prédite à quatre mètres et que toutes les autres distances doublent aussi, un ajustement d’échelle corrige l’exemple. Une application de mesure doit également évaluer les distances brutes.",
    source: "ACA-VIS-GTR",
  },
  "orientation-axiale": {
    why: "Pour mesurer l’inclinaison d’un objet allongé, chacune de ses extrémités peut servir de départ. Traiter son axe comme une droite qui se répète après un demi-tour évite de compter deux fois la même orientation.",
    use: "Sur une photo de règles, deux grands côtés orientés à 179° et 1° sont presque parallèles. Leur écart axial est de 2°.",
    source: "ACA-THESE-CSL",
  },
  "direction-hierarchique": {
    why: "Une même étiquette de direction peut se présenter différemment selon l’axe projeté de l’objet. Une tête hiérarchique apprend des scores de direction propres à chaque axe.",
    use: "Sur des photos de vélos, évaluer la direction avec l’axe annoté, puis avec l’axe prédit. L’écart entre les deux scores indique l’effet du choix de l’axe sur la décision finale.",
    source: "ACA-THESE-MANUSCRIT",
  },
  "masque-instance": {
    why: "Lorsque deux objets de même catégorie se touchent, une couleur commune sur tous leurs pixels efface la frontière entre eux. Un masque par instance attribue un contour à chacun.",
    use: "Pour détourer deux tasses voisines, YOLACT combine les mêmes cartes de base avec des coefficients propres à chaque tasse. Un masque correct rattache ainsi les pixels de chaque anse à la bonne tasse.",
    source: "ACA-THESE-YOLACT",
  },
  "points-visibles-oks": {
    why: "Un écart de quatre pixels a plus de poids sur une petite pièce que sur une grande. L’OKS rapporte l’erreur à l’aire de l’objet et à la tolérance du repère annoté.",
    use: "Pour une selle annotée et un moyeu sans annotation, calculer la similarité sur la selle. Une fois le moyeu annoté, sa localisation contribue elle aussi à la moyenne.",
    source: "ACA-VIS-COCO",
  },
  "assignation-multitache": {
    why: "Sur une photo d’objets voisins, une position peut convenir à plusieurs instances. Réutiliser la même affectation pour la boîte, le masque et l’orientation évite de réunir des annotations appartenant à des objets différents.",
    use: "Si une position a été attribuée au vélo de gauche, sa branche d’orientation reçoit l’axe de ce vélo, même si sa prédiction ressemble davantage à celui de droite.",
    source: "ACA-THESE-MANUSCRIT",
  },
  "descripteur-attenuation": {
    why: "Une intensité basse peut être ordinaire pour une pièce sombre. Comparer les mesures de la pièce à celles d’une référence comparable donne un sens à l’écart d’apparence que le modèle doit apprendre.",
    use: "Une rondelle mesurée à 60 en niveaux de gris donne un rapport de 0,75 avec une référence à 80. Avant d’interpréter ce rapport, vérifier quelle rondelle de référence a servi à l’annotation.",
    source: "ACA-THESE-MANUSCRIT",
  },
  "jeu-de-selection": {
    why: "Essayer plusieurs réglages favorise celui qui convient au jeu consulté, parfois par hasard. Réserver d’autres observations jusqu’au choix final permet d’estimer la performance du réglage retenu.",
    use: "Choisir un seuil de classification sur un premier lot de feuilles, le fixer, puis compter les réponses correctes sur un nouveau lot. Le second score évalue la décision déjà prise.",
    source: "ACA-THESE-CAWLEY",
  },
  "comparaison-appariee": {
    why: "Deux entraînements peuvent différer simplement parce qu’ils ont reçu des exemples différents. Tester les deux méthodes sur les mêmes partitions permet de mesurer leur écart dans chaque condition.",
    use: "Si une méthode gagne deux puis trois points, mais en perd deux sur une troisième partition, son avantage moyen est d’un point. Garder les trois paires rend visible la condition où elle recule.",
    source: "ACA-THESE-BOUTHILLIER",
  },
  "choix-du-checkpoint": {
    why: "Les différentes sorties d’un modèle peuvent culminer à des époques différentes. Une règle de sélection explicite désigne un fichier de poids dont toutes les performances peuvent être mesurées ensemble.",
    use: "Un classifieur atteint son meilleur score sur les formes aux époques quatre et six. Si la règle retient la première époque en cas d’égalité, le score de couleur à rapporter est celui de l’époque quatre.",
    source: "ACA-THESE-DETECTRON2-CHECKPOINT",
  },
  "metrique-par-sortie": {
    why: "Certaines vignettes renseignent la forme d’un objet sans donner sa couleur. Un dénominateur propre à chaque sortie évite de transformer des annotations manquantes en erreurs du modèle.",
    use: "Neuf formes justes sur douze donnent 75 %, une couleur juste sur quatre donne 25 %. Indiquer les effectifs rappelle qu’une seule réponse de couleur suffit ici à déplacer son taux de 25 points.",
    source: "ACA-VIS-COCO",
  },
  fedavg: {
    why: "Plusieurs sites disposent d’exemples utiles sans les réunir au même endroit. FedAvg entraîne une copie locale du modèle sur chaque site participant, puis combine les paramètres selon leurs effectifs.",
    use: "Un client avec deux exemples renvoie un paramètre égal à 2, un autre avec six exemples renvoie 6. Leur moyenne pondérée donne 5 pour le prochain tour.",
    source: "ACA-THESE-FEDAVG",
  },
  "pas-locaux": {
    why: "Une synchronisation demande un échange entre sites. Effectuer plusieurs mises à jour locales avant une moyenne réduit le nombre d’échanges pour un même nombre de mises à jour par site.",
    use: "Comparer quatre tours de trois pas à deux tours de six pas. Chaque client effectue douze mises à jour dans les deux cas, mais le second calendrier ne réunit les copies que deux fois.",
    source: "ACA-THESE-FEDAVG",
  },
  "derive-clients": {
    why: "Avec des données différentes, chaque site peut améliorer son propre score en s’éloignant du meilleur modèle commun. Les pas locaux successifs amplifient parfois cet écart avant la prochaine moyenne.",
    use: "Comparer deux pas locaux par site à deux pas synchronisés à partir des mêmes poids. Évaluer les modèles obtenus sur le même objectif global révèle si l’entraînement séparé a dégradé le résultat.",
    source: "ACA-THESE-SCAFFOLD",
  },
  fedprox: {
    why: "Un site dont les exemples sont atypiques peut beaucoup déplacer les poids pendant son tour. FedProx ajoute à sa perte une pénalité qui augmente avec la distance aux poids reçus.",
    use: "En partant des mêmes poids, comparer deux pas locaux avec et sans pénalité. Mesurer la distance parcourue, puis la qualité du modèle agrégé, permet de voir si freiner ce déplacement a aidé.",
    source: "ACA-THESE-FEDPROX",
  },
  "statistiques-batchnorm": {
    why: "Deux sites peuvent observer les mêmes classes sous des éclairages différents. La moyenne et la variance utilisées par BatchNorm influencent alors la réponse du modèle sur chaque site.",
    use: "Prendre des chiffres manuscrits et des chiffres photographiés. Comparer une normalisation commune à des couches BatchNorm propres à chaque site, puis compter les chiffres reconnus séparément dans chaque domaine.",
    source: "ACA-THESE-FEDBN",
  },
  "moyenne-chiffree-ckks": {
    why: "Des ateliers peuvent vouloir calculer un déplacement moyen sans révéler leurs mesures individuelles au serveur. CKKS lui permet de combiner les coordonnées chiffrées avec des poids publics.",
    use: "Pour des déplacements de 2 et 10 millimètres pondérés à trois quarts et un quart, la référence en clair vaut 4 millimètres. La comparer au résultat déchiffré permet de mesurer l’erreur d’approximation.",
    source: "ACA-THESE-TENSEAL",
  },
  "separation-des-cles": {
    why: "Le service qui additionne des contributions chiffrées peut accomplir ce calcul avec des clés publiques. Confier la clé secrète à une autorité distincte permet d’encadrer quels résultats sont rendus lisibles et à qui.",
    use: "Si la règle exige trois ateliers pour remettre un total, deux contributions permettent déjà une somme chiffrée. L’autorité attend la troisième avant d’autoriser la remise du total.",
    source: "ACA-THESE-MANUSCRIT",
  },
  "mediane-geometrique": {
    why: "Une mesure très éloignée peut déplacer fortement une moyenne. Chercher le point qui minimise la somme des distances donne un centre moins sensible à l’amplitude d’une valeur isolée.",
    use: "Trois ateliers placent le même repère sur une ligne à 0, 1 et 20 millimètres. La moyenne est à 7 millimètres. La médiane géométrique est à 1 millimètre, entre les deux observations extrêmes.",
    source: "ACA-THESE-WEISZFELD",
  },
  "confidentialite-differentielle": {
    why: "Publier un total peut renseigner sur la participation d’un atelier. La confidentialité différentielle borne ce que l’ajout ou le retrait d’une unité protégée peut changer dans les probabilités des résultats publiés.",
    use: "Pour publier un décompte de tâches une seule fois, plafonner chaque atelier à trois tâches borne son influence à trois. Cette borne sert à dimensionner le bruit selon la garantie choisie.",
    source: "ACA-THESE-NIST-DP",
  },
} satisfies Record<string, Purpose>
