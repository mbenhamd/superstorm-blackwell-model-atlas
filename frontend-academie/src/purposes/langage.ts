import type { Purpose } from '../types'

export const purposes = {
  scalaire: {
    why: "Pour suivre l’erreur d’un lot au fil de l’entraînement, il faut résumer plusieurs erreurs en une grandeur comparable d’un lot à l’autre. Une moyenne donne un scalaire.",
    use: "Deux exemples ont des erreurs de 2 et 6. La courbe de l’erreur moyenne affiche un seul point, à 4. Pour retrouver lequel des deux exemples pose problème, il faut garder les valeurs individuelles.",
    source: "ACA-LNG-ALG",
  },
  vecteur: {
    why: "Deux observations peuvent avoir la même moyenne et différer par l’emplacement d’un détail. Un vecteur conserve l’ordre des mesures pour qu’un calcul puisse exploiter leur position.",
    use: "Deux pixels d’intensités 20 puis 80 donnent le même total que 80 puis 20. Si l’on soustrait l’intensité de gauche à celle de droite, le signe distingue le passage du sombre au clair du passage inverse.",
    source: "ACA-LNG-ALG",
  },
  matrice: {
    why: "Une même entrée peut servir à calculer plusieurs grandeurs. Dans une matrice, chaque ligne indique quels coefficients appliquer aux mêmes coordonnées pour obtenir une sortie particulière.",
    use: "Pour deux intensités 3 et 5, la ligne [1, 1] donne leur somme, 8. La ligne [−1, 1] mesure leur écart, 2. Empiler ces lignes fournit les deux mesures en un seul produit.",
    source: "ACA-LNG-ALG",
  },
  tenseur: {
    why: "Dans un lot de phrases, le numéro de phrase, la position du token et la coordonnée de sa représentation répondent à trois questions différentes. Un axe pour chacun permet de retrouver une valeur précise.",
    use: "Si les axes sont [phrase, position, canal], fixer les deux premiers indices extrait toutes les coordonnées d’une position. Fixer seulement le premier extrait les représentations de toute la phrase.",
    source: "ACA-LNG-ALG",
  },
  axes: {
    why: "Veut-on une intensité moyenne par image ou une intensité moyenne par pixel sur tout le lot ? Le choix des axes à réduire décide quelle information on garde.",
    use: "Dans un lot d’images en niveaux de gris, moyenner hauteur et largeur donne une luminosité par image. Pour repérer un coin sombre en moyenne, moyenner seulement l’axe du lot conserve la carte des emplacements.",
    source: "ACA-LNG-ALG",
  },
  lot: {
    why: "Les mêmes poids s’appliquent à de nombreux exemples. Les ranger dans un lot permet de calculer leurs prédictions ensemble tout en gardant une ligne par exemple.",
    use: "Un classifieur de dix catégories reçoit quatre images. Sa sortie doit contenir quatre séries de dix scores. Repérer la catégorie de score maximal dans chaque série donne quatre prédictions à comparer aux étiquettes.",
    source: "ACA-LNG-CLASS",
  },
  poids: {
    why: "Toutes les mesures d’entrée ne contribuent pas de la même façon à une prédiction. Un coefficient appris permet à chaque mesure de peser plus ou moins, voire dans le sens opposé.",
    use: "Dans un score égal à trois fois la première mesure moins la seconde, augmenter la première d’une unité ajoute trois points. Augmenter seulement la seconde en retire un.",
    source: "ACA-LNG-REGR",
  },
  biais: {
    why: "Une grandeur peut avoir une valeur de départ même quand toutes les entrées valent zéro. Un biais permet à la couche d’apprendre ce niveau indépendamment de la pente.",
    use: "Pour représenter un tarif de 4 € au départ puis 2 € par kilomètre, le coefficient de distance vaut 2 et le biais vaut 4. Un trajet de 3 km coûte alors 10 €.",
    source: "ACA-LNG-REGR",
  },
  "projection-affine": {
    why: "Un bloc peut recevoir davantage de coordonnées que le suivant n’en attend. Une couche affine apprend à les recombiner en un vecteur de la largeur voulue, avec les mêmes paramètres à chaque position.",
    use: "Pour transformer cinq vecteurs de huit coordonnées en cinq vecteurs de trois, on applique cinq fois la même matrice de trois lignes et huit colonnes. Les cinq positions restent distinctes.",
    source: "ACA-LNG-ATTN",
  },
  "produit-scalaire": {
    why: "Comment classer plusieurs passages selon la question posée ? Le produit scalaire attribue un score à chacun. Le vecteur de la question détermine quelles coordonnées du passage pèsent dans le résultat.",
    use: "Une question représentée par [0, 2] donne 6 au passage [1, 3] et 2 au passage [9, 1]. La première coordonnée du second passage a beau être grande, la question lui attribue un poids nul.",
    source: "ACA-LNG-DPR",
  },
  "somme-ponderee": {
    why: "Une position peut avoir besoin d’informations réparties entre plusieurs autres positions. En attention, la somme pondérée permet à chacune de contribuer à proportion de son coefficient.",
    use: "Deux valeurs scalaires valent 0 et 10. Même si la première reçoit 80 % du poids, la sortie vaut 2. Pour expliquer ce résultat, il faut lire les valeurs transportées en plus des poids d’attention.",
    source: "ACA-LNG-ATTN",
  },
  softmax: {
    why: "Des scores peuvent être négatifs et leur somme arbitraire. Softmax les transforme en parts d’un même total pour pouvoir comparer les chances des candidats.",
    use: "Deux sorties de scores −4 et −4 sont à égalité. S’il n’y a que ces deux candidats, chacun reçoit la moitié de la probabilité. Donner dix points de plus aux deux conserve ce partage.",
    source: "ACA-LNG-CLASS",
  },
  activation: {
    why: "Empiler uniquement des couches affines laisse chaque sortie varier avec une pente constante le long d’une droite. Une activation comme ReLU permet à une unité de ne réagir qu’au-delà d’un seuil.",
    use: "Pour détecter une hausse entre deux pixels voisins, appliquer ReLU à « droite moins gauche ». Un passage de 20 à 80 donne 60, tandis que le bord de sens inverse donne zéro.",
    source: "ACA-LNG-MLP",
  },
  normalisation: {
    why: "Le niveau moyen des canaux peut varier d’un token à l’autre. LayerNorm recentre chaque vecteur et en ajuste l’échelle pour exprimer le contraste entre ses canaux sur une base commune.",
    use: "Les vecteurs [1, 3] et [6, 8] diffèrent d’une constante. Après soustraction de leurs moyennes respectives, tous deux donnent [−1, 1]. Avec les mêmes paramètres, leurs sorties de LayerNorm coïncident.",
    source: "ACA-LNG-LAYERNORM",
  },
  residuel: {
    why: "Une sous-couche peut n’avoir qu’un détail à modifier dans la représentation d’un token. Ajouter sa sortie à l’entrée lui permet de calculer la correction tout en transmettant directement les coordonnées déjà utiles.",
    use: "À l’entrée [4, 2], une branche ajoute [0, −1]. Juste après l’addition, la première coordonnée vaut toujours 4 et la seconde vaut 1. Une normalisation ultérieure agit sur cette nouvelle paire.",
    source: "ACA-LNG-ATTN",
  },
  octet: {
    why: "Un caractère affiché peut occuper plusieurs octets. Distinguer les deux unités évite de couper une séquence UTF-8 au milieu d’un caractère lors de la lecture d’un texte.",
    use: "Dans « café » avec un é précomposé, les trois premières lettres occupent trois octets et le é en occupe deux. Garder les quatre premiers octets laisse le é incomplet.",
    source: "ACA-LNG-UTF8",
  },
  token: {
    why: "Le modèle réserve une position à chaque occurrence issue du découpage. Compter les tokens permet donc de savoir quelle place occupe une entrée, même si plusieurs occurrences désignent le même symbole.",
    use: "Si le tokeniseur renvoie [12, 12, 7] pour un court refrain, il faut trois positions pour le traiter. Compter les identifiants distincts n’en donnerait que deux.",
    source: "ACA-LNG-TOK",
  },
  "sous-mot": {
    why: "Un vocabulaire de mots entiers devrait réserver une entrée à chaque forme rare. Des morceaux réutilisables permettent d’écrire une forme nouvelle dès lors que ses morceaux sont connus.",
    use: "Avec les unités « re », « chant » et « er », un petit vocabulaire peut écrire « rechanter » en trois positions. Il n’a pas besoin d’une entrée supplémentaire pour le verbe entier.",
    source: "ACA-LNG-BPE",
  },
  bpe: {
    why: "Partir des caractères couvre beaucoup de formes mais allonge les séquences. BPE consacre des entrées aux paires récurrentes pour raccourcir les mots qui les contiennent.",
    use: "Si BPE a appris « l » avec « a » puis « a » avec « c », il segmente « lac » en [la, c]. La première fusion consomme le « a » dont la seconde aurait besoin.",
    source: "ACA-LNG-BPE",
  },
  tokeniseur: {
    why: "Pour retrouver les vecteurs appris par un modèle, le texte doit subir la préparation et le découpage associés à son vocabulaire. Une différence de normalisation peut changer les identifiants avant même le calcul neuronal.",
    use: "Si « Été » et « été » reçoivent les mêmes identifiants, examiner si le tokeniseur convertit d’abord les majuscules en minuscules. Cette opération suffit ici à effacer la différence.",
    source: "ACA-LNG-TOK",
  },
  vocabulaire: {
    why: "Le nombre de symboles utilisables détermine quelles entrées le modèle peut représenter et quels choix sa tête de sortie doit pouvoir distinguer. L’inventaire sert à vérifier les dimensions de ces tables.",
    use: "Si un nouveau symbole reçoit l’identifiant 100 et que les seules lignes disponibles vont de 0 à 99, sa représentation manque. Ajouter son orthographe au dictionnaire ne crée pas la ligne correspondante.",
    source: "ACA-LNG-GPT",
  },
  "identifiant-token": {
    why: "Le tokeniseur et le modèle communiquent par des adresses entières. Un désaccord sur la signification d’une seule adresse suffit à remplacer l’entrée voulue par un autre vecteur.",
    use: "Après un changement de tokeniseur, comparer l’adresse de « rive » dans les deux dictionnaires. Si sa nouvelle adresse désigne l’ancien vecteur de « lune », la substitution se produit avant la première couche.",
    source: "ACA-LNG-GPT",
  },
  "tokens-speciaux": {
    why: "Une liste de tokens doit indiquer où finit la question et où commence la réponse. BERT utilise un séparateur pour délimiter les segments et réserve une position à la classification de la paire.",
    use: "Dans « [CLS] Qui vient ? [SEP] Léa vient. [SEP] », le premier [SEP] marque la fin de la question. Ces trois marqueurs occupent eux aussi des positions.",
    source: "ACA-LNG-BERT",
  },
  embedding: {
    why: "Le numéro d’un token permet de le retrouver, mais sa valeur ne dit rien de ses propriétés. Une table apprise fournit les coordonnées que les couches suivantes peuvent combiner.",
    use: "Si les deux « le » de « le chat suit le chien » ont le même identifiant, ils lisent la même ligne. Leurs rôles différents peuvent apparaître dans les états calculés ensuite.",
    source: "ACA-LNG-ATTN",
  },
  padding: {
    why: "Pour mettre des phrases de longueurs différentes dans une grille rectangulaire, il faut ajouter des cases. Les masquer empêche les positions utiles de leur attribuer une partie de leur attention.",
    use: "Une phrase de trois tokens rejoint une phrase de cinq. Avec remplissage à droite et 1 pour un token valide, son masque devient [1, 1, 1, 0, 0]. L’attention exclut les deux clés ajoutées.",
    source: "ACA-LNG-PAD",
  },
  "masque-causal": {
    why: "À l’entraînement, le texte entier est disponible. Masquer les positions futures permet de calculer plusieurs prédictions ensemble sans dévoiler leur cible.",
    use: "Dans « Léa prend le train », la sortie après « le » doit prédire « train ». Si sa ligne d’attention accède déjà à « train », le résultat peut venir d’une fuite. Vérifier la case future du masque.",
    source: "ACA-LNG-ATTN",
  },
  contexte: {
    why: "Quand la longueur totale est bornée, chaque passage ajouté à la question prend de la place sur la réponse possible. Compter l’entrée complète permet de réserver une marge de génération.",
    use: "Avec une limite de 100 tokens et une réponse prévue de 20 tokens, messages et marqueurs doivent tenir dans 80. S’ils en occupent 86, retirer au moins six tokens d’entrée libère la marge voulue.",
    source: "ACA-LNG-GEN",
  },
  encodeur: {
    why: "Pour interpréter un mot, l’indice décisif peut arriver après lui. Un encodeur bidirectionnel intègre le contexte de droite comme de gauche dans la représentation que lira la tête de classification.",
    use: "Comparer l’état de « souris » dans « une souris sans fil » et « une souris grise ». Le même mot reçoit à droite des indices différents sur le sens à retenir.",
    source: "ACA-LNG-BERT",
  },
  decodeur: {
    why: "La fin d’une phrase dépend des mots déjà produits. Conditionner chaque prédiction sur le préfixe choisi permet de construire une réponse dont la longueur est inconnue.",
    use: "Après « Les », choisir « trains » crée le préfixe « Les trains ». Pour évaluer la suite « arrivent », lire la distribution après « Les trains ». Celle calculée après « Les » correspond à une autre étape.",
    source: "ACA-LNG-GPT",
  },
  "encodeur-decodeur": {
    why: "En traduction, la phrase source est connue, alors que la cible se construit mot à mot. L’attention croisée permet au décodeur de consulter toute la source à chaque position de sortie.",
    use: "Pour traduire « une maison rouge » en « a red house », le décodeur peut consulter « rouge » dès qu’il doit produire « red », malgré le changement d’ordre.",
    source: "ACA-LNG-ATTN",
  },
  perte: {
    why: "Pour ajuster des poids, il faut préciser quelles erreurs comptent et combien elles coûtent. Une perte quadratique évite que des erreurs de signes opposés s’annulent et donne davantage de poids aux grands écarts.",
    use: "Deux livraisons arrivent l’une avec deux minutes d’avance et l’autre avec deux minutes de retard. L’erreur signée moyenne vaut zéro, mais la moyenne des erreurs au carré vaut quatre minutes carrées.",
    source: "ACA-LNG-REGR",
  },
  "entropie-croisee": {
    why: "Compter les bonnes réponses laisse invisible la probabilité accordée à la cible. L’entropie croisée pénalise particulièrement une prédiction qui juge la bonne réponse très improbable.",
    use: "Deux classifieurs se trompent sur la même photo. Le premier attribue 40 % à la bonne classe, le second 1 %. Leurs pertes respectives valent environ 0,92 et 4,61 avec le logarithme naturel, malgré un même échec de classement.",
    source: "ACA-LNG-CLASS",
  },
  gradient: {
    why: "Même avec un seul poids, la valeur de la perte ne dit pas dans quel sens les modifier. Le gradient donne la sensibilité locale de la perte à chaque poids.",
    use: "Avec une dérivée de +3, diminuer le poids de 0,01 devrait réduire la perte d’environ 0,03, si les autres poids restent fixes. Un écart important invite à vérifier la dérivée et la taille du pas.",
    source: "ACA-LNG-REGR",
  },
  retropropagation: {
    why: "Un même poids peut affecter la perte par plusieurs chemins. Remonter le calcul permet de réutiliser les dérivées intermédiaires et de réunir les contributions dues à ce poids.",
    use: "Si deux branches utilisant le même poids renvoient respectivement +3 et −1 comme contributions à sa dérivée, le gradient du poids vaut +2. Garder seulement la dernière branche ferait choisir le sens opposé.",
    source: "ACA-LNG-BACKPROP",
  },
  sgd: {
    why: "Attendre de parcourir tout le corpus avant de modifier les poids peut coûter cher. La descente stochastique estime un gradient sur un mini-lot et peut avancer dès ce lot traité.",
    use: "Deux exemples donnent, au même poids, des gradients +6 et −2. Avec une perte moyenne, le gradient du lot est +2. Un taux de 0,1 fait donc passer un poids de 1 à 0,8.",
    source: "ACA-LNG-REGR",
  },
  adamw: {
    why: "Les gradients de deux poids peuvent avoir des amplitudes très différentes. AdamW adapte leurs pas à cet historique et règle séparément la décroissance des poids.",
    use: "Deux poids positifs égaux, avec les mêmes réglages, diminuent autant sous le seul effet de la décroissance. Si leur variation totale diffère, examiner les moyennes des gradients et celles de leurs carrés.",
    source: "ACA-LNG-ADAMW",
  },
  preentrainement: {
    why: "Il existe de grandes quantités de texte sans réponse annotée pour chaque phrase. Prendre le token suivant comme cible transforme ce texte en exemples dont le corrigé se trouve déjà dans le corpus.",
    use: "Si un extrait est découpé en cinq tokens, utiliser chacun des quatre premiers préfixes pour prévoir le token suivant donne quatre prédictions à évaluer, sans demander à quelqu’un d’étiqueter l’extrait.",
    source: "ACA-LNG-GPT",
  },
  "teacher-forcing": {
    why: "Le texte de référence fournit déjà tous les préfixes nécessaires à l’entraînement. Un décodeur causal peut les traiter ensemble et recevoir un signal à chaque position.",
    use: "Dans « la gare ferme », le modèle préfère peut-être « porte » à « gare ». La perte sur « ferme » utilise tout de même « la gare ». Générer depuis « la porte » révèle l’effet de cette erreur.",
    source: "ACA-LNG-ATTN",
  },
  "fine-tuning": {
    why: "Un modèle préentraîné peut connaître le sujet d’une question tout en répondant dans un format peu utile. Des démonstrations lui indiquent quelles réponses produire pour la tâche.",
    use: "Pour trier des courriels, ajuster les poids sur des exemples étiquetés « facture » ou « livraison ». Vérifier ensuite sur d’autres courriels si le modèle choisit le bon libellé et respecte ce format.",
    source: "ACA-LNG-RLHF",
  },
  lora: {
    why: "Adapter une grande projection peut imposer d’ajuster des millions de coefficients. À rang assez faible, LoRA apprend la correction dans deux matrices plus petites.",
    use: "Pour une projection de 100 entrées vers 100 sorties au rang 2, les deux facteurs totalisent 400 coefficients à ajuster. Les 10 000 poids de départ restent nécessaires au calcul de la sortie.",
    source: "ACA-LNG-LORA",
  },
  preferences: {
    why: "Plusieurs réponses peuvent satisfaire la même consigne. Demander laquelle respecte mieux le critère choisi fournit un signal d’apprentissage même lorsqu’il est difficile de rédiger une réponse de référence unique.",
    use: "Deux résumés décrivent le même article. Si l’évaluateur préfère celui qui conserve la conclusion, garder la consigne et les deux textes en indiquant son choix. La paire peut servir à entraîner un modèle de préférence.",
    source: "ACA-LNG-RLHF",
  },
  rlhf: {
    why: "Faire classer chaque nouvelle réponse pendant l’entraînement demanderait un jugement humain à chaque fois. Dans InstructGPT, un modèle de récompense apprend sur des classements puis fournit un score aux réponses produites pendant l’ajustement.",
    use: "Quand la récompense prédite augmente, examiner aussi la pénalité d’écart à la politique de référence. Si la récompense augmente d’un point et la pénalité de deux, leur différence baisse d’un point.",
    source: "ACA-LNG-RLHF",
  },
  dpo: {
    why: "DPO exploite directement des paires de réponses classées. La comparaison avec une politique de référence permet de mesurer à quel point le générateur accentue la préférence observée.",
    use: "Si les deux politiques jugent chacune la réponse préférée trois fois aussi probable que la réponse rejetée, leurs rapports coïncident. La marge DPO vaut alors zéro.",
    source: "ACA-LNG-DPO",
  },
  distillation: {
    why: "Le nom de la classe gagnante efface les hésitations entre les autres classes. Des probabilités transmettent à l’élève un signal plus détaillé sur chaque exemple.",
    use: "Sur un chiffre manuscrit, l’enseignant propose surtout « 3 », puis « 8 » et rarement « 1 ». L’élève peut apprendre que « 8 » est la confusion la plus plausible, ce que l’étiquette « 3 » seule ne lui indiquait pas.",
    source: "ACA-LNG-DISTILL",
  },
  mtp: {
    why: "Deux préfixes peuvent annoncer le même prochain token mais des suites différentes. Superviser plusieurs horizons incite le tronc commun à garder des indices utiles au-delà du premier token.",
    use: "Dans la méthode à têtes indépendantes de l’atelier, supposons un token par mot. Depuis « le chat », une tête apprend à prévoir « se » et l’autre « cache », avant d’avoir vu « se ».",
    source: "ACA-LNG-MTP",
  },
  logits: {
    why: "Pour expliquer un choix de génération, il faut retrouver quels tokens le modèle favorisait avant le tirage et les filtres. La dernière projection fournit leurs scores.",
    use: "Si « oui » reçoit 3 et « non » reçoit 1, « oui » arrive devant « non ». Pour calculer sa probabilité, il faut aussi connaître les autres scores admis et la température.",
    source: "ACA-LNG-GPT",
  },
  echantillonnage: {
    why: "Plusieurs suites peuvent convenir au même début de phrase. Des tirages successifs à partir du même préfixe peuvent donner des continuations différentes tout en favorisant les tokens les plus probables.",
    use: "Si « bonjour » et « salut » se partagent le prochain pas à 70 % et 30 %, un tirage peut commencer par « salut ». La suite doit alors être calculée à partir de ce mot effectivement produit.",
    source: "ACA-LNG-NUCLEUS",
  },
  glouton: {
    why: "Pour examiner le premier choix du modèle à chaque position, le décodage glouton évite le hasard du tirage. Cela permet de remonter à la première décision qui a infléchi une réponse.",
    use: "Si « mardi » et « jeudi » sont en tête et que « mardi » devance « jeudi » de 0,01, le glouton prend « mardi ». Cette faible avance détermine le préfixe du pas suivant.",
    source: "ACA-LNG-GEN",
  },
  temperature: {
    why: "Parfois on souhaite conserver le classement des candidats tout en laissant davantage de chances aux seconds choix. Une température plus élevée rapproche leurs probabilités avant le tirage.",
    use: "Deux candidats ont des probabilités dans un rapport de 9 contre 1 à température 1. À température 2, ce rapport devient 3 contre 1. Avant tout filtre, le second passe de 10 % à 25 %.",
    source: "ACA-LNG-DISTILL",
  },
  "top-k": {
    why: "Un grand vocabulaire laisse une chance à de nombreux candidats mal classés. Top-k restreint le tirage aux candidats les mieux classés, même lorsque les suivants ont un score presque identique.",
    use: "Quatre tokens reçoivent 40 %, 30 %, 20 % et 10 %. Avec k égal à 2, le troisième est exclu et le premier obtient quatre chances sur sept après redistribution.",
    source: "ACA-LNG-NUCLEUS",
  },
  "top-p": {
    why: "Les probabilités sont parfois concentrées sur un mot, parfois dispersées. Top-p adapte la taille de la liste à chaque pas en gardant une part minimale de la masse totale.",
    use: "Au seuil de 80 %, un favori à 85 % suffit. Si les premiers pèsent 40 %, 25 % et 20 %, le filtre doit garder les trois pour franchir ce même seuil.",
    source: "ACA-LNG-NUCLEUS",
  },
  eos: {
    why: "Une réponse courte peut être achevée ou avoir été coupée. Distinguer l’émission du marqueur de fin de l’épuisement du budget aide à expliquer pourquoi le texte s’arrête à cet endroit.",
    use: "Si une phrase s’interrompt, examiner les identifiants générés. Quand tous les pas autorisés ont été utilisés sans marqueur de fin ni autre condition d’arrêt, la limite de longueur explique la coupure.",
    source: "ACA-LNG-GEN",
  },
  fragment: {
    why: "Chercher un fait dans un long document peut ramener beaucoup de texte superflu. Indexer des passages resserre la lecture, au risque de séparer un fait de sa condition.",
    use: "Si « le dimanche » et « fermeture à 13 h » tombent dans deux fenêtres distinctes, aucun de ces passages ne justifie seul l’horaire dominical. Déplacer la frontière peut réunir les deux informations.",
    source: "ACA-LNG-DPR",
  },
  "embedding-passage": {
    why: "Des paragraphes de longueurs différentes doivent pouvoir être comparés à la même question. L’encodeur ramène chacun à un vecteur de taille fixe que l’on peut indexer.",
    use: "Dans DPR, encoder ensemble « Gare » et « Le quai est fermé » représente le passage avec son titre. Garder son identifiant permet ensuite de retrouver le texte dont le vecteur a obtenu un bon score.",
    source: "ACA-LNG-DPR",
  },
  "recherche-dense": {
    why: "Relire tout le corpus pour chaque question répéterait le même travail. Une fois les passages encodés, il suffit d’encoder la nouvelle question pour chercher des vecteurs compatibles.",
    use: "Si la réponse manque dans les cinq passages transmis au lecteur, retrouver le rang du passage pertinent. S’il est sixième, élargir la liste à six le rend accessible au lecteur, avec un passage de plus à traiter.",
    source: "ACA-LNG-DPR",
  },
  reranker: {
    why: "Une recherche peut trouver le bon sujet sans placer la réponse en tête. Relire chaque candidat avec la question aide à repérer des détails comme le rôle des personnes.",
    use: "Pour « Qui prête le vélo à Léa ? », « Léa le prête à Paul » inverse les rôles. Si les deux passages figurent parmi les candidats, le reclasseur peut lui préférer « Paul le prête à Léa ».",
    source: "ACA-LNG-RERANK",
  },
  rag: {
    why: "Un modèle peut ignorer un fait local ou révisé. Rechercher un passage au moment de la question permet au générateur de s’appuyer sur un document que l’on peut relire.",
    use: "Si le passage récupéré annonce une fermeture à 13 h et la réponse indique 15 h, la bonne information était déjà disponible. Examiner comment la réponse a exploité le passage.",
    source: "ACA-LNG-RAG",
  },
  outils: {
    why: "Un assistant peut comprendre une demande de calcul sans produire lui-même un résultat fiable. Une demande structurée permet à l’application de confier l’opération à une fonction et de transmettre le résultat au modèle.",
    use: "Pour convertir 1,25 km en mètres, vérifier l’argument, exécuter la conversion et transmettre 1 250 comme résultat de l’outil. Le modèle dispose alors d’un résultat à annoncer.",
    source: "ACA-LNG-CHAT",
  },
  conversation: {
    why: "Un message comme « et demain ? » ne contient ni le sujet ni le lieu auxquels il renvoie. Les tours précédents et leurs rôles permettent d’interpréter cette demande.",
    use: "Après une question sur la météo à Lyon, inclure le premier échange avec « et demain ? ». Si le service conserve seulement ce dernier message, le nom de la ville manque à l’entrée du modèle.",
    source: "ACA-LNG-CHAT",
  },
} satisfies Record<string, Purpose>
