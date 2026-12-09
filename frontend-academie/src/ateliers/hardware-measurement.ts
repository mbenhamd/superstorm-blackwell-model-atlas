import type { CaseStudy } from "./types"
import { ask, cell, drawing, lanes, matrix, python, real, ref, state, time } from "./hardware-visuals"

const metrics = (passage: string) => ref("BI-G-METRICS", "GuideLLM v0.8.1 · " + passage)
const stats = (passage: string) =>
  ref("BI-G-REQUEST-STATS", "GuideLLM v0.8.1, request_stats.py · " + passage)
const slo = ref(
  "BI-G-SLO",
  "GuideLLM v0.8.1 · Declaring Objectives et Reading the Result, exemple du serveur simulé",
)
const apc = ref("ACAD-VLLM-APC", "vLLM v0.34.0 · Automatic Prefix Caching, Example Workloads et Limits")
const queue = ref("BI-V033-STATS", "vLLM v0.33.0 · stats.py, queued_time = scheduled_ts − queued_ts")
const workload = ref(
  "ATTF-PAGEDATTENTION",
  "Kwon et al., arXiv v1 · §6.1 Workloads, figure 11 (ShareGPT et Alpaca)",
)
const outputs = ref(
  "BI-G-OUTPUTS",
  "GuideLLM v0.8.1 · File-Based Outputs et Controlling Output File Size",
)
const quality = ref(
  "ACAD-MLPERF-QUALITY",
  "MLPerf Inference Datacenter · Benchmarks, Divisions et Submission Information",
)

