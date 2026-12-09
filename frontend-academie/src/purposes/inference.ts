import type { Purpose } from '../types'

export const purposes = {
  prefill: {
    why: "Le modèle doit intégrer toute la question avant de répondre. Les tokens du prompt sont déjà connus, il peut donc en traiter plusieurs ensemble et choisir le premier token de réponse à partir de la dernière position.",
    use: "Si le premier mot tarde puis que la réponse s’affiche régulièrement, mesurer séparément l’attente en file et le traitement du prompt permet de localiser le délai initial.",
    source: "AC-SARATHI-SERVE",
  },
  decode: {
    why: "Une fois la réponse commencée, chaque choix change les suites possibles. Le décodeur reprend donc au dernier token émis, avec l’historique de la requête, pour choisir le suivant.",
    use: "Pour suivre une réponse ordinaire de trois tokens, compter deux tours de décodage après le premier token. La durée de ces tours contribue aux pauses entre les tokens affichés.",
    source: "AC-DISTSERVE",
  },
  "cache-kv": {
    why: "Dans une couche d’attention qui relit tout l’historique, chaque nouveau token a besoin des clés et des valeurs des positions précédentes. Les conserver évite de refaire ces projections à chaque tour, au prix d’une occupation mémoire qui augmente avec le contexte.",
    use: "Pour deux conversations indépendantes de 512 Mio de cache chacune, prévoir déjà 1 Gio avant les métadonnées et les arrondis d’allocation.",
    source: "ATTF-PAGEDATTENTION",
  },
  "cache-prefixe": {
    why: "Quand plusieurs questions commencent par le même document, recalculer son attention à chaque fois répète du travail. Le moteur peut reprendre les blocs déjà calculés tant que les identifiants et le contexte de calcul coïncident.",
    use: "Si cinq tokens initiaux sont communs et que le cache disponible utilise des blocs complets de deux, quatre positions sont réutilisables. Le calcul du second prompt reprend à la cinquième.",
    source: "AC-VLLM-APC-031",
  },
  "arbre-radix": {
    why: "Plusieurs conversations peuvent partager les mêmes instructions puis diverger. L’arbre radix représente leurs débuts communs une seule fois et permet de retrouver jusqu’où une nouvelle conversation dispose déjà d’états en cache.",
    use: "Si la mémoire se remplit, le prototype de SGLang peut évincer une branche inutilisée. Les autres conversations qui partent du même tronc peuvent encore réutiliser les instructions communes.",
    source: "AC-SGL-PAPER",
  },
  "cache-pagine": {
    why: "La longueur finale d’une réponse est inconnue à son arrivée. Allouer le cache par blocs à mesure qu’elle grandit évite de réserver d’emblée un grand espace contigu pour chaque réponse.",
    use: "Avec quatre places par bloc, le neuvième token ouvre un troisième bloc. Le moteur l’ajoute à la table de la séquence, même si ce bloc est éloigné des deux premiers en mémoire.",
    source: "ATTF-PAGEDATTENTION",
  },
  "ordonnancement-continu": {
    why: "Attendre la fin de la plus longue réponse d’un lot laisse des places vacantes. En recomposant le lot à chaque tour, l’ordonnanceur peut accueillir une nouvelle demande pendant que les réponses longues continuent.",
    use: "Quand une traduction courte se termine à côté d’un long résumé, une question en file peut occuper la place libérée dès le tour suivant si son état tient en mémoire.",
    source: "AC-ORCA",
  },
  "prefill-par-morceaux": {
    why: "L’arrivée d’un long document peut suspendre les réponses déjà à l’écran pendant que le moteur traite le document entier. Le découpage permet d’alterner lecture du prompt et génération sur les requêtes en cours.",
    use: "Dans un tour limité à 128 positions, huit réponses qui avancent d’un token laissent 120 positions au document. Un prompt de 360 positions peut ainsi progresser sur trois tours.",
    source: "AC-SARATHI-SERVE",
  },
  "desagregation-pd": {
    why: "Lire de longs prompts et faire avancer des réponses courtes sollicitent différemment les GPU. Affecter chaque phase à son propre groupe permet d’en ajuster la capacité, mais impose de transférer l’historique entre les deux.",
    use: "Avant d’envisager DistServe sur huit GPU, compter les copies des poids. Si une copie occupe déjà les huit GPU, il en faudrait seize pour deux groupes disjoints de cette taille.",
    source: "AC-DISTSERVE",
  },
  "decodage-speculatif": {
    why: "Générer une réponse demande des passages successifs du grand modèle. Un brouillon propose quelques tokens pour que la cible vérifie plusieurs positions en un passage.",
    use: "En mode glouton, si « un ciel gris » est proposé mais que la cible préfère « bleu » au troisième rang, le tour peut livrer « un ciel bleu ». La suite repart après la correction.",
    source: "AC-SPEC-DECODE",
  },
  "verification-speculative": {
    why: "Un brouillon peut proposer trop souvent un token par rapport à la cible. Le test d’acceptation et le tirage de correction compensent cet écart pour préserver les probabilités de génération de la cible.",
    use: "Si le brouillon propose A dans 80 % des cas et que la cible lui attribue 50 %, accepter cinq propositions A sur huit en moyenne fournit exactement les 50 % attendus.",
    source: "AC-SPEC-DECODE",
  },
  "acceptation-speculative": {
    why: "Le nombre de candidats retenus décrit la fidélité du brouillon. Pour savoir si sa vérification vaut le temps dépensé, il faut aussi compter tous les tokens émis par tour et chronométrer le tour complet.",
    use: "Sur deux tours, quatre candidats sont acceptés sur huit proposés au total, soit 50 % d’acceptation. Avec un token de la cible ajouté à chaque tour, la réponse avance de trois tokens par tour en moyenne.",
    source: "AC-SPEC-DECODE",
  },
  "mtp-inference": {
    why: "Dans DeepSeek-V3, le module entraîné à prévoir un token supplémentaire peut servir de brouillon. Il exploite l’état déjà calculé et le token que vient de choisir la cible pour anticiper la suite.",
    use: "Supposons un token par mot. Après « le ciel », la cible émet « est ». Le module utilise l’état de « ciel » et le token « est » pour proposer « bleu ». En mode glouton, la cible doit à son tour choisir « bleu » pour accepter ce brouillon.",
    source: "AC-DEEPSEEK-V3-MTP",
  },
  eagle: {
    why: "Après un même préfixe, deux choix de token peuvent mener à des suites différentes. EAGLE utilise le token choisi pour estimer l’état interne de sa branche.",
    use: "Dans un arbre proposant « il vient » et « elle part », vérifier « vient » demande de voir « il » et le préfixe commun. Masquer « elle » préserve le contexte de la première proposition.",
    source: "AC-EAGLE",
  },
  dspark: {
    why: "Préparer les scores d’un bloc entier en parallèle évite plusieurs passages du brouillon, mais ces scores ignorent les choix qui viennent d’être faits. La tête de Markov de DSpark les ajuste avec le token proposé juste avant.",
    use: "Si la première proposition change, recalculer cette petite correction peut modifier le classement des candidats au deuxième rang tout en conservant les scores de base du bloc.",
    source: "AC-DSPARK",
  },
  dflash: {
    why: "Proposer des tokens un par un peut rendre le brouillon lui-même coûteux. DFlash utilise des états de la cible pour remplir en parallèle les positions masquées qui suivent un token déjà choisi.",
    use: "Pour interpréter un bloc de taille 16 dans l’article, compter une ancre connue et quinze propositions. Seul le préfixe que la cible accepte peut prolonger la réponse avant son propre token.",
    source: "AC-DFLASH",
  },

  "lecture-transformer": {
    why: "Traduire un mot exige parfois de consulter la fin de la phrase source, alors que la fin de la traduction est encore inconnue. Le Transformer donne au décodeur des règles de lecture distinctes pour ces deux séquences.",
    use: "Pour vérifier un masque de traduction, modifier un mot cible futur. La prédiction courante doit rester identique, tandis qu’un changement dans la phrase source peut l’influencer.",
    source: "ACA-LNG-ATTN",
  },
  "lecture-bert": {
    why: "Pour comprendre un mot ambigu, les mots situés à sa droite peuvent être décisifs. BERT apprend à reconstruire des tokens choisis dans une phrase en utilisant le contexte des deux côtés.",
    use: "Pour contrôler un lot d’entraînement construit selon l’article, compter les positions à prédire. Sur 1 000 positions éligibles, on attend 150 cibles et seulement 120 remplacements explicites par [MASK] en moyenne.",
    source: "ACA-LNG-BERT",
  },
  "lecture-rag": {
    why: "Une réponse factuelle peut dépendre de plusieurs passages retrouvés. L’article montre deux manières de tenir compte de cette incertitude, en combinant les probabilités pour la réponse entière ou pour chaque token.",
    use: "Dans l’exemple « lac bleu », un passage soutient surtout « lac » et l’autre « bleu ». Calculer les deux scores explique pourquoi le mélange par token favorise ici cette réponse.",
    source: "ACA-LNG-RAG",
  },
  "lecture-lora": {
    why: "Adapter tous les poids à chaque nouvelle tâche multiplie les paramètres à entraîner et à conserver. LoRA garde la matrice d’origine et apprend une correction décrite par deux matrices plus petites.",
    use: "Pour budgéter un adaptateur de rang 8 sur une projection de 4 096 par 4 096, compter 65 536 coefficients entraînables. Répéter ce calcul pour chaque projection ciblée donne le budget de l’adaptateur.",
    source: "ACA-LNG-LORA",
  },
  "lecture-mtp": {
    why: "Avec une seule prédiction, chaque préfixe reçoit un signal d’apprentissage limité au prochain token. Des têtes distinctes entraînent la représentation commune à anticiper plusieurs positions.",
    use: "Dans l’exemple de code, la deuxième tête prévoit le « 3 » de « si x < 3 » en ayant lu seulement « si x ». Ce décalage détermine son étiquette d’entraînement.",
    source: "ACA-LNG-MTP",
  },
  "papier-edgecrafter": {
    why: "Une étiquette par image renseigne peu sur la position d’un objet. EdgeCrafter entraîne un petit modèle à reproduire, patch par patch, les représentations de deux couches d’un enseignant spécialisé en détection.",
    use: "Si la perte de distillation reste positive sur un patch, comparer les deux cibles de l’enseignant. Lorsqu’elles diffèrent, même leur point milieu laisse une erreur résiduelle.",
    source: "ACA-VIS-EDGE",
  },
  "papier-gtr": {
    why: "En parcourant une image ligne par ligne, une couche récurrente peut séparer dans sa séquence deux régions pourtant voisines. Changer de direction à chaque couche transmet du contexte dans les deux dimensions.",
    use: "Sur une grille de trois colonnes, le patch juste en dessous du premier arrive trois pas plus tard en lecture par lignes, mais dès le pas suivant en lecture par colonnes.",
    source: "ACA-VIS-GTR",
  },
  "papier-detr": {
    why: "Deux objets proches peuvent tous deux sembler correspondre à la même boîte prédite. À l’entraînement, DETR choisit une affectation globale qui attribue une prédiction distincte à chaque objet annoté.",
    use: "Avec trois prédictions pour deux objets, comparer les coûts totaux des paires possibles. La prédiction restante apprend la classe « aucun objet », sans recevoir de boîte cible.",
    source: "ACA-VIS-DETR",
  },
  "papier-gqa": {
    why: "Conserver des clés et des valeurs différentes pour chaque tête alourdit le cache de décodage. GQA permet à plusieurs têtes de requête de partager ces données avec des pondérations propres à chacune.",
    use: "Dans un exemple à quatre têtes de même dimension, les réunir en deux groupes divise par deux le stockage brut des clés et valeurs. Les quatre sorties d’attention peuvent rester différentes.",
    source: "ACA-ARCH-GQA",
  },
  "papier-kimi-linear": {
    why: "Conserver une entrée de cache pour chaque token dans chaque couche coûte de plus en plus de mémoire. Kimi Linear alterne des couches récurrentes à état fixe et des couches d’attention qui peuvent relire directement les positions passées.",
    use: "Doubler la longueur du contexte double le volume brut du cache des couches MLA. Dans le même modèle, les matrices récurrentes des couches KDA gardent leurs dimensions.",
    source: "TOPK-LINEAR-PAPER-PIN",
  },
  "article-pagedattention": {
    why: "Lorsque plusieurs réponses partent du même prompt, dupliquer tout son cache occupe de la mémoire avant même que les réponses divergent. PagedAttention partage les blocs communs et copie un bloc partagé lorsqu’une branche doit le modifier.",
    use: "Pour chiffrer l’économie sur deux réponses, compter une seule fois leurs blocs communs remplis puis ajouter les blocs privés nécessaires à leurs suites. Les cases encore libres restent réservées.",
    source: "ATTF-PAGEDATTENTION",
  },
  "article-distserve": {
    why: "Un service peut produire beaucoup de tokens tout en faisant trop attendre une partie des utilisateurs. DistServe dimensionne séparément lecture et génération selon deux délais, celui du premier token et le temps moyen par token suivant.",
    use: "Dans l’exercice, 88 % des requêtes respectent les deux délais. Pour un objectif de 90 %, cette charge échoue même si le débit moyen paraît suffisant.",
    source: "AC-DISTSERVE",
  },
  "article-sarathi-serve": {
    why: "Lorsqu’un long prompt monopolise un tour, les lecteurs des autres réponses subissent une pause. Sarathi-Serve combine des segments de ce prompt avec les tokens des générations en cours pour limiter les interruptions.",
    use: "Pour comparer deux variantes du tableau 4, examiner le délai médian du premier token et l’intervalle entre tokens au 99ᵉ percentile. Sur openchat_sharegpt4, raccourcir les longues pauses peut retarder le premier token.",
    source: "AC-SARATHI-SERVE",
  },
  "article-speculative-decoding": {
    why: "Limiter les passages successifs de la cible économise du temps si les tokens acceptés compensent le coût de proposition et de vérification. L’article permet de comparer ce compromis entre brouillons.",
    use: "Au tableau 2, comparer T5-small et T5-large en traduction à température nulle. Avec le petit brouillon, les auteurs obtiennent une accélération supérieure malgré une acceptation plus faible.",
    source: "AC-SPEC-DECODE",
  },
  "article-eagle": {
    why: "Quand la cible écarte le premier token d’une chaîne, le reste de cette chaîne devient inutilisable. EAGLE fait aussi vérifier des branches alternatives en préservant l’historique propre à chacune.",
    use: "Pour décider si l’arbre mérite son calcul supplémentaire dans l’essai sur Vicuna, comparer la longueur acceptée en chaîne et en arbre au tableau 5, puis vérifier le gain de temps dans la figure 7.",
    source: "AC-EAGLE",
  },
  "article-dflash": {
    why: "Un bloc de propositions calculé en parallèle coûte un passage du brouillon, même si la cible en rejette le début. DFlash étudie combien de tokens ce travail fournit réellement selon la tâche.",
    use: "Pour interpréter un résultat conversationnel, comparer MT-Bench et MATH-500 avec Qwen3-8B à largeur 16 et température nulle. Dans ce protocole, un tour fait moins avancer la conversation que la résolution de problèmes mathématiques.",
    source: "AC-DFLASH",
  },
  "article-dspark": {
    why: "Faire vérifier un candidat de plus coûte du temps, surtout si les candidats précédents ont peu de chances d’être tous acceptés. DSpark combine leurs probabilités estimées avec la cadence mesurée pour plusieurs tailles de lot.",
    use: "Dans l’exemple chiffré, comparer deux puis trois candidats prévus. La troisième position allonge la suite attendue mais ralentit assez les tours pour réduire le nombre estimé de tokens par seconde.",
    source: "AC-DSPARK",
  },
  "papier-flashattention": {
    why: "Écrire puis relire toute la matrice des scores d’attention en mémoire GPU peut coûter plus cher que certaines opérations de calcul. FlashAttention accumule le résultat par blocs sans stocker cette matrice entière.",
    use: "Pour expliquer les temps de la figure 2 sur A100, lire le volume transféré avec le nombre d’opérations. Le trafic mémoire baisse alors même que le calcul total augmente dans cet essai.",
    source: "ATTF-FLASHATTENTION",
  },
  "papier-formats-fp8": {
    why: "Dans un nombre sur huit bits, les bits consacrés à l’exposant déterminent la plage disponible et ceux de la fraction règlent la finesse de l’arrondi. Le choix du format et de l’échelle dépend des valeurs à conserver.",
    use: "Pour diagnostiquer une saturation en E4M3, essayer 480 à échelle unitaire puis à échelle deux. À l’échelle deux, le code représente 240 et restitue 480 après multiplication. En revanche, la plus petite valeur positive restituable passe de 2⁻⁹ à 2⁻⁸.",
    source: "ACAD-FP8-FORMATS",
  },
  "article-sglang": {
    why: "Des appels successifs peuvent poser des questions différentes après les mêmes exemples ou la même image. RadixAttention retrouve les états du début commun et réduit le nombre de positions à recalculer.",
    use: "Pour mesurer ce partage sur trois appels, compter les positions retrouvées parmi toutes les positions soumises. Dans l’exercice, deux appels profitent du cache, mais seulement dix positions sur dix-neuf sont réutilisées.",
    source: "AC-SGL-PAPER",
  },
} satisfies Record<string, Purpose>
