import type { Citation } from "../types"
import type { PaperStudy } from "./types"

const paging = (at: string, page: number): Citation => ({ id: "ATTF-PAGEDATTENTION", at, page })
const dist = (at: string, page: number): Citation => ({ id: "AC-DISTSERVE", at, page })
const sarathi = (at: string, page: number): Citation => ({ id: "AC-SARATHI-SERVE", at, page })
const sgl = (at: string, page: number): Citation => ({ id: "AC-SGL-PAPER", at, page })

export const studies: Record<string, PaperStudy> = {
  "article-pagedattention": {
    vocabulary: [
      { term: "Bloc logique", meaning: "Groupe de B positions consécutives dans une séquence. La table de cette séquence donne le numéro du bloc physique correspondant.", lesson: "cache-pagine" },
      { term: "Compteur de références", meaning: "Nombre de séquences dont la table pointe vers le même bloc physique." },
      { term: "Copie à l’écriture", meaning: "Duplication d’un bloc partagé au moment où une branche doit y écrire un état qui lui est propre." },
    ],
    mechanism: [
      { title: "Combien de place réserver à une réponse de longueur inconnue ?", paragraphs: [
        "Après le prompt, chaque nouveau pas ajoute des clés et des valeurs au cache KV. Réserver dès l’admission un espace contigu pour la longueur maximale immobilise des positions vides. Si des séquences finissent à des moments différents, elles laissent aussi des trous entre les régions occupées. Une nouvelle région contiguë peut être trop grande pour chacun de ces trous, même si leur somme suffirait.",
        "vLLM divise la réserve en blocs de même capacité. Le gestionnaire attribue un bloc libre quand une séquence franchit une frontière. Seul son dernier bloc peut rester partiellement rempli. On peut donc compter la capacité immobilisée en blocs physiques distincts.",
      ], source: paging("v1, §3, figures 2–3, puis §4.2, gestion du cache KV", 4) },
      { title: "Retrouver une position sans déplacer son vecteur", paragraphs: [
        "Pour la position i comptée depuis zéro, le bloc logique vaut ⌊i/B⌋ et le décalage vaut i modulo B. Le noyau consulte la table avant de lire les clés et valeurs au bon décalage. Deux blocs consécutifs dans la phrase peuvent ainsi porter des numéros physiques très éloignés.",
        "L’équation 4 groupe les produits entre la requête et les clés par bloc. Le dénominateur du softmax porte sur l’ensemble des positions causales valides, puis les valeurs contribuent à une même sortie. Normaliser séparément chaque bloc donnerait trop de poids à un bloc dont toutes les clés ont des scores faibles.",
      ], source: paging("v1, §4.1 équation 4 et figure 5, §4.2–4.3 et figure 6", 5) },
      { title: "Partager le prompt jusqu’à la première écriture divergente", paragraphs: [
        "Au départ de deux échantillonnages parallèles, les deux tables peuvent pointer vers les mêmes blocs. Un bloc plein du prompt reste lisible par les deux branches pendant toute leur vie. Si le dernier bloc est partiel, écrire deux continuations distinctes dans la même case écraserait l’une des deux. Le gestionnaire donne alors une copie privée à l’une des branches et ajuste les compteurs.",
        "Quand une branche finit, ses références sont retirées. Un bloc redevient disponible au compteur zéro. Des blocs plus petits réduisent les cases perdues en fin de séquence mais multiplient les entrées de table et les accès indirects. Le compromis dépend de la distribution des longueurs et du noyau.",
      ], source: paging("v1, §4.4, Parallel sampling et Beam search, figures 8–9, §7.2 figure 18b", 7) },
    ],
    diagram: {
      file: "figures/articles/article-pagedattention.svg", title: "Deux tables, trois blocs physiques",
      alt: "Après divergence, les deux tables utilisent P7. A utilise aussi P2 contenant e f x, B utilise P5 contenant e f y. La fin de B libère uniquement P5.",
      caption: "Exemple construit avec quatre emplacements par bloc. Une lettre désigne l’état KV d’une position.",
      regions: [
        { label: "Tables des branches", box: [2, 18, 54, 29], explanation: "Les listes se lisent par numéro logique croissant. Les positions 0 à 3 passent par leur première entrée, identique pour A et B. Les positions 4 à 6 passent par leur deuxième entrée, désormais différente." },
        { label: "Bloc partagé P7", box: [2, 53, 95, 10], explanation: "Un seul exemplaire physique de a, b, c et d sert les deux lectures. Son compteur vaut deux. Le gestionnaire enregistre deux références, même si la charge mémoire du bloc est payée une seule fois." },
        { label: "Blocs privés P2 et P5", box: [2, 64, 95, 22], explanation: "Les deux blocs contiennent e et f, copiés avec le dernier bloc partiel. Le décalage 2 accueille x pour A et y pour B. Une case reste libre dans chacun." },
        { label: "Fin de la branche B", box: [2, 87, 96, 11], explanation: "Seules les entrées de B sont décrémentées. P5 retourne à la liste libre. A peut poursuivre ses lectures sur P7 et écrire dans la case restante de P2." },
      ], source: paging("v1, mécanismes des figures 6–8, numéros et branches de l’exemple pédagogique", 7) },
    worked: {
      title: "Retrouver x, puis libérer B", assumptions: "Blocs de quatre cases. Les deux branches partagent d’abord les six états a à f dans P7 et P2. Le prochain pas écrit x pour A et y pour B.",
      steps: [
        { label: "Traduire", detail: "La septième position porte l’indice 6. Division entière par 4 → bloc logique 1, reste 2. Avant divergence, les deux tables désignent P2 pour ce bloc." },
        { label: "Séparer", detail: "Copier le contenu utile e, f de P2 dans P5 pour B. Les tables deviennent A = [7, 2] et B = [7, 5]. Les écritures au décalage 2 vont dans deux blocs différents." },
        { label: "Compter", detail: "Trois blocs réservent 12 cases physiques. Dix sont remplies, soit 4 + 3 + 3. Sans partage il faudrait quatre blocs pour les deux séquences, soit 16 cases réservées." },
        { label: "Relâcher", detail: "B finit. P5 passe de 1 à 0 référence, P7 de 2 à 1. A conserve deux blocs et sept états accessibles." },
      ], conclusion: "Le partage économise ici un bloc sur quatre, soit 25 % de la capacité réservée sans partage. Les deux cases libres des blocs privés constituent la fragmentation interne à cet instant.",
    },
    experiment: {
      title: "Combien de requêtes dans un lot réel ?", protocol: "Figure 13 de Kwon et al. Génération d’une séquence avec OPT-13B sur un A100 de 40 Go. Les longueurs proviennent de ShareGPT ou d’Alpaca et les arrivées suivent un processus de Poisson. Chaque cellule donne le nombre moyen de requêtes traitées ensemble.",
      columns: ["Allocation", "ShareGPT · 2 req/s", "Alpaca · 30 req/s"],
      rows: [["Orca Max", "7,00", "7,00"], ["Orca Pow2", "9,81", "43,24"], ["Orca Oracle", "13,62", "72,75"], ["vLLM", "30,42", "132,44"]],
      interpretation: "Sur ShareGPT, 30,42 / 13,62 ≈ 2,23. Même avec la longueur finale connue, Oracle réserve sa région en avance. La pagination laisse d’autres requêtes occuper la capacité avant que les séquences atteignent leur longueur finale.",
      boundary: "Orca est la réimplémentation des auteurs. Les cadences et les distributions de longueurs diffèrent entre colonnes. Pour la latence normalisée en secondes par token, il faut lire la figure 12.",
      source: paging("v1, tableau 1, §6.1–6.2, valeurs inscrites au-dessus des barres de la figure 13a–b", 10),
    },
    check: { question: "Si le prompt partagé contient exactement huit positions avec B = 4, que faut-il copier pour une neuvième position différente dans chaque branche ?", answer: "Les deux blocs existants sont pleins. Chaque branche reçoit un troisième bloc privé et y écrit au décalage zéro. Aucun contenu des deux blocs communs ne doit être copié." },
    demo: "pagination",
  },
  "article-distserve": {
    vocabulary: [
      { term: "TTFT", meaning: "Délai entre l’arrivée de la requête et l’émission du premier token, attente en file comprise.", lesson: "prefill" },
      { term: "TPOT", meaning: "Pour une requête de plusieurs tokens de sortie, délai entre le premier et le dernier divisé par le nombre d’intervalles.", lesson: "decode" },
      { term: "Goodput par GPU", meaning: "Taux maximal d’arrivées par GPU pour lequel la proportion demandée de requêtes satisfait conjointement les deux objectifs de latence.", lesson: "desagregation-pd" },
    ],
    mechanism: [
      { title: "Deux échéances pour une même requête", paragraphs: [
        "Le prefill calcule en parallèle les états du prompt et produit le premier token. Le décodage reprend ces états et avance d’un token par séquence et par pas. Sur les mêmes GPU, un long prefill peut retarder le prochain token de nombreux lecteurs. Donner la priorité aux décodages peut à son tour prolonger l’attente des nouveaux prompts.",
        "Les auteurs choisissent la proportion de requêtes qui tiennent simultanément les deux délais. Deux taux séparés de 90 % peuvent concerner des requêtes différentes. Pour trouver le goodput, il faut augmenter la charge offerte, vérifier ce critère conjoint, puis rapporter le taux soutenable au nombre total de GPU mobilisés.",
      ], source: dist("v3, §1–2.3, définitions de TTFT, TPOT et per-GPU goodput, figures 1–2", 2) },
      { title: "Ce qui reste sur place et ce qui traverse le lien", paragraphs: [
        "Une instance de prefill et une instance de décodage détiennent chacune tous les poids nécessaires au modèle. Chaque copie peut être répartie entre plusieurs GPU. Le second groupe possède déjà ses poids quand une requête lui arrive. Il lui manque néanmoins les clés et valeurs calculées pour ce prompt, à toutes les couches concernées, ainsi que l’identité du token à poursuivre.",
        "Pour un cache dense uniforme, le volume brut du prompt vaut longueur × couches × têtes KV × dimension par tête × 2 pour K et V × octets par élément. Avec une liaison lente ou plusieurs transferts concurrents, ce volume peut créer une nouvelle file. Dans DistServe, l’instance de décodage demande le transfert quand elle peut recevoir la requête. En attendant cette demande, le prefill garde le cache en mémoire. Sous une arrivée en rafale, cette attente occupe donc encore de la mémoire côté prefill.",
      ], source: dist("v3, §2.3, Opportunities, §3.3, Communication overhead, §4.3 et figure 6", 8) },
      { title: "Dimensionner les instances et choisir le placement", paragraphs: [
        "Le prefill profite d’un parallélisme qui réduit le délai d’un long prompt ou absorbe la file d’attente. Le décodage peut grouper de nombreuses séquences pour amortir la lecture des poids. DistServe simule les délais de différents plans de parallélisme, puis dimensionne les groupes selon la charge. Une répartition identique de GPU dans les deux phases peut laisser une file saturée et l’autre presque vide.",
        "Lorsque l’interconnexion entre nœuds est lente, le plan place les étages homologues du pipeline sur le même nœud afin que leurs états KV traversent un lien local. Le coût inclut deux copies complètes. Un modèle exigeant huit GPU par copie ne permettrait pas ces deux groupes disjoints sur un seul nœud de huit GPU.",
      ], source: dist("v3, §3.1–3.3, §4.1–4.3, algorithmes 1–2, §7 Resource-constrained scenarios", 7) },
    ],
    diagram: {
      file: "figures/articles/article-distserve.svg", title: "Le temps entre les deux premiers tokens",
      alt: "Chronogramme de 0 à 104 millisecondes. Premier token à 50 ms, transfert du cache jusqu’à 60 ms, attente jusqu’à 68 ms, puis trois décodages de 12 ms.",
      caption: "Chronogramme calculé pour une requête fictive. Les trois lignes emploient la même échelle en millisecondes.",
      regions: [
        { label: "Instance de prefill", box: [1, 23, 58, 18], explanation: "Dix millisecondes d’attente, puis quarante de calcul. Le premier token peut être émis à 50 ms. L’instance P a déjà appliqué toutes les couches du modèle au prompt." },
        { label: "Transfert de l’état", box: [47, 42, 30, 18], explanation: "Les 128 Mio de KV occupent ici le lien de 50 à 60 ms. Les poids sont résidents de part et d’autre. Une bande passante utile divisée par deux porterait cette étape à 20 ms, toutes choses égales." },
        { label: "Instance de décodage", box: [57, 59, 41, 20], explanation: "L’instance D a ses propres poids. Après réception et huit millisecondes d’attente, chaque pas ajoute un token. Le deuxième arrive à 80 ms, trente millisecondes après le premier." },
        { label: "Intervalles de sortie", box: [1, 81, 97, 17], explanation: "La moyenne des trois intervalles 30, 12 et 12 vaut 18 ms. Un objectif sur le TPOT moyen d’une requête autorise donc un intervalle individuel plus long." },
      ], source: dist("v3, figure 6 et §1 pour les métriques, durées et dimensions construites pour cet exemple", 8) },
    worked: {
      title: "Du volume KV au critère de service", assumptions: "Exemple fictif avec 1 024 positions, 32 couches, 8 têtes KV de dimension 128 en 2 octets. Lien utile de 12,5 Gio/s, sans contention. Objectifs de 55 ms au premier token et 20 ms en moyenne ensuite.",
      steps: [
        { label: "Transférer", detail: "1 024 × 32 × 8 × 128 × 2 × 2 = 134 217 728 octets, soit 128 Mio. Le transfert seul prend 0,125 Gio / 12,5 Gio/s = 0,010 s." },
        { label: "Chronométrer", detail: "Le premier token arrive à 50 ms. Après transfert, attente et trois pas, les suivants arrivent à 80, 92 et 104 ms. Le TPOT est (104 − 50) / 3 = 18 ms. Cette requête satisfait les deux objectifs." },
        { label: "Tester la charge", detail: "Supposons maintenant 100 requêtes observées à 10 req/s sur quatre GPU. Neuf dépassent le TTFT, sept le TPOT et quatre les deux. Il reste 100 − (9 + 7 − 4) = 88 réussites conjointes." },
      ], conclusion: "Ce palier offre 2,5 req/s/GPU et atteint 88 % de satisfaction. Pour un seuil de 90 %, il échoue. Il faut tester d’autres paliers pour identifier le taux maximal soutenable.",
    },
    experiment: {
      title: "Comment la tâche change le taux soutenable", protocol: "Zhong et al. servent OPT-66B en FP16 sur leur grappe de 32 A100 SXM de 80 Go, avec NVLink par nœud et 25 Gbit/s entre nœuds. Arrivées de Poisson. Le tableau 1 fixe les délais. La figure 9 et le texte du §6.2 comparent le taux par GPU compatible avec plus de 90 % de requêtes conformes.",
      columns: ["Trace", "Objectifs TTFT / TPOT", "DistServe / vLLM", "DistServe / DeepSpeed-MII"],
      rows: [["HumanEval · code", "125 / 200 ms", "5,7 ×", "1,6 ×"], ["LongBench · résumé", "15 000 / 150 ms", "4,3 ×", "1,8 ×"]],
      interpretation: "Sur HumanEval, le premier token doit arriver en 125 ms. Sur LongBench, le délai initial autorisé est cent vingt fois plus grand et l’intervalle moyen permis ensuite est plus court. Pour les deux traces, le tableau 3 donne TP4 pour le prefill et TP2 avec deux étages de pipeline pour le décodage.",
      boundary: "Les facteurs comparent des taux d’arrivée sous objectifs dans chaque ligne. Les 32 GPU décrivent la grappe disponible. Le nombre de GPU effectivement mobilisés intervient dans la normalisation.",
      source: dist("v3, §6.1 tableau 1, §6.2 figure 9a–b et paragraphes Code completion et Summarization, annexe B tableau 3", 11),
    },
    check: { question: "Si 93 requêtes sur 100 respectent le TTFT et 94 le TPOT, quelles proportions de réussite conjointe sont possibles ?", answer: "Entre 87 % et 93 %. Le minimum vaut 93 + 94 − 100. Le maximum est 93 lorsque toutes les requêtes conformes sur le TTFT réussissent aussi le TPOT. Le seuil de 90 % exige donc l’intersection effective." },
  },
  "article-sarathi-serve": {
    vocabulary: [
      { term: "Prefill segmenté", meaning: "Traitement successif de morceaux du même prompt, avec conservation du KV des morceaux précédents.", lesson: "prefill-par-morceaux" },
      { term: "Lot hybride", meaning: "Itération qui traite à la fois des positions d’entrée et des pas de décodage de requêtes déjà actives.", lesson: "ordonnancement-continu" },
      { term: "TBT", meaning: "Temps entre deux tokens de sortie consécutifs. Le P99 décrit la valeur sous laquelle tombent environ 99 % des intervalles observés." },
    ],
    mechanism: [
      { title: "Pourquoi une nouvelle entrée ralentit une sortie en cours", paragraphs: [
        "En génération autorégressive, une séquence active fournit une seule nouvelle position de calcul par pas. Un petit lot peut donc passer une grande partie de son temps à lire les poids. Un prompt de plusieurs milliers de positions présente au contraire beaucoup de calcul parallèle. L’ajouter tout entier à l’itération allonge le temps que les lecteurs déjà servis attendent avant leur prochain token.",
        "Accorder une priorité absolue aux décodages protège momentanément ces lecteurs mais peut retarder le premier token des nouveaux venus. Pour évaluer une politique, les auteurs regardent le TTFT des arrivants et les intervalles TBT individuels des réponses en cours. Un retard isolé peut apparaître au P99 du TBT alors qu’une moyenne par réponse l’atténuerait.",
      ], source: sarathi("v3, §2.4–2.5, §3.1–3.2 et figure 7", 6) },
      { title: "Reprendre un morceau au bon endroit", paragraphs: [
        "Le découpage conserve l’ordre causal. Une position du deuxième morceau peut consulter toutes les clés et valeurs du premier ainsi que les positions autorisées du morceau courant. Le moteur conserve donc les états calculés au premier passage. Relancer le deuxième morceau avec des positions remises à zéro ou sans ce passé changerait les prédictions.",
        "Le prompt ne livre son premier token qu’après son dernier morceau. Réduire la taille des morceaux multiplie les passages, diminue parfois l’efficacité des multiplications et impose de relire le KV des morceaux antérieurs pour l’attention. Le nombre de paires de positions à traiter en attention reste identique. Ce sont les lectures en mémoire, les lancements de noyaux et leur efficacité qui peuvent renchérir le prefill. En contrepartie, les autres séquences avancent entre les morceaux.",
      ], source: sarathi("v3, §4.1 Chunked-prefills, §4.3 Determining Token Budget, §5.4.1 figure 14", 7) },
      { title: "Construire le lot sous une contrainte de tokens", paragraphs: [
        "À chaque itération, l’algorithme 3 inscrit d’abord un token pour chaque décodage en cours. Avec un budget τ et d séquences en décodage, il reste au plus τ − d positions de prefill. Un prompt partiellement traité reprend en premier. Les requêtes nouvelles peuvent utiliser les places restantes. Un prompt terminé rejoint les décodages au tour suivant.",
        "La présence des décodages à chaque tour évite de les suspendre pour servir un prefill entier. Si les décodages remplissent déjà le budget, le prochain prompt attend une place. Leur attente dépend encore de la durée du lot mixte. Les auteurs décrivent un choix de budget par profilage selon le modèle, le GPU et le délai visé. Deux lots de même nombre de positions peuvent avoir des durées différentes lorsque la longueur de contexte change.",
      ], source: sarathi("v3, §4.2, algorithme 3 lignes 6–23 et figure 9, §4.3", 9) },
    ],
    diagram: {
      file: "figures/articles/article-sarathi-serve.svg", title: "Huit positions disponibles à chaque tour",
      alt: "Grille de quatre tours par huit positions. A, B et C décodent à chaque tour. Le prompt P avance de cinq, cinq et deux positions, puis décode au quatrième tour.",
      caption: "Une case représente une position traitée. A, B et C sont déjà en décodage à l’arrivée du prompt P. Les colonnes comptent des places dans un lot.",
      regions: [
        { label: "Décodages prioritaires", box: [14, 21, 28, 54], explanation: "Les trois premières places sont occupées à chaque tour par A, B et C. Les lettres indiquent la requête. À chaque nouveau tour, une autre position de cette requête est traitée." },
        { label: "Deux morceaux de cinq", box: [42, 21, 46, 26], explanation: "Le budget de huit laisse cinq places au prompt P. Le deuxième tour reprend les positions 6 à 10. Son attention peut relire les cinq positions du premier tour." },
        { label: "Le dernier morceau", box: [42, 47, 46, 14], explanation: "Deux positions suffisent pour terminer P. Les trois dernières cases du tour sont libres faute d’autre requête. P dispose alors du contexte nécessaire pour émettre son premier token." },
        { label: "Passage en décodage", box: [14, 60, 74, 15], explanation: "Au tour 4, P utilise une seule place de décodage, comme A, B et C. Cette opération traite le premier token généré afin de produire le deuxième." },
      ], source: sarathi("v3, algorithme 3 et figure 7, grille et longueurs pédagogiques originales", 9) },
    worked: {
      title: "Admettre douze positions sans manquer un tour de décodage", assumptions: "Budget fixe de huit. Trois décodages ne se terminent pas durant l’exemple. Un seul nouveau prompt P de douze positions arrive au premier tour. Aucune autre requête ne se présente.",
      steps: [
        { label: "Tours 1 et 2", detail: "Chaque fois, 8 − 3 = 5 places vont à P. Après le premier tour, 7 positions de prompt restent à traiter. Après le deuxième, il en reste 2. Les trois autres requêtes ont chacune avancé deux fois." },
        { label: "Tour 3", detail: "Le lot contient 3 positions de décodage et les 2 dernières de P. Occupation 5/8. P produit son premier token à la fin de ce tour." },
        { label: "Tour 4", detail: "Quatre décodages sont actifs. La nouvelle requête obtient son deuxième token. Sur les quatre tours, le moteur a traité 8 + 8 + 5 + 4 = 25 positions, dont 12 de prompt et 13 de décodage." },
      ], conclusion: "Les trois séquences initiales progressent à chacun des quatre tours. Pour convertir ce calendrier en délais de lecture, il faut mesurer la durée de chaque tour sur le modèle et la machine concernés.",
    },
    experiment: {
      title: "Isoler les effets du mélange et du découpage", protocol: "Tableau 4 d’Agrawal et al. Yi-34B, TP2 sur deux A100 de 80 Go, 128 requêtes, budget annoncé de 1 024 tokens. Valeurs en secondes. Les colonnes juxtaposent le délai médian au premier token et le 99ᵉ percentile des délais entre tokens pour deux traces.",
      columns: ["Ordonnancement", "openchat_sharegpt4 · TTFT P50 / TBT P99", "arxiv_summarization · TTFT P50 / TBT P99"],
      rows: [["Lots mixtes seuls", "0,53 / 0,68 s", "3,78 / 1,38 s"], ["Prefills segmentés seuls", "1,04 / 0,17 s", "5,38 / 0,20 s"], ["Les deux", "0,76 / 0,14 s", "3,90 / 0,17 s"]],
      interpretation: "Sur openchat_sharegpt4, la combinaison ramène le P99 de 0,68 à 0,14 s face aux lots mixtes seuls, au prix de 0,23 s de plus au TTFT médian. Face au découpage seul, elle améliore les deux mesures. La référence choisie change donc la lecture du gain.",
      boundary: "Ces comparaisons portent sur des variantes du système des auteurs. Un budget de 1 024 tokens n’est pas une garantie de délai transportable à d’autres modèles ou GPU.",
      source: sarathi("v3, tableau 1 pour le matériel, §5.4.2 tableau 4 pour les deux traces, percentiles et unités", 13),
    },
    check: { question: "Si six décodages persistent avec le même budget de huit, combien de tours de prefill faut-il au même prompt de douze positions ?", answer: "Il reste deux places par tour. Douze positions exigent six tours, contre trois avec trois décodages. Cette différence modifie le nombre de tours avant le premier token. Leur durée en secondes reste à mesurer." },
  },
  "article-sglang": {
    vocabulary: [
      { term: "État de prompt", meaning: "Texte en construction et résultats nommés d’une branche du programme. Une primitive peut l’étendre, le dupliquer ou en lire une génération." },
      { term: "Arbre radix", meaning: "Index de préfixes dont chaque arête peut représenter plusieurs identifiants de tokens consécutifs.", lesson: "arbre-radix" },
      { term: "Taux de réutilisation", meaning: "Nombre de tokens de prompt servis depuis le KV déjà calculé, divisé par le nombre total de tokens de prompt soumis.", lesson: "cache-prefixe" },
    ],
    mechanism: [
      { title: "Lire un programme qui lance plusieurs générations", paragraphs: [
        "Dans l’exemple de la figure 2, un programme doit juger un texte à propos d’une image. Il construit un prompt commun contenant les deux, vérifie avec select leur lien, puis fork crée une branche par critère. Chaque branche ajoute son instruction avec extend et demande à gen une réponse nommée. La synthèse lit ces réponses et les incorpore dans un dernier prompt.",
        "Le préfixe commun et les instructions de chaque branche sont connus avant leurs réponses. L’interpréteur peut donc soumettre les branches indépendamment. Lire un résultat nommé introduit une dépendance et oblige son consommateur à attendre. Lors d’un fork, l’interpréteur peut aussi signaler le préfixe commun au moteur avant l’envoi des prompts complets.",
      ], source: sgl("v2, §2, figure 2 et primitives du langage, §3 Frontend hints", 3) },
      { title: "Couper une arête au premier token différent", paragraphs: [
        "Dans un modèle causal fixé, les vecteurs KV d’une position dépendent des tokens qui la précèdent et de cette position. L’index en mémoire CPU associe des séquences d’identifiants à des emplacements de KV sur le GPU. À l’arrivée d’un prompt, le moteur suit les arêtes jusqu’au plus long préfixe commun. Si une différence tombe au milieu d’une arête, il la scinde à cette position.",
        "Les clés et valeurs des positions communes sont réutilisables. Le moteur calcule le suffixe à partir de ce passé. Le prototype du papier utilise des pages d’un token. Cela lui permet de repartir au milieu d’une ancienne arête sans devoir aligner la longueur du préfixe sur un bloc de plusieurs tokens. Un mot identique réapparaissant après une divergence possède un contexte différent. Une simple recherche de mots communs entre deux textes donnerait ici une réponse incorrecte.",
      ], source: sgl("v2, §3 RadixAttention, figure 3 étapes 3–7, annexe A.1", 5) },
      { title: "Décider quel état conserver et quel appel lancer", paragraphs: [
        "Les tokens en activité et les entrées réutilisables se partagent la mémoire disponible. Sous pression, la politique retire une feuille ancienne dont le compteur d’utilisateurs actifs est nul. Elle préserve ainsi les ancêtres encore utiles à d’autres feuilles. Un préfixe qui a été évincé doit être recalculé au prochain passage.",
        "L’ordonnanceur peut privilégier les appels dont le préfixe correspond le plus longtemps au cache. Le théorème 3.1 relie un parcours en profondeur à un taux de réutilisation optimal pour un lot connu et un cache capable de contenir la requête la plus longue. En service, les arrivées futures sont inconnues. Le taux de tokens retrouvés dépend alors de la demande, de l’ordre d’exécution et de la capacité disponible. Une requête au préfixe rare risque aussi d’attendre si les préfixes fréquents passent toujours devant elle.",
      ], source: sgl("v2, §3 Cache-aware scheduling, théorème 3.1 et preuve en annexe A.3", 6) },
      { title: "Comment produire les parties imposées d’une réponse JSON ?", paragraphs: [
        "La sortie finale du programme de la figure 2 doit respecter un format. Une expression régulière est convertie en automate fini. Lorsque plusieurs caractères successifs sont imposés, le moteur compresse leurs transitions en une seule arête et peut traiter ensemble les tokens correspondants. Lorsqu’un choix redevient possible, le modèle reprend la génération parmi les continuations autorisées. Cette optimisation du décodage structuré complète la réutilisation des préfixes à l’entrée.",
      ], source: sgl("v2, §4 figure 4, annexe B.1–B.2, compression et retokenisation", 6) },
      { title: "Que peut réutiliser un programme qui appelle une API distante ?", paragraphs: [
        "Le §5 traite le cas où l’interpréteur a seulement accès au texte produit par une API. Dans l’exemple, un appel doit générer un nom, puis un second le métier après le libellé imposé « job: ». L’interpréteur autorise le premier appel à continuer au-delà du séparateur prévu. Si sa continuation contient le libellé attendu et la valeur suivante, le programme peut employer ce texte et économiser un aller-retour.",
        "Cette anticipation porte sur les appels du programme. Elle dépend du respect du gabarit dans la continuation. RadixAttention, de son côté, retrouve au sein du moteur les états KV de positions déjà calculées. Les mesures de débit multimodal du tableau 2 concernent le runtime des modèles ouverts.",
      ], source: sgl("v2, §5, Efficient Endpoint Calling with API Speculative Execution, exemple name/job", 7) },
    ],
    diagram: {
      file: "figures/articles/article-sglang.svg", title: "Chercher le plus long préfixe en cache",
      alt: "Deux prompts ont quatre identifiants communs 11 à 14. Leurs suffixes sont 21 22 et 31 32. Un troisième prompt reprend la première branche entière et ajoute 41.",
      caption: "Arbre après deux appels et consultation par un troisième. Chaque nombre désigne un identifiant de token fictif. Les segments de l’arbre regroupent plusieurs positions.",
      regions: [
        { label: "Tronc commun", box: [1, 21, 46, 35], explanation: "Le deuxième appel a provoqué une scission après le token 14. L’arête initiale regroupe quatre positions causales identiques. Une seule série de quatre états est nécessaire à cet endroit." },
        { label: "Deux continuations", box: [46, 15, 51, 45], explanation: "Comparer 21 à 31 suffit à choisir la branche. Pour le troisième appel, l’arête 21, 22 est déjà présente et correspond en entier. La branche 31, 32 reste disponible pour un autre prompt." },
        { label: "Frontière du calcul", box: [2, 65, 94, 31], explanation: "Les six premières positions du troisième prompt peuvent réutiliser leurs états KV. Le token 41 a besoin d’un calcul. Sa requête d’attention peut lire les six états déjà en cache." },
      ], source: sgl("v2, §3 et figure 3, exemple construit avec des identifiants distincts des exemples publiés", 5) },
    worked: {
      title: "Calculer le taux de réutilisation sur trois appels", assumptions: "Cache vide au départ, même modèle, trois prompts traités dans l’ordre, aucun indice de fork, aucune éviction. Les sorties éventuelles n’allongent aucun préfixe recherché. On compte les positions de prompt.",
      steps: [
        { label: "Premier appel", detail: "[11, 12, 13, 14, 21, 22] a six positions nouvelles. Le moteur matérialise les six états. Compte cumulé des tokens retrouvés : 0 sur 6." },
        { label: "Deuxième appel", detail: "[11, 12, 13, 14, 31, 32] scinde l’arête après 14. Quatre positions sont retrouvées et deux sont nouvelles. Le compteur cumulé est 4 sur 12." },
        { label: "Troisième appel", detail: "[11, 12, 13, 14, 21, 22, 41] retrouve le tronc et la première branche, soit six positions déjà disponibles. Une position nouvelle est ajoutée." },
      ], conclusion: "Le taux vaut (0 + 4 + 6) / (6 + 6 + 7) = 10/19 ≈ 52,6 %. Deux des trois appels ont trouvé au moins un token, mais cette proportion de requêtes, 2/3, mesure autre chose. Le dénominateur de RadixAttention est le nombre de positions soumises.",
    },
    experiment: {
      title: "Deux débits multimodaux avec des unités distinctes", protocol: "Tableau 2 de Zheng et al. Les auteurs opposent SGLang à l’implémentation Hugging Face Transformers des auteurs des modèles LLaVA. Pour les images, llava-bench-in-the-wild contient plusieurs questions sur une même image. Pour les vidéos, les auteurs utilisent ActivityNet. Une trame est une image individuelle d’une vidéo.",
      columns: ["Modèle · matériel", "Unité", "Implémentation d’origine", "SGLang"],
      rows: [["LLaVA-v1.5-7B · A10G 24 Go", "images/s", "0,18", "1,15"], ["LLaVA-NeXT-34B · A100 80 Go", "trames/s", "0,02", "0,10"]],
      interpretation: "Les questions associées à la même image peuvent retrouver des états correspondant à ses tokens visuels grâce à une clé dérivée de son contenu. La comparaison porte sur deux systèmes complets. La figure 8c fournit une ablation distincte pour étudier le rôle de plusieurs optimisations sur des programmes textuels.",
      boundary: "Chaque ligne emploie son propre modèle, son GPU et son unité de travail. Comparer les lignes directement, ou attribuer la totalité des écarts au seul arbre radix, dépasserait le protocole.",
      source: sgl("v2, §6.2 Results on multi-modal models, tableau 2, annexe C Additional experimental setups pour les GPU", 9),
    },
    check: { question: "Un prompt commence par [11, 12, 99, 14, 21, 22]. Combien de positions initiales peut-il réutiliser dans l’arbre illustré ?", answer: "Deux. L’identifiant 99 interrompt la correspondance après 12. Les positions ultérieures 14, 21 et 22 dépendent maintenant de 99. Il faut recalculer leurs états pour ce nouveau contexte." },
  },
}
