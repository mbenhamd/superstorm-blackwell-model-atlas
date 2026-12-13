import type { Purpose } from '../types'

export const purposes = {
  "requete-attention": {
    why: "Deux mots à traduire peuvent avoir besoin de passages différents d’une même phrase source. La requête donne à chaque position cible sa propre manière de comparer les mots disponibles.",
    use: "Garder deux clés fixes et changer seulement la requête. Si l’ordre des scores s’inverse, ce changement du vecteur de requête suffit à expliquer pourquoi une autre clé arrive en tête.",
    source: "ACA-LNG-ATTN",
  },
  "cle-attention": {
    why: "Une position doit pouvoir être retrouvée par plusieurs requêtes successives. Sa clé fournit un vecteur de comparaison que le décodeur peut conserver et réutiliser à chaque nouveau token.",
    use: "Avec une requête dirigée vers la droite, retourner une clé de même longueur vers la gauche fait changer le signe du produit scalaire. Cela explique pourquoi sa longueur seule prédit mal son classement.",
    source: "ACA-ARCH-MQA",
  },
  "valeur-attention": {
    why: "Savoir quelle position reçoit le plus d’attention laisse ouverte la question de ce qu’elle transmet. La valeur porte le contenu que son coefficient fait entrer dans le résultat.",
    use: "Si une position de poids ¼ voit sa valeur passer de 4 à 8, sa contribution passe de 1 à 2. La carte des poids peut rester identique.",
    source: "ACA-LNG-ATTN",
  },
  "tete-attention": {
    why: "Chaque position a besoin d’une combinaison du contexte adaptée à son contenu. Une tête normalise les scores de chaque requête sur ses propres sources, même lorsque plusieurs requêtes sont calculées ensemble.",
    use: "Pour trois requêtes et cinq clés, vérifier que les cinq poids de chaque ligne totalisent un. Une normalisation par colonne ferait dépendre le résultat d’une requête de ses voisines.",
    source: "ACA-LNG-ATTN",
  },
  "attention-causale": {
    why: "Pendant l’entraînement, la phrase complète est disponible, y compris le mot que le modèle doit prédire. Le masque permet de calculer plusieurs positions ensemble tout en limitant chacune au contexte disponible en génération.",
    use: "À la troisième position d’une phrase de quatre tokens, vérifier que les trois premiers poids totalisent déjà un après le softmax. La quatrième position doit recevoir zéro.",
    source: "ACA-LNG-ATTN",
  },
  "attention-croisee": {
    why: "Une traduction peut déplacer un adjectif ou réunir plusieurs mots. L’attention croisée permet à chaque position de sortie de relire les représentations pertinentes dans toute la phrase source.",
    use: "Pour sept tokens sources et quatre positions cibles, examiner quatre distributions de sept poids. On peut ainsi vérifier si deux mots de sortie consultent le même passage.",
    source: "ACA-LNG-ATTN",
  },
  mha: {
    why: "Une seule moyenne pondérée réunit les sources en une lecture unique. Plusieurs têtes peuvent calculer des lectures différentes du même passage et présenter chacune leur résultat à la projection finale.",
    use: "Si une tête renvoie 2 et une autre 6, une projection de coefficients 1 et −1 donne −4. Conserver les deux sorties permet de retrouver cette différence.",
    source: "ACA-LNG-ATTN",
  },
  mqa: {
    why: "À chaque token généré, le décodeur relit les clés et valeurs du passé. Les partager entre toutes les têtes réduit la quantité de données à conserver, tout en laissant chaque requête calculer ses propres scores.",
    use: "À largeur et précision égales, passer de huit têtes KV à une divise par huit les éléments du cache logique de cette couche.",
    source: "ACA-ARCH-MQA",
  },
  gqa: {
    why: "Multiplier les têtes de requête augmente le nombre de lectures possibles. Les réunir par groupes permet de conserver plusieurs représentations du passé tout en limitant le nombre de clés et valeurs mémorisées.",
    use: "Avec huit têtes de requête réparties en deux groupes égaux, quatre têtes de requête partagent une tête KV. Pour estimer le cache, compter deux clés et deux valeurs par position.",
    source: "ACA-ARCH-GQA",
  },
  mla: {
    why: "Stocker les clés et valeurs complètes de chaque tête devient coûteux à mesure que le texte s’allonge. Dans DeepSeek-V2, une représentation comprimée commune suffit à retrouver leurs composantes de contenu.",
    use: "Pour estimer le cache d’une couche MLA de ce type, additionner la largeur du vecteur comprimé et celle de la petite clé de position avant de convertir en octets.",
    source: "ACA-ARCH-MLA",
  },
  dsa: {
    why: "Sur un long texte, peu de positions peuvent suffire à une lecture donnée. L’indexeur présélectionne des adresses et réserve le calcul d’attention détaillé aux positions qui passent ce premier choix.",
    use: "Pour expliquer l’absence d’un passage dans GLM 5.3, examiner d’abord sa présence parmi les 2 048 adresses autorisées. Les poids d’attention ne départagent ensuite que les positions retenues.",
    source: "glm-5.3-CFG",
  },
  qsa: {
    why: "Classer des groupes de quatre tokens permet à Qwen Flash Next de présélectionner un long historique à une échelle plus grossière. L’attention peut ensuite pondérer individuellement les tokens des groupes retenus.",
    use: "Si deux détails se trouvent dans deux microblocs complets distincts de l’historique, il faut sélectionner les deux pour les relire ensemble. Dans un même microbloc, une place de sélection suffit.",
    source: "TOPQ-SGL-BLOG",
  },
  "fenetre-glissante": {
    why: "Une lecture de tout le préfixe s’allonge à chaque token. Une fenêtre garde au plus un nombre fixé de positions directement accessibles par couche, tout en transmettant leurs représentations déjà enrichies par les couches précédentes.",
    use: "Avec quatre places, position courante comprise, le septième token lit les positions 4 à 7. Pour retrouver une influence de la position 3, remonter d’une couche.",
    source: "TOPM-GEMMA-PAPER",
  },
  "cache-compresse": {
    why: "Garder un vecteur distinct pour chaque position éloignée fait croître l’historique. Dans DeepSeek 0731, un compresseur écrit des résumés à intervalles réguliers, en complément d’une fenêtre de tokens récents.",
    use: "À partir d’une frontière de groupe, 64 tokens au pas de quatre donnent 16 nouvelles entrées comprimées. Ajouter séparément la fenêtre et l’état du compresseur pour établir un bilan mémoire.",
    source: "deepseek-v4-flash-0731-INFER-SRC",
  },
  ffn: {
    why: "Après avoir combiné le contexte, il faut encore transformer ce que représente chaque token. Le FFN applique la même transformation non linéaire aux composantes de chaque position.",
    use: "Modifier une seule ligne à l’entrée du FFN et comparer les sorties. Un changement sur une autre ligne indique qu’une opération qui mélange les positions intervient aussi dans le calcul examiné.",
    source: "ACA-LNG-ATTN",
  },
  swiglu: {
    why: "Une composante intermédiaire peut être utile pour certaines entrées et peu utile pour d’autres. SwiGLU la multiplie par un facteur appris qui dépend du même token et peut changer de signe.",
    use: "Pour comprendre une activation négative, examiner les deux branches avant leur produit. Une branche de contenu positive peut changer de signe lorsque la sortie de SiLU est négative.",
    source: "ACA-ARCH-SWIGLU",
  },
  rmsnorm: {
    why: "Deux vecteurs de même direction peuvent arriver au bloc suivant avec des amplitudes très différentes. RMSNorm réduit cette dépendance à l’échelle en divisant chaque coordonnée par la moyenne quadratique du vecteur.",
    use: "Comparer les sorties pour (3, 4) et (6, 8). Avec les mêmes gains et un terme de stabilisation négligeable, les coordonnées normalisées coïncident à l’approximation près.",
    source: "ACA-ARCH-RMSNORM",
  },
  moe: {
    why: "Enrichir un modèle avec davantage de réseaux de transformation pourrait faire travailler chacun sur chaque token. Le mélange d’experts rend le calcul conditionnel en combinant les sorties de quelques réseaux choisis pour l’entrée.",
    use: "Pour prévoir l’effet d’un deuxième expert, relever son coefficient et sa sortie, puis recalculer la somme pondérée. Le nombre de branches actives laisse le résultat indéterminé.",
    source: "ACA-ARCH-MOE",
  },
  "actif-resident": {
    why: "Le budget de mémoire porte sur les poids disponibles pour tous les tokens. Le chemin de calcul d’un seul token couvre seulement les experts choisis pour lui, en plus des modules communs.",
    use: "Kimi K3 choisit 16 experts routés parmi 896 dans une couche à experts. Pour dimensionner un GPU, identifier lesquels des 896 y résident et sous quel format.",
    source: "kimi-k3-CARD",
  },
  routeur: {
    why: "Un bloc ne peut faire intervenir qu’un nombre limité d’experts par token. Le routeur classe les branches disponibles, ce qui rend le choix particulièrement sensible aux scores voisins de la dernière place.",
    use: "Avec deux places et des scores de 0,9, 0,51 et 0,50, faire passer le troisième à 0,52 remplace le deuxième expert. Il faut alors recalculer la combinaison des sorties.",
    source: "ACA-ARCH-MOE",
  },
  "expert-partage": {
    why: "Des tokens envoyés vers des experts différents peuvent aussi demander des transformations communes. Un expert partagé apporte à tous une branche de calcul aux mêmes poids, en parallèle de leur sélection individuelle.",
    use: "Pour comparer deux tokens routés vers des experts distincts, inclure la sortie de la branche partagée dans les deux sommes. Ses valeurs peuvent différer car ses entrées diffèrent.",
    source: "ACA-ARCH-SHARED",
  },
  "moe-latent": {
    why: "Faire entrer un large vecteur dans chaque expert augmente la taille de ses projections. Kimi K3 réduit la largeur du signal sur la branche routée, puis la rétablit avant de rejoindre le bloc.",
    use: "Pour lire les dimensions d’un poids, distinguer les 7 168 composantes du flux principal, les 3 584 à l’entrée des experts et les 3 072 de leur transformation intermédiaire.",
    source: "kimi-k3-CFG",
  },
  rope: {
    why: "Les mêmes mots à des distances différentes peuvent jouer des rôles différents. RoPE fait intervenir leur écart de position dans le score d’attention en faisant tourner les composantes des requêtes et des clés.",
    use: "Décaler une requête et une clé de trois positions en gardant leurs contenus fixes. Leur produit scalaire doit rester identique si les deux rotations utilisent la même fréquence pour chaque paire.",
    source: "ACA-ARCH-ROPE",
  },
  yarn: {
    why: "Étendre le contexte exige de représenter de grandes distances tout en distinguant encore les proches voisins. YaRN ajuste différemment les fréquences de RoPE selon leur période par rapport au contexte d’origine.",
    use: "Pour examiner une extension par quatre, comparer les angles de deux paires après huit positions. La bande rapide conserve sa fréquence et la bande lente étire sa période.",
    source: "ACA-ARCH-YARN",
  },
  nope: {
    why: "Dans une pile hybride, attribuer chaque variation de score à une rotation de position peut fausser le diagnostic. Repérer un chemin NoPE permet d’isoler une comparaison qui dépend directement du contenu des vecteurs.",
    use: "Dans la branche MLA principale de GLM 5.3 Flash, déplacer une clé à contenu et masque fixés conserve son score face à la même requête. Vérifier séparément l’indexeur.",
    source: "glm-5.3-flash-CFG",
  },
  "etat-recurrent": {
    why: "Conserver chaque position séparément demande une mémoire qui grandit avec la phrase. Une couche récurrente peut poursuivre la lecture avec un état de taille fixe dans lequel elle intègre chaque nouveau token.",
    use: "Lorsqu’une deuxième conversation démarre, prévoir son propre état. Dès le token suivant de cette conversation, la même matrice peut être mise à jour sans en ajouter une nouvelle.",
    source: "ACA-ARCH-GDN",
  },
  "etat-convolution": {
    why: "Reprendre le décodage au milieu d’une phrase demande de reconstituer les entrées récentes du filtre causal. Dans un bloc hybride, le tampon de convolution fournit cette information en complément de la mémoire récurrente.",
    use: "Pour un filtre de largeur trois et de pas un, conserver les deux dernières entrées. Comparer la première sortie après reprise à celle d’un calcul continu.",
    source: "TOPK-LINEAR-PAPER-PIN",
  },
  gdn: {
    why: "Accumuler une nouvelle valeur à chaque apparition d’une clé peut renforcer une association déjà obsolète. La règle delta relit l’association après oubli et écrit une correction proportionnelle à l’écart avec la valeur voulue.",
    use: "Si la mémoire prédit 2 pour une clé unitaire et que la cible vaut 6, une correction de moitié ajoute 2 dans la direction de cette clé.",
    source: "ACA-ARCH-GDN",
  },
  kda: {
    why: "Une seule vitesse d’oubli oblige toutes les directions d’une mémoire à s’atténuer ensemble. Kimi Delta Attention règle cette atténuation par direction, avant de corriger l’association visée par la clé du token.",
    use: "Pour isoler l’oubli, suspendre la correction dans un exemple à deux directions. Avec des portes ½ et ¼, deux traces initialement égales à 8 deviennent 4 et 2.",
    source: "TOPK-LINEAR-PAPER-PIN",
  },
  mhc: {
    why: "Quand plusieurs flux traversent de nombreuses couches, leur mélange répété peut amplifier un signal. mHC contraint les coefficients du chemin résiduel pour limiter cette amplification pendant la redistribution entre flux.",
    use: "Tester un mélange qui envoie toute la première entrée vers chacune des deux sorties. Les lignes totalisent un, mais la première colonne totalise deux et révèle la duplication.",
    source: "ACA-ARCH-MHC",
  },
  ple: {
    why: "Un motif de deux ou trois tokens peut se répéter dans des contextes très différents. La table PLE de Qwen Flash Next permet de retrouver une représentation apprise de ce motif par quelques lectures ciblées.",
    use: "Remplacer le premier token d’un triplet en gardant les deux derniers. Les adresses de bigramme restent identiques. Celles de trigramme peuvent changer ou coïncider par hachage.",
    source: "TOPQ-SGL-BLOG",
  },
  engram: {
    why: "Un motif lexical court peut fournir un signal supplémentaire au token courant. Dans DeepSeek 1017, Engram retrouve une représentation apprise dans une table et dose son apport selon le contexte de la couche.",
    use: "Sur une entrée mêlant texte et image, vérifier d’abord le masque. Une position visuelle est exclue de l’injection Engram, même si les positions de texte voisines y participent.",
    source: "deepseek-v4.1-flash-1017-INFER-SRC",
  },
  "modele-kimi-k3": {
    why: "Pourquoi prévoir de la mémoire pour chaque nouvelle conversation dans Kimi K3 ? Certaines couches gardent une entrée par position du texte, tandis que d’autres entretiennent un résumé distinct pour chaque conversation en cours.",
    use: "Sans préfixe partagé, prolonger un échange d’un token ajoute 24 entrées d’historique. Ouvrir un autre échange avec ce token exige en plus 69 nouveaux états récurrents.",
    source: "kimi-k3-CFG",
  },
  "modele-kimi-k3-1-pro": {
    why: "Sur un long document, Kimi K3.1 Pro conserve des repères pour retrouver les passages à relire. Le nouveau token peut donc puiser dans un historique qui s’allonge tout en consultant un nombre limité de positions en détail.",
    use: "Dans la quatrième couche, passer de 8 192 à 8 193 positions ajoute une clé d’index de 128 composantes. La lecture finale reste limitée à 2 048 adresses.",
    source: "kimi-k3.1-pro-CFG",
  },
  "modele-glm-5-3": {
    why: "Pour suivre un mot dans GLM 5.3, il faut retrouver le passage qu’il peut relire, puis les réseaux experts qui transforment sa représentation. La liste de positions peut servir à plusieurs couches successives.",
    use: "Aux indices 3, 4 et 5, suivre la liste produite par la couche 2. Ces trois blocs l’utilisent chacun puis apportent ensemble 24 contributions d’experts routés pour un token.",
    source: "glm-5.3-CFG",
  },
  "modele-glm-5-3-flash": {
    why: "Pour estimer le travail des experts pendant la génération dans GLM 5.3 Flash, il faut aussi compter les couches qui résument le passé. Elles peuvent solliciter des experts après la mise à jour de leur résumé.",
    use: "Dans la pile principale, 31 couches récurrentes et 11 couches d’attention éparse choisissent chacune huit experts, soit 336 contributions par token, hors branches partagées.",
    source: "glm-5.3-flash-CFG",
  },
  "modele-deepseek-v4-flash-0731": {
    why: "Pour savoir ce qu’un nouveau token peut relire dans DeepSeek 0731, suivre deux voies. Les positions récentes restent directement accessibles. Pour remonter plus loin, la couche peut choisir parmi des résumés constitués au fil du texte.",
    use: "À l’indice de couche 2, le 2 052ᵉ token complète le 513ᵉ groupe de quatre. Seules 512 entrées comprimées sont retenues, en complément de la fenêtre récente.",
    source: "deepseek-v4-flash-0731-CFG",
  },
  "modele-deepseek-v4-1-flash-1017": {
    why: "Pour retrouver un passage relu par DeepSeek 1017, son numéro de position ne suffit pas. Une couche peut avoir enregistré le contenu du passage et une autre avoir choisi son adresse pour la lecture.",
    use: "Au bloc d’indice 25, remonter au bloc 24 pour la liste d’adresses et au bloc 20 pour les vecteurs correspondants. La fenêtre locale suit son propre chemin.",
    source: "deepseek-v4.1-flash-1017-CFG",
  },
  "modele-qwen3-8-27b": {
    why: "Combien de mémoire prévoir pour un token de plus dans Qwen 3.8 27B ? Parmi ses 64 couches texte, 16 gardent une trace de chaque position. Les autres actualisent un résumé.",
    use: "En BF16 sans duplication, un token ajoute 4 Kio de clés et valeurs par couche globale, soit 64 Kio en tout. Les 48 couches récurrentes mettent leurs états à jour séparément.",
    source: "qwen3.8-27b-CFG",
  },
  "modele-qwen3-8-flash-next": {
    why: "Dans l’attention éparse de Qwen 3.8 Flash Next, ajouter un token peut faire diminuer le nombre de positions relues. La frontière entre le dernier groupe incomplet et les microblocs classés explique ce changement.",
    use: "Dans le chemin cible décrit par SGLang, à 2 051 positions, trois tokens s’ajoutent aux 512 microblocs retenus. À 2 052, les 513 blocs complets se disputent 512 places.",
    source: "TOPQ-SGL-BLOG",
  },
  "modele-gemma-4-31b-it": {
    why: "Un passage ancien peut encore être directement accessible dans Gemma 4 31B IT après avoir quitté une fenêtre locale. Le motif de cinq couches locales suivies d’une globale indique où chercher ce chemin.",
    use: "À la position 1 030, la fenêtre de 1 024 commence à 7. La position 6 redevient admissible dans la sixième couche, sans garantie d’y recevoir un poids important.",
    source: "gemma-4-31b-it-CFG",
  },
  "modele-mistral-medium-3-5": {
    why: "Une conversation plus longue conserve des clés et valeurs dans les 88 couches de Mistral Medium 3.5. Le partage de huit têtes KV entre 96 têtes de requête permet de chiffrer le coût de chaque tour.",
    use: "Pour 64 tokens supplémentaires en BF16, sans duplication, une couche ajoute 256 Kio logiques. La pile en ajoute 22 Mio, avant l’arrondi aux pages du moteur.",
    source: "mistral-medium-3.5-CFG",
  },
  "modele-mistral-large-4": {
    why: "Pour savoir où Mistral Large 4 a gardé un passage, il faut remonter à la couche qui en a enregistré le contenu. Plusieurs couches peuvent choisir leurs propres adresses dans ce même historique.",
    use: "Si la couche d’indice 39 sélectionne la position 12, retrouver le vecteur 12 dans le cache de la couche 35. C’est la liste de 39 qui commande cette lecture.",
    source: "mistral-large-4-CFG",
  },
  "modele-muse-glimmer-30b": {
    why: "Dans Muse Glimmer 30B, une fenêtre saturée peut continuer à recevoir de nouvelles clés tout en libérant les anciennes. Distinguer les 39 couches locales des 13 globales permet d’estimer la croissance du cache.",
    use: "Au 2 049ᵉ token, si chaque position locale expirée est libérée et les KV sont en BF16 sans duplication, seules les couches globales ajoutent de la mémoire nette, soit 13 Kio.",
    source: "muse-glimmer-30b-CFG",
  },
  "modele-inkling-2-mini": {
    why: "Les poids du cœur sont partagés entre trois passes. Chaque passe garde pourtant son propre historique. Il faut donc distinguer les couches stockées des visites effectuées pour un token.",
    use: "Pour 1 048 576 positions en BF16, compter huit visites globales (32 Gio) et quarante fenêtres de 1 024 positions (160 Mio). Une seule lecture du cœur donnerait la moitié du volume logique.",
    source: "inkling-2-mini-CFG",
  },
  "modele-qwen4-35b-a3b": {
    why: "La taille de la table PLE dépend du vocabulaire. Le cache QSA dépend de la longueur du texte. Les matrices GDN ont une taille fixe par état. Les séparer permet de repérer quelle mémoire augmente quand le contexte double.",
    use: "À 1 048 576 positions, comparer le KV des dix couches QSA en BF16 (20 Gio) et en NVFP4 (5,625 Gio théoriques). Comptabiliser séparément l’indexeur, les états GDN et la RAM hôte.",
    source: "qwen4-35b-a3b-CFG",
  },
  "modele-gpt-oss-120b": {
    why: "gpt-oss-120b combine une fenêtre courte et une voie globale afin de borner une partie du cache tout en gardant un accès causal complet.",
    use: "À la couche 0, une position 2 000 lit au plus 128 positions récentes. À la couche 1, la voie globale peut relire les positions précédentes.",
    source: "gpt-oss-120b-CFG",
  },
  "modele-mistral-small-4": {
    why: "Une image passe par 24 blocs Pixtral avant de rejoindre les représentations du texte. La carte montre les 36 blocs de la cible qui traitent ensuite la séquence combinée.",
    use: "Pour chaque position, compter 256 + 64 = 320 éléments par couche dans un cache MLA comprimé. Sur les 36 couches, cela représente 11 520 éléments, soit 22,5 Kio en BF16.",
    source: "mistral-small-4-CFG",
  },
  "modele-nemotron-3-super-120b-a12b": {
    why: "L’historique de Nemotron 3 Super se répartit entre les états récurrents Mamba-2 et les entrées KV de huit attentions globales. Les blocs LatentMoE calculent une transformation par token.",
    use: "À l’indice 7, le token ajoute une entrée KV. À l’indice 8, les experts transforment sa représentation. À l’indice 9, Mamba-2 actualise un état existant.",
    source: "nemotron-3-super-CFG",
  },
  "modele-nemotron-3-ultra-550b-a55b": {
    why: "Les douze couches d’attention déterminent la croissance du cache KV. Les 48 blocs Mamba-2 ont leur propre état et les 48 blocs LatentMoE n’ajoutent aucune entrée KV.",
    use: "Pour 1 024 positions avec deux têtes KV de largeur 128 en BF16, compter 12 Kio par token, soit 12 Mio pour la séquence, hors états Mamba et tampons du moteur.",
    source: "nemotron-3-ultra-CFG",
  },
} satisfies Record<string, Purpose>