export const measurement: Record<string, CaseStudy> = {
  "charge-travail": {
    simple:
      "Deux files peuvent avoir la même longueur moyenne et contenir des tâches très différentes. Pour prévoir ce qu’un service devra garder en mémoire, il faut aussi savoir si les documents les plus longs arrivent ensemble.",
    real: real(
      "ShareGPT et Alpaca dans l’étude PagedAttention",
      "Les prompts de ShareGPT sont en moyenne 8,4 fois plus longs que ceux d’Alpaca dans les données de Kwon et al. Faute d’horodatage, les auteurs simulent les arrivées selon un processus de Poisson. La figure 11 décrit les longueurs des deux charges.",
      workload,
    ),
    title: "Quatre documents, deux ordres d’arrivée",
    setup:
      "Un service admet deux documents à la fois et garde toutes leurs positions pendant le lot. Deux documents de 100 jetons et deux de 10 sont déjà prêts. Même moteur, aucun préfixe partagé, même nombre total de jetons.",
    states: [
      state(
        "Apparier un long et un court",
        matrix(
          "Positions à conserver en même temps",
          ["Document 1", "Document 2", "Total"],
          ["Lot A", "100", "10", "110"],
          ["Lot B", "100", "10", "110"],
        ),
        "Dans chaque lot, on additionne le long et le court. La taille moyenne des quatre entrées est (100 + 10 + 100 + 10)/4 = 55.",
        "Pic de 110 positions simultanées.",
      ),
      state(
        "Apparier les deux longs",
        matrix(
          "Les entrées sont les mêmes, l’ordre change",
          ["Document 1", "Document 2", "Total"],
          ["Lot A", "100", "100", cell("200", "amber")],
          ["Lot B", "10", "10", "20"],
        ),
        "Le nombre de positions conservées grimpe au premier lot. Les deux courts du second lot compensent sur la moyenne, après le pic.",
        "Toujours 55 jetons en moyenne, mais désormais 200 positions au maximum.",
      ),
    ],
    insight:
      "Même l’histogramme de longueurs est identique. Pour prévoir ce pic il manque l’ordre, la politique de constitution des lots et la durée de vie de chaque historique.",
    challenge: ask(
      "Avec un budget de 150 positions, quel ordre accepte les deux lots tels quels ?",
      "L’ordre mélangé seulement. Le lot long-long dépasse le budget de 50 positions. Il faut séparer les deux longs documents ou changer les conditions d’admission. Attendre avec le même lot et la même capacité ne suffit pas.",
    ),
    source: workload,
  },
  "isl-osl": {
    simple:
      "Une demande a deux longueurs. La première compte ce que le modèle reçoit, historique inclus. La seconde compte les morceaux qu’il produit réellement avant de s’arrêter.",
    real: real(
      "Les compteurs de GuideLLM",
      "Le schéma de GuideLLM conserve prompt_tokens et output_tokens puis calcule leur somme. Si le serveur omet le compte de sortie, son repli suppose un jeton par itération, hypothèse à vérifier pour des réponses groupées.",
      stats("prompt_tokens, output_tokens, total_tokens"),
    ),
    title: "Un résumé devient l’historique du tour suivant",
    setup:
      "Le système occupe 12 jetons, la première question 8 et sa réponse observée 6. La nouvelle question en occupe 4 et sa réponse observée 3. Ces comptes incluent déjà les séparateurs attribués à chaque bloc. Le client peut joindre ou omettre l’échange précédent.",
    states: [
      state(
        "Nouvelle question seule",
        lanes(
          "Contenu effectivement envoyé au second tour",
          ["Entrée", "système 12", "question 4"],
          ["Sortie", cell("réponse 3", "green")],
        ),
        "L’entrée de ce tour compte 12 + 4 = 16 jetons. Le plafond de génération fixé à 10 sert seulement de limite.",
        "ISL = 16, OSL = 3, total du tour = 19.",
      ),
      state(
        "Joindre le tour précédent",
        lanes(
          "La réponse passée devient du texte d’entrée",
          [
            "Entrée",
            "système 12",
            "ancienne question 8",
            cell("ancienne réponse 6", "accent"),
            "question 4",
          ],
          ["Sortie", cell("réponse 3", "green")],
        ),
        "Le client renvoie deux blocs de plus. La réponse de six jetons qui comptait en sortie au tour précédent compte maintenant dans l’entrée.",
        "ISL = 30, OSL = 3, total du tour = 33.",
      ),
    ],
    insight:
      "Un cache réutilisant le début de la conversation peut réduire le travail à fournir. Les jetons présents dans le prompt restent néanmoins des jetons d’entrée.",
    challenge: ask(
      "Si le plafond est porté de 10 à 50 et que le modèle s’arrête encore après trois jetons, que devient l’OSL ?",
      "Il reste égal à 3. Le plafond autorise une longueur, seul le nombre réellement émis décrit cette sortie.",
    ),
    source: stats("prompt_tokens, output_tokens et total_tokens"),
  },
  "charge-offerte": {
    simple:
      "On peut décider d’envoyer une demande toutes les secondes ou d’en envoyer une dès que la précédente se termine. Si le service ralentit, ces deux règles ne lui présentent plus le même travail.",
    real: real(
      "Les stratégies constant et synchronous de GuideLLM",
      "GuideLLM calcule les cibles de constant depuis un débit fixé. La stratégie synchronous dépend de la fin de la demande précédente. Le guide précise pourquoi un retard contre un calendrier d’arrivées est inapplicable à cette dernière.",
      metrics("Applicability of Dispatch Delay and Scheduled Latency"),
    ),
    title: "Une file à la bibliothèque pendant six secondes",
    setup:
      "Un seul travailleur termine une demande toutes les deux secondes, sans pause. Il commence à t = 0. On compte les arrivées dans [0, 6[ et on observe les fins jusqu’à t = 6 inclus.",
    states: [
      state(
        "Une arrivée chaque seconde",
        lanes(
          "Calendrier ouvert",
          ["Arrivées (s)", "0", "1", "2", "3", "4", "5"],
          ["Débuts du travail", "0", "2", "4"],
          ["Fins observées", "2", "4", "6"],
        ),
        "Six demandes se présentent même si le travailleur est occupé. Trois sont finies à t = 6, les trois autres restent à servir.",
        "Charge offerte 1 demande/s, trois fins en six secondes.",
      ),
      state(
        "Un client attend la fin",
        lanes(
          "Boucle fermée à un client",
          ["Arrivées (s)", "0", "2", "4"],
          ["Débuts du travail", "0", "2", "4"],
          ["Fins observées", "2", "4", "6"],
        ),
        "Chaque fin déclenche le prochain envoi. La nouvelle demande à t = 6 est hors de notre fenêtre d’arrivées. Le client ralentit son propre rythme quand le travailleur ralentit.",
        "Seulement trois demandes offertes, autant de fins que dans la première vue.",
      ),
    ],
    insight:
      "Un même débit de fins peut cacher des files très différentes. Lorsque l’arrivée dépend du serveur, mesurer seulement les réponses terminées sous-représente une attente qu’un public extérieur aurait subie.",
    challenge: ask(
      "Si le travail demande trois secondes, combien d’arrivées dans la même fenêtre à un seul client fermé ?",
      "Deux, à t = 0 et t = 3. Le calendrier ouvert en prévoirait toujours six, indépendamment de la durée du travail.",
    ),
    source: metrics(
      "Dispatch Delay, Request Concurrency et Applicability of Dispatch Delay and Scheduled Latency",
    ),
    code: python(
      "Comparer les demandes offertes et terminées",
      `for arrivees in ([0, 1, 2, 3, 4, 5], [0, 2, 4]):
    libre = 0
    fins = []
    for arrivee in arrivees:
        libre = max(libre, arrivee) + 2
        fins.append(libre)
    print(len(arrivees), sum(t <= 6 for t in fins), fins)`,
      "6 3 [2, 4, 6, 8, 10, 12]\n3 3 [2, 4, 6]",
      "L’horloge du travailleur décide quand commence le service. Le calendrier d’arrivées et le calendrier des fins peuvent diverger.",
    ),
  },
  "file-attente": {
    simple:
      "Attendre avant que le client envoie une demande et attendre après son arrivée dans le moteur sont deux durées différentes. Deux horodatages du moteur permettent de mesurer précisément la seconde.",
    real: real(
      "Les événements QUEUED et SCHEDULED dans vLLM",
      "Le code de statistiques de vLLM v0.33.0 soustrait queued_ts de scheduled_ts pour renseigner queued_time. GuideLLM mesure séparément le décalage entre envoi prévu et réel côté générateur.",
      queue,
    ),
    title: "Quel morceau du délai appartient à l’ordonnanceur ?",
    setup:
      "Trace construite sur une même horloge en ms. La demande était prévue à 0, part du client à 10, entre dans la file moteur à 15. Le travail après première planification et jusqu’au premier jeton reçu prend 20 ms.",
    states: [
      state(
        "Un travail précédent termine à 45",
        time(
          "De l’horaire prévu au premier jeton",
          "ms",
          75,
          ["Client", [0, 10, "retard"]],
          ["Trajet", [10, 15, "5", "muted"]],
          ["File moteur", [15, 45, "30", "amber"]],
          ["Après planification", [45, 65, "20", "green"]],
        ),
        "Le moteur attend 45 − 15 = 30 ms. Le client observe un TTFT de 65 − 10 = 55 ms. Le décalage initial de 10 ms a lieu avant son envoi.",
        "30 ms en file dans le moteur.",
      ),
      state(
        "Le travail précédent termine à 25",
        time(
          "Seul le moment de disponibilité change",
          "ms",
          75,
          ["Client", [0, 10, "retard"]],
          ["Trajet", [10, 15, "5", "muted"]],
          ["File moteur", [15, 25, "10", "amber"]],
          ["Après planification", [25, 45, "20", "green"]],
        ),
        "Le trajet et la durée du travail propre à la requête restent fixes. La première planification avance de 20 ms, tout comme l’arrivée du premier jeton.",
        "10 ms en file. TTFT client = 45 − 10 = 35 ms.",
      ),
    ],
    insight:
      "Sans événement d’entrée en file ni de première planification, le TTFT seul ne suffit pas à isoler la contribution de l’ordonnanceur.",
    challenge: ask(
      "Le générateur retarde seul son horaire prévu de 5 ms, sans changer l’envoi ni les événements moteur. Quelle durée bouge ?",
      "Le retard d’envoi passe de 10 à 5 ms. L’attente moteur et le TTFT restent fondés sur les mêmes paires d’événements.",
    ),
    source: queue,
  },
  "froid-chaud": {
    simple:
      "Un service déjà démarré peut avoir ou non le début d’un document en mémoire. Demander « est-il chaud ? » exige de préciser ce qui a été conservé.",
    real: real(
      "Interroger plusieurs fois le même document avec APC",
      "La documentation vLLM présente les requêtes sur un long document avec plusieurs questions comme un cas de réutilisation de préfixe. Elle précise que l’économie se situe dans le traitement du prompt.",
      apc,
    ),
    title: "Reposer une question sur le même règlement",
    setup:
      "Le moteur est déjà chargé dans les deux vues. Le règlement occupe trois blocs complets A, B, C ; la question occupe un autre bloc Q. Les quatre blocs coûtent chacun 3 ms de préremplissage dans la maquette. La génération prend 8 ms.",
    states: [
      state(
        "Cache du document vide",
        time(
          "Traitement avec quatre blocs à lire",
          "ms",
          20,
          ["Préremplissage", [0, 3, "A"], [3, 6, "B"], [6, 9, "C"], [9, 12, "Q", "amber"]],
          ["Génération", [12, 20, "8 ms", "green"]],
        ),
        "Tous les blocs doivent construire leurs clés et valeurs. La génération ne peut commencer dans ce modèle séquentiel qu’après 12 ms.",
        "12 + 8 = 20 ms.",
      ),
      state(
        "Préfixe exact déjà résident",
        time(
          "Le même moteur retrouve A, B et C",
          "ms",
          20,
          ["Préremplissage", [0, 3, "Q", "amber"]],
          ["Génération", [3, 11, "8 ms", "green"]],
        ),
        "Le moteur retrouve l’état des trois premiers blocs et calcule seulement Q. On néglige ici le temps de recherche. Les jetons à générer exigent toujours leur calcul.",
        "3 + 8 = 11 ms. Les 9 ms évitées viennent des blocs réutilisés.",
      ),
    ],
    insight:
      "Éviction des blocs, modification du début du document ou arrivée sur une autre réplique peuvent changer cette économie. Un redémarrage du service toucherait encore d’autres étapes.",
    challenge: ask(
      "Si le deuxième bloc B change, combien des quatre blocs peut-on reprendre depuis le début ?",
      "Un seul, A. L’historique de C dépend aussi de B. Avec la règle posée, 3 blocs × 3 ms de lecture + 8 ms de génération donnent 17 ms.",
    ),
    source: apc,
  },
  ttft: {
    simple:
      "Le premier paquet reçu peut contenir un en-tête ou un marqueur. Pour mesurer le premier jeton, il faut identifier le premier événement qui porte réellement un jeton selon la définition choisie.",
    real: real(
      "Deux débuts de réponse dans GuideLLM",
      "Le schéma de GuideLLM expose time_to_first_token_ms et time_to_first_output_token_ms. Les calculs partent du même request_start et s’arrêtent sur des événements distincts lorsque le backend distingue raisonnement et contenu.",
      stats("time_to_first_token_ms et time_to_first_output_token_ms"),
    ),
    title: "Quand la première réponse apparaît-elle à l’écran ?",
    setup:
      "Envoi à 10 ms, en-tête sans jeton à 18, premier jeton de raisonnement à 55, premier jeton de contenu affiché à 85. Même trace, seul l’événement final du chronomètre change.",
    states: [
      state(
        "Premier jeton, raisonnement compris",
        time(
          "Chronomètre depuis l’envoi",
          "ms",
          100,
          ["Attente du 1er jeton", [10, 55, "45 ms"]],
          ["Puis jusqu’au contenu", [55, 85, "30 ms", "muted"]],
        ),
        "Le premier événement porteur d’un jeton est à 55. L’en-tête vide à 18 n’arrête pas le chronomètre.",
        "TTFT = 55 − 10 = 45 ms.",
      ),
      state(
        "Premier contenu affiché",
        time("Le lecteur attend le texte de la réponse", "ms", 100, [
          "Attente du contenu",
          [10, 55, "45 ms"],
          [55, 85, "+30 ms", "amber"],
        ]),
        "L’interface n’affiche pas le raisonnement. Pour cet indicateur, le premier événement pertinent se produit à 85.",
        "Temps au premier contenu = 85 − 10 = 75 ms.",
      ),
    ],
    insight:
      "Les 30 ms supplémentaires séparent le premier jeton reçu du premier contenu visible sur cette requête. Dans un flux qui ne distingue pas ces canaux, le second indicateur peut être indisponible.",
    challenge: ask(
      "Si le jeton à 55 ms contient déjà le premier mot affichable, quelles valeurs obtient-on ?",
      "Les deux bornes finales coïncident et les deux durées valent 45 ms. L’en-tête reste sans incidence.",
    ),
    source: stats("time_to_first_token_ms et time_to_first_output_token_ms"),
    code: python(
      "Trouver l’événement qui arrête chaque horloge",
      `envoi = 10
flux = [(18, "en-tête"), (55, "raisonnement"), (85, "contenu")]
premier = next(t for t, type_ in flux if type_ != "en-tête")
visible = next(t for t, type_ in flux if type_ == "contenu")
print(premier - envoi, visible - envoi)`,
      "45 75",
      "Les étiquettes sont explicites dans cette trace. Dans un flux réel il faut connaître la sémantique des événements du backend.",
    ),
  },
  itl: {
    simple:
      "Entre quatre jetons, il n’y a que trois intervalles. Leur moyenne décrit un rythme général. Pour découvrir un silence au milieu de la phrase, il faut aussi regarder chaque intervalle.",
    real: real(
      "La moyenne par requête de GuideLLM",
      "inter_token_latency_ms divise le temps entre premier et dernier jeton par output_tokens − 1. Le code rend une valeur indéterminée pour un seul jeton. Des horodatages de flux plus fins sont nécessaires pour distinguer les pauses.",
      stats("inter_token_latency_ms"),
    ),
    title: "Une phrase régulière et une phrase qui hésite",
    setup:
      "Quatre jetons reçus individuellement et horodatés côté client en millisecondes. Première et dernière arrivées identiques. On déplace uniquement le troisième événement.",
    states: [
      state(
        "Intervalles réguliers",
        time("Après le premier jeton reçu à 20 ms", "ms", 90, [
          "Intervalles",
          [20, 40, "20"],
          [40, 60, "20", "green"],
          [60, 80, "20", "amber"],
        ]),
        "Les événements arrivent à 20, 40, 60 et 80. Chaque différence entre voisins vaut 20.",
        "Moyenne = (80 − 20)/3 = 20 ms. Maximum = 20 ms.",
      ),
      state(
        "Troisième jeton retardé",
        time("Le troisième jeton arrive à 75 ms", "ms", 90, [
          "Intervalles",
          [20, 40, "20"],
          [40, 75, "35", "green"],
          [75, 80, "5", "amber"],
        ]),
        "Les événements arrivent à 20, 40, 75 et 80. La pause de 35 ms est suivie d’un intervalle court de 5 ms.",
        "Toujours 20 ms en moyenne, mais la pause maximale vaut désormais 35 ms.",
      ),
    ],
    insight:
      "Si le transport envoie plusieurs jetons dans un seul paquet, le temps entre paquets ne reconstitue pas le temps de génération de chaque jeton. Le point d’observation compte.",
    challenge: ask(
      "Une règle limite chaque pause à 30 ms. Peut-on la vérifier avec les seuls premier et dernier horodatages ?",
      "Non. Les deux flux ont ces mêmes bornes, alors que le second viole la règle. Il faut conserver les événements intermédiaires.",
    ),
    source: stats("inter_token_latency_ms et output_tokens"),
    code: python(
      "Retrouver la pause la plus longue",
      `from statistics import mean
for arrivees in ([20, 40, 60, 80], [20, 40, 75, 80]):
    ecarts = [b-a for a, b in zip(arrivees, arrivees[1:])]
    print(ecarts, mean(ecarts), max(ecarts))`,
      "[20, 20, 20] 20 20\n[20, 35, 5] 20 35",
      "Différencier les événements adjacents conserve l’information que la moyenne efface.",
    ),
  },
  tpot: {
    simple:
      "Répartir l’attente totale sur tous les jetons ne répond pas à la même question que mesurer les intervalles après le premier. Un rapport et un seuil peuvent utiliser des conventions différentes.",
    real: real(
      "Le champ de rapport et l’objectif de GuideLLM",
      "Dans le code v0.8.1, time_per_output_token_ms inclut l’attente du premier jeton. Le guide des objectifs associe la clé tpot_ms à l’ITL, qui exclut cette attente. Le calcul ci-dessous suit ces deux définitions documentées.",
      slo,
    ),
    title: "Une même réponse franchit-elle un seuil de 30 ms ?",
    setup:
      "Envoi à 0, trois jetons reçus aux instants 90, 110 et 130 ms. Fin de transport à 145 ms. Seule la convention de calcul change.",
    states: [
      state(
        "Rapport, premier jeton inclus",
        lanes(
          "Partager le temps de l’envoi au dernier jeton",
          ["Temps compté", "0 → 90", "90 → 110", "110 → 130"],
          ["Division", "130 ms", "÷ 3 jetons"],
        ),
        "Dans cette trace le dernier jeton a un horodatage. Le champ du rapport utilise 130 − 0 au numérateur et 3 au dénominateur.",
        "43,33 ms par jeton, au-dessus de 30 ms.",
      ),
      state(
        "Objectif tpot_ms",
        lanes(
          "Ne garder que les deux intervalles après le premier",
          ["Temps compté", cell("0 → 90 exclu", "muted"), "90 → 110", "110 → 130"],
          ["Division", "40 ms", "÷ 2 intervalles"],
        ),
        "L’objectif de ce logiciel utilise la moyenne inter-jetons. Commencer à 90 et compter deux intervalles donne une autre durée.",
        "20 ms par intervalle, conforme au seuil de 30 ms.",
      ),
    ],
    insight:
      "La fin de transport à 145 ms est utile pour la latence globale. Ici, les horodatages de jetons étant disponibles, aucune de ces deux formules ne s’y arrête.",
    challenge: ask(
      "Avec un seul jeton à 90 ms, que devient cette comparaison ?",
      "Le rapport donne 90/1 = 90 ms par jeton. L’objectif tpot_ms est indéterminé, car il n’existe aucun intervalle entre jetons.",
    ),
    source: stats("time_per_output_token_ms et inter_token_latency_ms"),
    code: python(
      "Calculer les deux définitions",
      `arrivees = [90, 110, 130]
rapport = (arrivees[-1] - 0) / len(arrivees)
itl = (arrivees[-1] - arrivees[0]) / (len(arrivees) - 1)
print(round(rapport, 2), itl)`,
      "43.33 20.0",
      "Les deux dénominateurs décrivent des objets différents. Le code suppose au moins deux jetons.",
    ),
  },
  e2el: {
    simple:
      "Voir le dernier mot et savoir que la réponse est terminée sont deux événements. Une application qui doit recevoir la confirmation de fin peut encore attendre, même si tout le texte est affiché.",
    real: real(
      "request_latency dans GuideLLM",
      "Le schéma de GuideLLM mesure la latence de la requête entre son départ et sa fin. request_scheduled_latency utilise un départ prévu lorsque le profil définit un calendrier. Il faut nommer ces bornes pour comparer deux chiffres.",
      stats("request_latency et request_scheduled_latency"),
    ),
    title: "Pourquoi la réponse semble-t-elle terminée avant le chronomètre ?",
    setup:
      "Trace construite d’un client en streaming. Envoi à 0, premier jeton reçu à 50 ms, dernier à 110. Le client clôt la requête à la réception de l’événement final.",
    states: [
      state(
        "Clôture quasi immédiate",
        time(
          "De l’envoi à la fin confirmée",
          "ms",
          160,
          ["Avant le texte", [0, 50, "50"]],
          ["Texte en cours", [50, 110, "60", "green"]],
          ["Après le texte", [110, 115, "5", "amber"]],
        ),
        "L’événement final suit le dernier jeton de 5 ms. Sur une même horloge côté client on peut additionner ces segments consécutifs.",
        "E2EL = 50 + 60 + 5 = 115 ms.",
      ),
      state(
        "Clôture retardée",
        time(
          "Même flux de texte, autre délai de fin",
          "ms",
          160,
          ["Avant le texte", [0, 50, "50"]],
          ["Texte en cours", [50, 110, "60", "green"]],
          ["Après le texte", [110, 150, "40", "amber"]],
        ),
        "L’événement final arrive maintenant à 150 ms. Les contenus visibles et leurs instants d’arrivée sont identiques.",
        "E2EL = 150 ms, soit 35 ms de plus. Le TTFT reste de 50 ms.",
      ),
    ],
    insight:
      "Une longue période entre le dernier jeton et la fin localise l’attente dans cette partie de la trace. Pour en identifier la cause précise, il faut instrumenter la finalisation et le trajet de retour.",
    challenge: ask(
      "Si l’envoi était prévu 20 ms avant t = 0, quel délai depuis l’heure prévue donnerait le second état ?",
      "150 − (−20) = 170 ms. Le retard d’envoi s’ajoute à la latence de bout en bout mesurée depuis l’envoi réel.",
    ),
    source: stats("request_latency, request_scheduled_latency"),
  },
  debit: {
    simple:
      "Quand deux réponses arrivent en même temps, un service peut livrer plus de jetons par seconde sans que chaque lecteur voie ses mots défiler plus vite. Le chronomètre commun ne tourne qu’une fois.",
    real: real(
      "Le débit de sortie dans GuideLLM",
      "La documentation distingue requêtes/s, jetons de sortie/s et jetons d’entrée plus sortie/s. Le débit de sortie agrège les jetons sur toutes les demandes de la fenêtre d’observation.",
      metrics("Output Tokens Per Second, Total Tokens Per Second et Measurement Window"),
    ),
    title: "Deux lecteurs voient chacun vingt jetons en deux secondes",
    setup:
      "Deux réponses identiques de 20 jetons. Chaque flux dure deux secondes à compter de son départ, sans interruption. La fenêtre va du premier départ à la dernière fin. Les durées parallèles supposées sont illustratives.",
    states: [
      state(
        "Les deux flux se suivent",
        time(
          "Fenêtre totale de 4 s",
          "s",
          4,
          ["Lecteur A", [0, 2, "20 jetons"]],
          ["Lecteur B", [2, 4, "20 jetons", "green"]],
        ),
        "Le service émet 40 jetons en quatre secondes. Chaque lecteur reçoit 20 jetons sur ses deux secondes.",
        "Débit agrégé 40/4 = 10 jetons/s.",
      ),
      state(
        "Les deux flux se chevauchent",
        time(
          "Fenêtre totale de 2 s sur le même axe",
          "s",
          4,
          ["Lecteur A", [0, 2, "20 jetons"]],
          ["Lecteur B", [0, 2, "20 jetons", "green"]],
        ),
        "Les mêmes 40 jetons sont livrés en deux secondes d’horloge. Additionner les durées des requêtes compterait deux fois le temps simultané.",
        "Débit agrégé 40/2 = 20 jetons/s. Débit de chaque lecteur = 10 jetons/s.",
      ),
    ],
    insight:
      "Cette hypothèse de recouvrement ne promet aucun gain de parallélisme sur un matériel particulier. Une comparaison demande le même périmètre de temps et le nombre de GPU effectivement alloués.",
    challenge: ask(
      "Si on maintient une fenêtre fixe de 4 s, dont les 2 dernières sont inactives, quel débit décrit le second scénario ?",
      "40/4 = 10 jetons/s sur la fenêtre entière. Le débit actif de 20 jetons/s décrit un autre intervalle.",
    ),
    source: metrics("Output Tokens Per Second et Measurement Window and Warmup/Cooldown"),
    code: python(
      "Compter une fenêtre commune",
      `for flux in ([(0, 2, 20), (2, 4, 20)], [(0, 2, 20), (0, 2, 20)]):
    duree = max(b for a, b, n in flux) - min(a for a, b, n in flux)
    print(sum(n for a, b, n in flux) / duree)`,
      "10.0\n20.0",
      "Le dénominateur est l’intervalle mural contenant les deux flux.",
    ),
  },
  slo: {
    simple:
      "Pour qu’un lecteur soit satisfait de deux délais à la fois, il faut que sa propre réponse réussisse les deux tests. Deux pourcentages calculés séparément ne disent pas si les mêmes requêtes ont franchi les deux seuils.",
    real: real(
      "Les objectifs conjoints de GuideLLM",
      "GuideLLM classe une demande comme conforme si elle satisfait tous les seuils déclarés. Le guide indique aussi comment il traite les erreurs, les annulations de fin de campagne et les métriques impossibles à déterminer.",
      slo,
    ),
    title: "Qui reçoit à la fois un bon début et un flux régulier ?",
    setup:
      "Les paires (TTFT, ITL) en ms sont A (80, 20), B (90, 45), C (120, 25) et D (95, 28). Chaque réponse compte au moins deux jetons. Seuils pédagogiques inclusifs, TTFT ≤ 100 ms et ITL moyenne ≤ 30 ms. Le filtre sur le premier délai reste actif quand on ajoute le second.",
    states: [
      state(
        "Tester le premier jeton",
        drawing(
          "slo-ttft",
          "Quelles requêtes sont sous 100 ms de TTFT ?",
          "A (80, 20), B (90, 45), C (120, 25), D (95, 28), coordonnées en ms. La bande de TTFT inférieur ou égal à 100 contient A, B et D.",
        ),
        "A, B et D passent le premier critère. C a une cadence acceptable mais démarre trop tard.",
        "3 demandes sur 4, soit 75 % pour le seul TTFT.",
      ),
      state(
        "Exiger aussi la cadence",
        drawing(
          "slo-conjoint",
          "Le second seuil réduit la zone admissible",
          "Dans le plan TTFT et ITL, le rectangle TTFT ≤ 100 et ITL ≤ 30 ne contient plus que A et D.",
        ),
        "L’ajout du filtre de cadence retire B. C reste exclue malgré son respect du second critère. Les seuls identifiants communs sont A et D.",
        "2/4 = 50 % de conformité conjointe. Chacun des objectifs pris séparément est atteint par 3/4.",
      ),
    ],
    insight:
      "Ni le minimum de deux pourcentages ni leur produit ne retrouve généralement leur intersection. Les deux valeurs doivent être liées à la même requête.",
    challenge: ask(
      "Si B descend exactement à 30 ms d’ITL, que devient le résultat conjoint ?",
      "A, B et D passent, soit 75 %. L’égalité respecte ici le seuil inclusif.",
    ),
    source: slo,
    code: python(
      "Joindre les critères avant de compter",
      `mesures = {"A": (80, 20), "B": (90, 45),
           "C": (120, 25), "D": (95, 28)}
print([nom for nom, (ttft, itl) in mesures.items()
       if ttft <= 100 and itl <= 30])`,
      "['A', 'D']",
      "La paire de délais est conservée pour chaque réponse jusqu’à l’application des deux seuils.",
    ),
  },
  goodput: {
    simple:
      "Une réponse achevée trop tard compte dans le travail effectué, mais pas dans le service rendu à temps. Le goodput compte les réponses conformes puis les divise par une durée.",
    real: real(
      "Le serveur simulé fourni avec GuideLLM",
      "Le guide publie pour son serveur simulé à 16 places, sous un objectif de 1 500 ms, 24,6 réponses conformes/s à concurrence 16 et 19,3 à concurrence 32. Le débit brut y varie peu. Notre petit calcul garde ses propres unités et sa propre fenêtre.",
      slo,
    ),
    title: "Conserver le débit brut tout en manquant davantage de délais",
    setup:
      "Cinq réponses terminent dans une fenêtre fixe de 2 s. Chacune a une durée connue. L’unique objectif est une durée ≤ 600 ms. Aucun échec, aucune réponse annulée.",
    states: [
      state(
        "Quatre réponses conformes",
        lanes(
          "Durées individuelles · seuil 600 ms",
          ["Demandes", "A · 300", "B · 450", "C · 550", "D · 600", cell("E · 800", "amber")],
          ["À temps", "A", "B", "C", "D"],
        ),
        "La réponse D tombe exactement sur le seuil. On compte quatre identifiants conformes sur cinq résultats, puis on divise par deux secondes.",
        "Débit brut 2,5 réponses/s. Goodput = 4/2 = 2 réponses/s.",
      ),
      state(
        "Une réponse passe de 550 à 650 ms",
        lanes(
          "Même cohorte et même durée observée",
          [
            "Demandes",
            "A · 300",
            "B · 450",
            cell("C · 650", "amber"),
            "D · 600",
            cell("E · 800", "amber"),
          ],
          ["À temps", "A", "B", "D"],
        ),
        "C termine toujours dans la fenêtre mais échoue au critère individuel. Elle reste au numérateur du débit brut.",
        "Débit brut toujours 2,5 réponses/s. Goodput = 3/2 = 1,5 réponse/s.",
      ),
    ],
    insight:
      "La fraction conforme vaut maintenant 3/5 = 60 %. Elle est sans unité. Le goodput est un débit, exprimé ici en réponses conformes par seconde.",
    challenge: ask(
      "Avec un objectif de 700 ms dans le second état, combien de réponses conformes par seconde ?",
      "A à D satisfont le nouveau seuil, E vaut 800 ms. Le goodput devient 4/2 = 2 réponses/s.",
    ),
    source: slo,
    code: python(
      "Séparer conformité et débit",
      `for durees in ([300, 450, 550, 600, 800], [300, 450, 650, 600, 800]):
    conformes = sum(d <= 600 for d in durees)
    print(conformes / len(durees), conformes / 2)`,
      "0.8 2.0\n0.6 1.5",
      "Chaque durée de requête est comparée au seuil avant la division par la fenêtre commune.",
    ),
  },
  percentiles: {
    simple:
      "Classer les durées de la plus courte à la plus longue permet de demander ce qu’a subi le lecteur à un rang donné. Une pause exceptionnelle compte dès qu’elle atteint ce rang.",
    real: real(
      "Les rangs empiriques dans GuideLLM",
      "La documentation des intervalles de confiance donne le rang plafond de q × n pour les percentiles observés de mesures par requête. Elle distingue le percentile d’échantillon de l’incertitude sur le percentile d’une population.",
      metrics("Confidence Intervals · Why a percentile interval can be absent"),
    ),
    title: "Le deuxième lecteur lent déplace le p95",
    setup:
      "Vingt réponses. On utilise le rang supérieur pour la latence par requête, donc le 19e rang pour p95. Les seules durées possibles dans cette expérience sont 40 et 400 ms.",
    states: [
      state(
        "Une seule longue attente",
        drawing(
          "p95-un",
          "Le rang 19 se trouve parmi les temps courts",
          "Dix-neuf points à 40 ms et un à 400 ms. Le point du dix-neuvième rang vaut 40 ms.",
        ),
        "Au rang 19 il reste une réponse à 40 ms. La longue attente occupe uniquement la dernière place.",
        "p95 = 40 ms, maximum = 400 ms.",
      ),
      state(
        "Une seconde longue attente",
        drawing(
          "p95-deux",
          "La seconde attente longue occupe le rang 19",
          "Les deux derniers points sont à 400 ms. Le dix-neuvième rang est désormais le premier point à 400 ms.",
        ),
        "Les deux longues attentes occupent les rangs 19 et 20. Le maximum et la majorité des réponses gardent la même durée.",
        "p95 = 400 ms. La médiane demeure à 40 ms.",
      ),
    ],
    insight:
      "Vingt observations donnent peu de résolution dans la queue de distribution. Le choix des observations importe aussi. Une réponse dont les quatre intervalles valent 1, 1, 1 et 97 ms a une ITL moyenne de 25 ms. Au rang supérieur, le p95 de ses quatre pauses vaut pourtant 97 ms.",
    challenge: ask(
      "Avec 100 observations dont 95 à 40 ms et cinq à 400 ms, où tombe p95 selon cette règle ?",
      "Au rang 95, dernière observation à 40 ms. Une sixième longue attente ferait passer ce rang à 400 ms.",
    ),
    source: metrics("Confidence Intervals, rang ceil(qn)"),
    code: python(
      "Reprendre le 19e rang",
      `from math import ceil
for lents in (1, 2):
    mesures = sorted([40] * (20-lents) + [400] * lents)
    print(mesures[ceil(0.95 * len(mesures))-1])`,
      "40\n400",
      "Soustraire un convertit le rang humain commençant à 1 en indice Python commençant à 0.",
    ),
  },
  qualite: {
    simple:
      "Deux versions peuvent donner autant de bonnes réponses tout en se trompant sur des questions différentes. Relire les mêmes questions par paire révèle ce que le score total masque.",
    real: real(
      "La cible de qualité dans MLPerf Inference",
      "MLCommons associe à chaque épreuve un jeu de données et une cible de qualité. Sa division Closed demande le même modèle de référence pour comparer des plateformes et implémentations. On illustre le besoin d’un jeu et d’une règle fixes avec quatre tâches arithmétiques.",
      quality,
    ),
    title: "Deux scores de 75 % recouvrent-ils les mêmes réussites ?",
    setup:
      "Jeu de contrôle illustratif, correction exacte des nombres. Les cibles sont respectivement 3, 5, 8 et 13. Les requêtes, les cibles et le correcteur sont identiques pour les deux versions.",
    states: [
      state(
        "Version A",
        matrix(
          "Prédictions de A sur le jeu apparié",
          ["Cible", "Réponse", "Exacte"],
          ["1", "3", "3", "oui"],
          ["2", "5", "5", "oui"],
          ["3", "8", "8", "oui"],
          ["4", "13", "12", cell("non", "amber")],
        ),
        "Le correcteur compte trois réponses exactes. La seule erreur se situe sur la question 4.",
        "3/4 = 75 %.",
      ),
      state(
        "Version B",
        matrix(
          "Les mêmes questions dans le même ordre",
          ["Cible", "Réponse B", "Évolution"],
          ["1", "3", "3", "stable"],
          ["2", "5", "4", cell("régression", "amber")],
          ["3", "8", "8", "stable"],
          ["4", "13", "13", cell("correction", "green")],
        ),
        "B corrige la quatrième question mais perd la deuxième. Les deux changements se compensent dans le total.",
        "Toujours 3/4. Une régression et une correction deviennent visibles dans la comparaison appariée.",
      ),
    ],
    insight:
      "Pour une optimisation, conserver le score et les identifiants des cas aide à examiner les régressions par type de tâche. Quatre exemples ne permettent pas d’estimer une qualité générale.",
    challenge: ask(
      "Si la question 2 pèse deux fois plus que chacune des autres, les scores restent-ils égaux ?",
      "Non. Le total des poids vaut 5. A obtient (1+2+1)/5 = 80 %. B obtient (1+1+1)/5 = 60 %. Ce changement doit être annoncé comme une autre métrique.",
    ),
    source: quality,
  },
  provenance: {
    simple:
      "Un nombre doit voyager avec sa recette de calcul. Garder les quantités d’origine permet de découvrir que deux tableaux portant l’étiquette « jetons/s » comptaient des choses différentes.",
    real: real(
      "Les résultats enregistrés par GuideLLM",
      "La documentation des sorties distingue le CSV de synthèse du JSON qui peut conserver configuration, métadonnées et données par requête. Les options de réduction du rapport conditionnent le détail qui reste disponible pour un recalcul.",
      outputs,
    ),
    title: "Reconstituer deux débits à partir de la même fenêtre",
    setup:
      "Une fiche construite porte « 500 jetons/s ». On doit savoir si ce chiffre peut servir de débit de sortie. Une fenêtre de 4 s est déclarée, sans indication initiale sur le type de jetons.",
    states: [
      state(
        "Seulement le chiffre final",
        lanes(
          "La fiche perd le sens du numérateur",
          ["Libellé", "500 jetons/s"],
          ["Fenêtre", "4 s"],
          ["Total implicite", "2 000 jetons", "entrée ? sortie ?"],
        ),
        "On retrouve 500 × 4 = 2 000 jetons comptés, mais rien n’indique leur catégorie. De nombreuses répartitions donnent le même chiffre.",
        "Le débit de sortie reste indéterminé.",
      ),
      state(
        "Ajouter les compteurs d’origine",
        matrix(
          "Mêmes 4 s, calculs reproductibles",
          ["Jetons comptés", "Division", "Débit"],
          ["Entrée", "1 600", "1 600 / 4", "400/s"],
          ["Sortie", cell("400", "green"), "400 / 4", cell("100/s", "green")],
          ["Total", "2 000", "2 000 / 4", "500/s"],
        ),
        "Les compteurs montrent que le chiffre initial additionnait entrées et sorties. Le rythme de livraison des jetons générés se recalcule sans changer la fenêtre.",
        "Débit de sortie = 100 jetons/s. Les 500 jetons/s décrivent le trafic total.",
      ),
    ],
    insight:
      "Pour attribuer un résultat de service, il faut encore rattacher ces compteurs à la charge, à la révision du modèle, à l’image moteur, aux GPU réellement alloués et à la route KServe mesurée.",
    challenge: ask(
      "Si l’on sait aussi que le service pouvait utiliser jusqu’à huit GPU, peut-on publier 100/8 jetons de sortie/s/GPU ?",
      "Le plafond possible ne donne pas l’allocation effective pendant ces quatre secondes. Une normalisation par GPU exige cette information et sa convention de comptage.",
    ),
    source: outputs,
  },
}
