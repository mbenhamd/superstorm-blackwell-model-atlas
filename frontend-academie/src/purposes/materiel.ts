import type { Purpose } from '../types'

export const purposes = {
  hbm: {
    why: "Chaque GPU lit ses poids et son cache dans sa propre mémoire à haut débit. La capacité disponible sur la carte qui reçoit un tenseur détermine si elle peut le charger.",
    use: "Sur deux B300 de 288 GB nominaux chacun, une table de 300 GB pourrait tenir en deux fragments de 150 GB si le moteur sait la partager et si chaque carte a la place nécessaire.",
    source: "FP8H-B300-GUIDE",
  },
  "gb-gib": {
    why: "Une fiche technique peut annoncer des GB et un outil afficher des GiB. Convertir les deux quantités en octets permet de calculer la marge réelle entre elles.",
    use: "Un tableau de 270 GiB occupe environ 289,91 GB. Même en supposant 288 GB décimaux entièrement disponibles, il dépasse la capacité de près de 1,91 GB.",
    source: "ACAD-UNITS",
  },
  "bande-passante": {
    why: "Quand le GPU attend les poids en mémoire, ajouter des unités de calcul apporte peu. Compter les octets qui doivent traverser l’interface permet de chercher quelles lectures éviter.",
    use: "Quatre jetons utilisent la même matrice de 16 GB. Si le noyau réutilise chaque tuile de poids pour les quatre, une seule lecture de la matrice suffit, contre 64 GB pour quatre lectures intégrales.",
    source: "ACAD-GEMM",
  },
  "budget-memoire": {
    why: "Le modèle chargé peut tenir sur une carte et le premier lot la saturer. Suivre les allocations qui coexistent révèle à quel moment le cache et les temporaires épuisent la marge.",
    use: "Avec 16 GiB libres, deux lots demandant chacun 10 GiB temporaires dépassent le budget de 4 GiB s’ils se chevauchent. Les traiter successivement permet de réutiliser ces 10 GiB.",
    source: "RR-ENG-V-STABLE-GPU_WORKER-PIN",
  },
  "poids-residents": {
    why: "Un export quantifié peut conserver certaines couches à une précision supérieure. Pour savoir combien de mémoire reste aux requêtes, il faut compter les poids effectivement chargés, tenseur par tenseur.",
    use: "Si 80 millions de poids occupent un octet chacun et 20 millions en occupent deux, les poids seuls prennent 120 MB. Compter un octet partout ferait réserver 20 MB de trop au cache.",
    source: "FP8H-MISTRAL-CFG",
  },
  activations: {
    why: "Une couche produit un vecteur intermédiaire pour chaque position traitée. Augmenter le nombre de positions dans un même pas agrandit ces sorties, même lorsque les poids sont déjà chargés.",
    use: "À 4 096 composantes BF16 par position, traiter 2 048 positions produit une sortie de 16 MiB. Deux passages de 1 024 positions ramènent ce tampon à 8 MiB si le moteur peut le réutiliser.",
    source: "ACAD-GEMM",
  },
  "taille-cache-kv": {
    why: "L’attention conserve les clés et valeurs des positions déjà lues pour les prochains jetons. Compter leurs octets par position permet de budgéter plusieurs conversations qui gardent chacune leur historique.",
    use: "Avec un cache intégral de 128 KiB par position, deux historiques indépendants de 8 192 positions occupent ensemble 2 GiB de données KV, avant l’arrondi en pages et les métadonnées.",
    source: "ATTF-PAGEDATTENTION",
  },
  workspace: {
    why: "Certains noyaux préparent des entrées ou stockent des résultats partiels avant de calculer la sortie. Ces tampons ont une durée de vie qui détermine quand leur mémoire peut resservir.",
    use: "Pour une projection NVFP4, vLLM produit des activations compactées et leurs échelles. Les deux doivent rester accessibles jusqu’à leur lecture par le produit matriciel. Réserver seulement la place des poids omettrait ces allocations.",
    source: "ATTQ-V-NV-CUTLASS-STABLE",
  },
  "bf16-fp16": {
    why: "À deux octets par nombre, il faut arbitrer entre l’étendue des valeurs et la finesse des écarts. BF16 consacre davantage de bits à l’exposant, FP16 davantage à la fraction.",
    use: "Si une couche doit conserver la valeur 257, le FP16 la représente exactement. En BF16 avec arrondi au plus proche pair, elle devient 256. Ce test isole la perte d’une petite variation.",
    source: "ACAD-BF16",
  },
  fp8: {
    why: "Un octet par valeur réduit le volume du tenseur. Les formats E4M3 et E5M2 répartissent différemment leurs bits entre exposant et fraction, ce qui change les valeurs qu’ils peuvent distinguer.",
    use: "À échelle unitaire, 1 024 est représentable en E5M2 et dépasse le maximum fini de 448 en E4M3. Pour cette activation, changer d’échelle ou d’encodage permet d’éviter la saturation.",
    source: "ACAD-FP8-FORMATS",
  },
  int4: {
    why: "Quatre bits offrent seize codes entiers. Une échelle et un point zéro associent ces codes aux poids du modèle pour les stocker sous forme compacte et reconstruire leur valeur approchée.",
    use: "Avec un pas de 0,2 et un point zéro nul, le poids 0,52 est arrondi au code 3 et vaut ensuite 0,6. Un poids de 1,8 dépasse la plage signée et plafonne à 1,4.",
    source: "ATTQ-INT4",
  },
  nvfp4: {
    why: "Deux groupes de poids peuvent avoir des amplitudes très différentes. En NVFP4 unidimensionnel, chaque groupe de seize valeurs reçoit une échelle locale qui adapte les quatre bits disponibles, en complément de l’échelle du tenseur.",
    use: "Avec une échelle globale de 2, le code local représentant 3 donne un poids de 3 dans un bloc d’échelle 0,5 et de 6 dans un bloc d’échelle 1.",
    source: "ATTQ-TE-NV",
  },
  mxfp4: {
    why: "MXFP4 fait partager une puissance de deux à 32 valeurs flottantes de quatre bits. Le facteur ajuste la plage du bloc et son coût de stockage se répartit sur les 32 positions.",
    use: "Pour dimensionner un tableau compact de 64 poids, compter 32 octets de codes et deux octets d’échelles. Le total est de 34 octets avant le remplissage éventuel.",
    source: "ATTQ-OCPMX",
  },
  echelle: {
    why: "Avec un nombre fixe de codes entiers, un pas trop grand efface les petits écarts et un pas trop petit écrête les grandes amplitudes. Donner une échelle à chaque groupe permet d’adapter ce compromis.",
    use: "Dans un groupe de petits poids, un pas de 0,1 conserve 0,2 au code 2. Avec un pas partagé de 1 et un point zéro nul, l’arrondi en ferait un zéro.",
    source: "ATTQ-INT4",
  },
  ptq: {
    why: "Lorsqu’un modèle est déjà entraîné, la quantification après entraînement permet de préparer une copie compacte. Une calibration sur des entrées représentatives aide à choisir des échelles adaptées aux activations rencontrées.",
    use: "Si la calibration utilise uniquement du texte, évaluer séparément la description d’images avant de retenir l’export multimodal. Cette vérification porte sur un usage que les exemples de calibration ne couvraient pas.",
    source: "R20-LC-GEMMA",
  },
  qat: {
    why: "L’arrondi peut dégrader des prédictions une fois les poids exportés. Simuler cet arrondi pendant l’entraînement fait entrer l’erreur de quantification dans la perte et permet d’ajuster les poids en conséquence.",
    use: "Sur une grille de pas 0,1, une mise à jour du poids maître de 0,49 à 0,56 fait passer le poids simulé de 0,5 à 0,6. Le passage suivant évalue cette nouvelle valeur.",
    source: "ACAD-QUANT-WORKFLOWS",
  },
  gemm: {
    why: "Une projection applique les mêmes poids à tous les jetons d’un lot. Le produit matriciel regroupe leurs vecteurs en lignes, ce qui permet au noyau de réutiliser une tuile de poids pour plusieurs sorties.",
    use: "Pour projeter huit jetons du prompt, placer leurs huit vecteurs dans une matrice d’entrée. Une colonne de poids fournit alors en un produit la même composante de sortie pour les huit jetons.",
    source: "ACAD-GEMM",
  },
  "noyau-gpu": {
    why: "Une opération du modèle doit devenir un programme exécuté en parallèle sur le GPU. Le noyau choisi impose une disposition et des dimensions aux tenseurs qu’il lit.",
    use: "Si un noyau de produit scalaire lit quatre composantes à la fois, on peut compléter deux vecteurs de longueur trois par un zéro. Le dernier produit vaut zéro et les trois contributions utiles sont conservées.",
    source: "ATTQ-V-NV-CUTLASS-STABLE",
  },
  flashattention: {
    why: "Pour un long prompt, stocker tous les scores d’attention exige une matrice qui croît comme le carré de la longueur. FlashAttention traite les scores par tuiles et actualise la normalisation à chaque tuile.",
    use: "À 4 096 positions, matérialiser tous les scores BF16 demanderait 32 MiB pour une tête. Le calcul par tuiles évite ce tableau tout en tenant compte des positions autorisées par le masque.",
    source: "ATTF-FLASHATTENTION",
  },
  "cuda-graph": {
    why: "À chaque jeton, le CPU peut devoir soumettre la même suite de petits noyaux. Capturer leurs dépendances dans un graphe CUDA permet de relancer tout le travail par une seule soumission.",
    use: "Si trente lancements se répètent sur cent pas compatibles, cent rejeux remplacent trois mille soumissions individuelles après instanciation. Les trente noyaux continuent à calculer chaque pas sur le GPU.",
    source: "ACAD-CUDA-GRAPHS",
  },
  nvlink: {
    why: "Lorsqu’une couche est répartie sur plusieurs GPU, ses activations ou ses résultats partiels doivent voyager entre cartes. NVLink transporte ces échanges et NVSwitch relie les chemins entre GPU.",
    use: "Pour estimer la durée d’envoi d’une activation de A vers B, diviser son volume par le débit disponible dans ce sens. Le chiffre bidirectionnel publié additionne les capacités des deux sens.",
    source: "FP8H-BWULTRA",
  },
  collectives: {
    why: "Chaque GPU peut détenir une contribution différente à la même sortie. Une collective précise comment combiner ces contributions et quelles cartes doivent recevoir le résultat.",
    use: "Après la somme de deux vecteurs, si chaque carte ne traite que sa moitié du résultat, un reduce-scatter lui remet directement cette moitié. Le rassemblement du vecteur complet peut ainsi être évité.",
    source: "ACAD-NCCL",
  },
  tp: {
    why: "Quand une grande matrice de poids remplit un GPU, le parallélisme tensoriel permet d’en répartir les morceaux sur plusieurs cartes qui coopèrent au calcul de la même couche.",
    use: "Si deux GPU se partagent les composantes d’un produit scalaire, chacun n’obtient qu’une contribution. Pour des sommes partielles de 10 et 21, une réduction fournit la valeur 31 attendue par la couche suivante.",
    source: "ACAD-VLLM-PP",
  },
  dp: {
    why: "Des requêtes indépendantes peuvent avancer sur des copies distinctes du modèle. Chaque réplique dispose de son propre cache, ce qui rend le choix de destination important pour un dialogue à plusieurs tours.",
    use: "Si deux répliques sont libres et qu’une seule conserve le début du dialogue, lui envoyer le tour suivant permet de reprendre les blocs disponibles et de limiter le préremplissage au suffixe.",
    source: "TOPR-V-DP",
  },
  ep: {
    why: "Une couche à experts n’active qu’une partie de ses experts par jeton, mais doit pouvoir tous les atteindre. Répartir leurs poids entre GPU permet d’envoyer chaque activation vers les experts choisis.",
    use: "Si quatre jetons d’un lot choisissent tous le même expert, sa carte reçoit les quatre activations. Examiner le nombre de jetons par expert révèle la concentration de travail derrière un lot apparemment équilibré.",
    source: "ACAD-VLLM-EP",
  },
  pp: {
    why: "Quand les couches se succèdent, on peut confier chaque groupe de couches à une carte. Un lot transmet ses activations à l’étage suivant et libère le premier étage pour un autre lot.",
    use: "Avec deux étages, dès que le second reçoit les activations du lot A, le premier peut commencer le lot B. Ce chevauchement demande deux lots prêts et un transfert compatible avec leur calendrier.",
    source: "ACAD-VLLM-PP",
  },
  cp: {
    why: "Le cache d’une seule longue séquence peut devenir encombrant. Répartir ses positions entre GPU réduit la part locale du cache, mais l’attention globale doit combiner les contributions de tous les fragments.",
    use: "Un fragment contient trois positions, l’autre une. À scores égaux, leurs moyennes locales doivent peser trois quarts et un quart dans la sortie. Une moyenne simple sur les deux cartes surpondérerait la dernière position.",
    source: "ACAD-VLLM-CP",
  },
  "hierarchie-cuda": {
    why: "Des milliers de fils exécutent le même programme. Les indices du bloc et du fil indiquent à chacun quel élément traiter, et une condition de borne protège le dernier bloc partiellement rempli.",
    use: "Pour 1 000 valeurs et des blocs de 128 fils traitant chacun une valeur, lancer huit blocs couvre le vecteur. Les 24 derniers fils sautent la lecture et l’écriture.",
    source: "ACA-EXEC-CUDA-HIERARCHY",
  },
  "fusion-noyaux": {
    why: "Deux noyaux successifs peuvent devoir écrire puis relire un tenseur intermédiaire. Les réunir permet de garder une valeur près des unités de calcul tant que sa seule destination est l’opération suivante.",
    use: "Pour 4 096 valeurs BF16, supprimer une écriture et une relecture du résultat intermédiaire évite 16 KiB d’accès logiques. Si une autre branche exige ce résultat, il faut conserver son écriture.",
    source: "ACA-EXEC-VLLM-RESIDUAL-NORM",
  },
  "backend-attention": {
    why: "Le moteur choisit une implémentation d’attention compatible avec le GPU, les têtes et le cache. Les contrôles du backend expliquent pourquoi une configuration est écartée avant le calcul.",
    use: "Sur un GPU de capacité de calcul 9.0 (SM90), vLLM 0.34.0 vérifie la taille des pages pour des têtes de largeur 512 avec cache FP8. Passer de 32 à 64 jetons par page satisfait ce contrôle de FlashAttention.",
    source: "V034-FA",
  },
  "profilage-gpu": {
    why: "Un appel CPU peut revenir pendant que le GPU travaille encore. Une trace relie les lancements aux activités sur chaque flux et montre quelles opérations se chevauchent ou attendent un résultat.",
    use: "Si un calcul et une communication s’exécutent en parallèle avant le même consommateur, repérer lequel finit en dernier. Raccourcir celui qui finit déjà en premier peut laisser inchangé le départ du consommateur.",
    source: "ACA-EXEC-NSIGHT-SYSTEMS",
  },
  "compilation-pytorch-triton": {
    why: "Une suite d’opérations PyTorch peut être capturée dans un graphe pour que le compilateur prépare une exécution spécialisée, par exemple un noyau Triton fusionné. Des conditions sur les entrées encadrent la réutilisation de cette version.",
    use: "Si deux longueurs de vecteur déclenchent deux captures du même calcul élémentaire, examiner la condition de taille. Une dimension symbolique compatible peut permettre aux deux entrées de réutiliser le graphe.",
    source: "ACA-EXEC-TORCH-CAPTURE",
  },
  "gemm-quantifie": {
    why: "Un même code peut représenter des poids différents selon le groupe. Dans une projection quantifiée par blocs, le noyau applique les échelles de chaque tranche avant de réunir les produits partiels.",
    use: "Avec des activations d’échelle 1, deux sommes brutes de 4 et 9 et des échelles de poids de 0,5 et 1, la sortie vaut 2 + 9 = 11.",
    source: "ACA-EXEC-CUTLASS-SCALES",
  },
  "charge-travail": {
    why: "Deux services recevant autant de jetons peuvent demander des quantités de calcul différentes. Le partage de préfixes, les longueurs et l’ordre des arrivées déterminent quels calculs et quels blocs de cache peuvent servir plusieurs fois.",
    use: "Pour estimer le coût d’un assistant documentaire, distinguer dix questions sur le même manuel de dix questions sur dix manuels. Seul le premier scénario offre ce long préfixe commun à réutiliser.",
    source: "ACAD-VLLM-APC",
  },
  "isl-osl": {
    why: "Lire un long document et générer un long texte sollicitent deux phases différentes du moteur. Compter séparément les jetons du prompt transmis et ceux de la réponse produite donne un sens à la comparaison.",
    use: "Un dialogue transmis avec 2 048 jetons d’entrée et arrêté après 37 jetons de réponse compte pour une sortie de 37, même si le client en autorisait 128.",
    source: "BI-G-REQUEST-STATS",
  },
  "charge-offerte": {
    why: "Si chaque client attend sa réponse pour repartir, un serveur ralenti reçoit automatiquement moins de requêtes. Programmer les arrivées à cadence fixe permet d’observer la file qui se formerait sous une demande extérieure continue.",
    use: "À vingt arrivées prévues par seconde pendant dix secondes, vérifier combien des 200 envois prévus ont réellement eu lieu. Un générateur en retard peut masquer la charge que le service devait absorber.",
    source: "BI-G-METRICS",
  },
  "file-attente": {
    why: "Un premier jeton tardif peut venir d’une requête restée en attente avant tout calcul. Horodater son entrée en file et sa première planification isole cette partie du délai dans le moteur.",
    use: "Si la requête entre en file à 50 ms et passe à l’exécution à 110 ms sur la même horloge, 60 ms relèvent de l’attente. Examiner la charge de l’ordonnanceur devient pertinent.",
    source: "BI-V033-STATS",
  },
  "froid-chaud": {
    why: "La première lecture d’un document peut remplir un cache dont profite la question suivante. Préciser l’état initial du moteur et de son cache permet de savoir quelle attente une expérience représente.",
    use: "Sur une réplique déjà démarrée, envoyer deux questions précédées du même manuel. Vérifier les blocs retrouvés au second passage permet d’attribuer au préfixe la partie du préremplissage effectivement évitée.",
    source: "ACAD-VLLM-APC",
  },
  ttft: {
    why: "Dans une réponse diffusée progressivement, le délai avant le premier jeton décrit l’attente initiale. Un assistant qui distingue raisonnement et contenu visible peut avoir deux instants de début pertinents pour le lecteur.",
    use: "Pour un envoi à 10 ms, un premier jeton de raisonnement à 55 ms et du texte visible à 85 ms, le premier jeton arrive après 45 ms. L’affichage commence après 75 ms.",
    source: "BI-G-REQUEST-STATS",
  },
  itl: {
    why: "Après l’apparition du premier mot, une longue pause peut interrompre la lecture. Les intervalles entre jetons reçus individuellement permettent de retrouver cette pause même quand la moyenne paraît acceptable.",
    use: "Deux réponses présentent des intervalles de 30, 60, 30 ms et de 40, 40, 40 ms. Leur moyenne commune de 40 ms masque l’interruption de 60 ms dans la première.",
    source: "BI-G-REQUEST-STATS",
  },
  tpot: {
    why: "Un temps moyen par jeton dépend du point de départ retenu. Inclure l’attente du premier jeton ou commencer à sa réception change le sens du chiffre et parfois le verdict d’un seuil.",
    use: "Pour trois jetons reçus à 90, 110 et 130 ms après envoi, le rapport GuideLLM 0.8.1 donne environ 43,3 ms par jeton. Pour juger l’objectif tpot_ms, il compare au seuil la moyenne des deux intervalles, soit 20 ms.",
    source: "BI-G-SLO",
  },
  e2el: {
    why: "Une application qui exploite la réponse complète doit attendre la clôture de la requête. Mesurer de l’envoi à la fin côté client inclut aussi le temps passé après la réception du dernier jeton.",
    use: "Dernier jeton à 110 ms après l’envoi, événement final à 150 ms. La requête dure 150 ms. Les 40 dernières millisecondes orientent l’examen vers la finalisation et le trajet de retour.",
    source: "BI-G-REQUEST-STATS",
  },
  debit: {
    why: "Plusieurs réponses peuvent progresser simultanément. Additionner leurs jetons de sortie sur une même fenêtre indique quelle quantité de texte le service délivre pendant le temps écoulé.",
    use: "Si deux réponses de vingt jetons démarrent et finissent ensemble en deux secondes, le débit agrégé vaut 20 jetons sortants par seconde. Chaque dialogue n’en reçoit que dix par seconde en moyenne.",
    source: "BI-G-METRICS",
  },
  slo: {
    why: "Une réponse interactive doit parfois commencer vite et conserver une cadence suffisante. Mesurer les deux délais sur chaque requête permet de calculer la proportion qui respecte les deux seuils.",
    use: "Sur cent réponses évaluables, si cinq ratent seulement le premier délai et cinq autres seulement le second, 90 respectent les deux. Une cible conjointe de 95 % échoue malgré 95 % de réussite pour chaque délai pris seul.",
    source: "BI-G-SLO",
  },
  goodput: {
    why: "Augmenter la charge peut produire davantage de réponses tout en dépassant le délai promis. Compter les réponses conformes par seconde permet de rechercher la charge qui fournit le plus de travail dans ce délai.",
    use: "Sur cinq réponses terminées en deux secondes, trois respectent l’objectif de latence. Le service fournit 1,5 réponse conforme par seconde, pour un débit brut de 2,5 réponses par seconde.",
    source: "BI-G-SLO",
  },
  percentiles: {
    why: "Quelques réponses très lentes peuvent disparaître dans une moyenne. Un percentile situe la latence des requêtes les plus lentes en précisant quelle fraction de l’échantillon atteint au plus cette valeur.",
    use: "Avec dix-huit réponses à 40 ms et deux à 400 ms, le p95 au rang supérieur est la dix-neuvième durée triée, soit 400 ms. Si l’une des deux réponses de 400 ms passe à 40 ms, le p95 tombe à 40 ms.",
    source: "BI-G-METRICS",
  },
  qualite: {
    why: "Une réponse rapide peut contenir un montant ou une date erronés. Un jeu de tâches identiques et une règle de correction fixe permettent de voir quelles réponses se dégradent après une optimisation.",
    use: "Sur cent extractions, un export réussit trois nouveaux cas et en perd cinq. Comparer les huit réponses dont le verdict change aide à comprendre la baisse de deux points de réussite.",
    source: "ACAD-MLPERF-QUALITY",
  },
  provenance: {
    why: "Un chiffre de débit isolé laisse inconnus les jetons comptés, la fenêtre et les conditions du calcul. Conserver les compteurs d’origine avec la configuration permet de reconstruire le résultat et de décider à quoi le comparer.",
    use: "Si un rapport indique 500 jetons/s sur quatre secondes, retrouver le compte des sorties. Avec 800 jetons produits et 1 200 en entrée, le débit de sortie vaut 200 jetons/s.",
    source: "BI-G-OUTPUTS",
  },
} satisfies Record<string, Purpose>
