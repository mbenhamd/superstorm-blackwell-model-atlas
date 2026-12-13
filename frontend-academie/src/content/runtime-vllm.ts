import type { Citation, Lesson } from "../types"
import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"

const engine = "vllm-engine-core"
const budget = "vllm-budget-iteration"
const blocks = "vllm-blocs-kv"

const asyncLlm: Citation = { id: "ACA-EXEC-VLLM-035-ASYNC", at: "vLLM v0.35.0 · AsyncLLM._add_request, generate et _run_output_handler, enregistrement et lecture asynchrone." }
const core: Citation = { id: "ACA-EXEC-VLLM-035-CORE", at: "vLLM v0.35.0 · EngineCore.step et step_with_batch_queue, du plan d’exécution au retour de l’ordonnanceur." }
const mp: Citation = { id: "ACA-EXEC-VLLM-035-MP", at: "MultiprocExecutor.execute_model et collective_rpc, distribution du travail et rang de retour." }
const worker: Citation = { id: "ACA-EXEC-VLLM-035-WORKER", at: "vLLM v0.35.0 · Worker.execute_model et sample_tokens, appels au programme d’exécution du modèle." }
const output: Citation = { id: "ACA-EXEC-VLLM-035-OUTPUT", at: "RequestOutputCollector, RequestState.make_request_output et OutputProcessor.process_outputs, lecture par requête." }
const sched: Citation = { id: "ACA-EXEC-VLLM-035-SCHED", at: "vLLM v0.35.0 · Scheduler.schedule, progression des tokens, files RUNNING et WAITING, budgets et allocation du cache." }
const limits: Citation = { id: "ACA-EXEC-VLLM-035-LIMITS", at: "vLLM v0.35.0 · SchedulerConfig, budgets configurés, limite par itération, admission et contrôles de verify_max_model_len." }
const cliHelp: Citation = { id: "ACA-EXEC-VLLM-035-CLIHELP", at: "Aide de la sous-commande serve, sélection d’un groupe au moyen de --help=<ConfigGroup>." }
const cliFlags: Citation = { id: "ACA-EXEC-VLLM-035-ARGS", at: "EngineArgs.add_cli_args, groupe SchedulerConfig et enregistrement des quatre options --max-num-…." }
const manager: Citation = { id: "ACA-EXEC-VLLM-035-KVM", at: "vLLM v0.35.0 · KVCacheManager.get_computed_blocks, allocate_slots et get_block_ids, réutilisation et table par requête." }
const pool: Citation = { id: "ACA-EXEC-VLLM-035-POOL", at: "BlockPool.touch, free_blocks, get_new_blocks et _maybe_evict_cached_block, des références à l’éviction." }
const prefix: Citation = { id: "ACA-EXEC-VLLM-035-APC", at: "Section sur les empreintes des blocs, empreinte du parent, tokens du bloc et identités supplémentaires." }

export const lessons: Lesson[] = [
  {
    id: engine, chapter: "plateforme", title: "vLLM · du serveur API au cœur du moteur",
    question: "Deux clients partagent un passage sur GPU. Comment chacun récupère-t-il sa propre réponse ?",
    definition: "Dans vLLM V1 v0.35.0, AsyncLLM maintient la conversation entre le serveur API et EngineCore, le processus qui fait progresser les requêtes. Le serveur peut attendre la prochaine sortie d’une requête pendant que le moteur en exécute plusieurs dans le même lot.",
    steps: [
      { label: "Associer une requête à son lecteur", detail: "Le serveur prépare les tokens d’entrée. Pour une génération simple, AsyncLLM enregistre la requête et son collecteur de sortie, puis l’envoie au cœur. Cet ordre permet d’aiguiller une réponse même si le moteur renvoie très vite un résultat." },
      { label: "Former le lot d’un tour", detail: "L’ordonnanceur décide combien de positions de chaque séquence sont prêtes à calculer. EngineCore transmet ce plan à l’exécuteur. Sur le chemin multiprocessus, celui-ci distribue le travail aux processus chargés des GPU. Chaque travailleur appelle le programme qui exécute sa partie du modèle.", lesson: budget },
      { label: "Réconcilier plan et résultat", detail: "Sur le chemin EngineCore.step de v0.35.0, le cœur attend le résultat de l’exécuteur. Si l’exécution retourne None, il demande séparément l’échantillonnage des tokens. Avec une file de lots, step_with_batch_queue peut différer cet échantillonnage jusqu’à ce que les résultats nécessaires soient disponibles. L’ordonnanceur rattache ensuite les résultats aux requêtes du plan et actualise leur état." },
      { label: "Rendre les sorties", detail: "Du côté serveur, une tâche asynchrone reçoit les sorties du cœur. OutputProcessor retrouve l’état par identifiant, détokenise les sorties texte et alimente chaque collecteur. Le générateur du client lit ce collecteur jusqu’au signal de fin." },
    ],
    example: "Dans le premier lot de l’atelier, le modèle lit quatre tokens de la requête A et deux de B. Il produit un premier identifiant de sortie pour chacune. B se termine au deuxième tour, A au troisième. Un seul plan par tour suffit pour servir ces deux rythmes.",
    caveat: "Le chemin illustré utilise du texte, une seule complétion par requête et un modèle autorégressif sans brouillon. Une file de lots peut recouvrir des étapes. KServe assure le déploiement du service dans l’infrastructure visée. La ressource, la version et l’intégration installées restent à identifier.",
    aliases: ["AsyncLLM", "EngineCore", "MultiprocExecutor", "OutputProcessor", "worker vLLM"], related: ["vllm", budget, "decode", "kserve"],
    sources: [asyncLlm, core, mp, worker, output],
  },
  {
    id: budget, chapter: "plateforme", title: "vLLM · le budget d’une itération",
    question: "Pourquoi six positions restent-elles inutilisées alors qu’un prompt attend ?",
    definition: "Une itération est une décision de lot suivie de son exécution. Le budget de tokens compte les positions pouvant être traitées pendant ce tour. Le budget de séquences limite le nombre de requêtes qui peuvent y participer. Une requête en préremplissage peut consommer plusieurs positions en occupant une seule place.",
    steps: [
      { label: "Distinguer tokens et séquences", detail: "max_num_batched_tokens borne la capacité du lot en tokens. max_num_scheduled_tokens limite le nombre de positions que l’ordonnanceur peut y placer. Le moteur réserve de la place pour max_num_seqs séquences. Un plafond inférieur, max_num_active_seqs, peut restreindre le nombre de requêtes admises simultanément." },
      { label: "Servir les requêtes en cours", detail: "Dans vLLM v0.35.0, l’ordonnanceur fait avancer le nombre de positions calculées de chaque requête vers sa cible. Il parcourt d’abord les requêtes RUNNING. Pour un décodage ordinaire, chacune des deux séquences de l’exemple a un token précédent à traiter pour en produire un nouveau. Une requête RUNNING peut aussi être en plein préremplissage.", lesson: "decode" },
      { label: "Entamer ou reprendre le prompt", detail: "Une requête en attente doit obtenir une place et des blocs de cache. Si le préremplissage par morceaux est activé, elle peut traiter seulement les tokens qui tiennent dans le tour. Le nombre de positions déjà calculées et le cache KV lui permettent de reprendre au tour suivant.", lesson: "prefill-par-morceaux" },
      { label: "Identifier le plafond atteint", detail: "Inspecter ensemble les positions attribuées, le nombre de requêtes actives, les places disponibles et les blocs KV libres. Un grand budget de tokens n’ouvre aucune place de séquence supplémentaire. Une nouvelle place ne fournit aucun bloc si le cache est saturé.", lesson: blocks },
    ],
    example: "Deux séquences en décodage consomment deux positions. Avec huit tokens par tour et trois places, un nouveau prompt de onze tokens en traite six, puis cinq. Avec deux places, le nouveau prompt attend tant que les deux décodages restent actifs, même si six positions du tour restent libres.",
    caveat: "Ces petits nombres isolent l’arithmétique du scheduler v0.35.0. Le modèle autorise le contexte total, le cache suffit et les seuils de découpage ou de cadence n’interviennent pas. La configuration vérifie max_num_batched_tokens ≥ max_num_seqs. Sans découpage du prompt, elle peut aussi refuser un max_model_len supérieur à ce budget. Les contraintes de modèle, d’encodeur, de cache et de spéculation peuvent encore réduire le lot.",
    aliases: ["max_num_batched_tokens", "max_num_seqs", "max_num_active_seqs", "max_num_scheduled_tokens", "chunked prefill vLLM"], related: ["vllm", engine, "ordonnancement-continu", "prefill-par-morceaux", blocks],
    sources: [sched, limits, cliHelp, cliFlags],
  },
  {
    id: blocks, chapter: "plateforme", title: "vLLM · blocs KV, partage et éviction",
    question: "Comment deux séquences peuvent-elles lire le même bloc physique sans écrire dans la même fin de page ?",
    definition: "Pour une attention complète, une table associe le numéro logique d’un bloc dans la séquence à la page physique qui contient ses clés et valeurs (KV). Le cache automatique de préfixes, ou APC, peut faire pointer deux tables sur les mêmes blocs complets déjà calculés. Les blocs de suffixe restent distincts lorsque les tokens divergent.",
    steps: [
      { label: "Traduire la position", detail: "Pour des blocs de quatre positions et des indices commençant à zéro, la position 6 se trouve au bloc logique 1, décalage 2. Si la seconde entrée de la table vaut P2, le lecteur consulte l’emplacement 2 de P2. Le bloc logique précédent peut se trouver à une toute autre adresse.", lesson: "cache-pagine" },
      { label: "Reconnaître le même calcul", detail: "vLLM combine l’empreinte du bloc parent et les identifiants de tokens du bloc courant. Des identités supplémentaires, comme un adaptateur ou une donnée multimodale, peuvent entrer dans la clé. Un bloc identique après deux débuts différents ne constitue donc pas le même préfixe calculé.", lesson: "cache-prefixe" },
      { label: "Compter les références", detail: "Quand la requête B retrouve les deux premiers blocs complets de A, le moteur augmente leurs compteurs. Une page partagée compte une fois dans l’allocation physique. Les places inutilisées au bout des pages de suffixe restent réservées à ces pages. C’est la fragmentation interne." },
      { label: "Distinguer libération et éviction", detail: "La fin de A retire une référence. Tant que B lit une page partagée, celle-ci reste occupée. À zéro référence, une page complète indexée peut encore servir une requête ultérieure. Si le gestionnaire reprend cette page libre pour un autre contenu, il retire son ancienne entrée de l’index." },
    ],
    example: "A contient dix tokens et B onze, dont les huit premiers sont communs. Avec quatre positions par bloc, leurs tables occupent six entrées logiques. Deux blocs complets partagés ramènent le nombre de blocs physiques de six à quatre. Les deux pages finales laissent toujours deux places vides chez A et une chez B.",
    caveat: "L’exercice suppose un groupe de cache à attention complète, un seul moteur, des pages de quatre pour le calcul et aucun connecteur externe. Une taille de page acceptée dépend du moteur et du noyau. Les groupes hybrides, la rétention clairsemée et les fenêtres glissantes ont leurs propres règles. Pour une génération ordinaire, même un prompt entièrement connu doit fournir les logits du dernier token. L’alignement des blocs peut alors imposer de recalculer un bloc entier.",
    aliases: ["BlockPool", "KVCacheManager", "APC vLLM", "références d’un bloc", "fragmentation interne"], related: ["vllm", "cache-pagine", "cache-prefixe", "cache-kv", budget],
    sources: [manager, pool, prefix],
  },
]

const plan: Visual = {
  kind: "matrix", title: "Positions d’entrée traitées par le modèle",
  columns: ["Tour 1", "Tour 2", "Tour 3"],
  rows: [
    { label: "A", cells: ["4 · prompt", "1 · token 17", "1 · token 24"] },
    { label: "B", cells: ["2 · prompt", "1 · token 31", "Terminée"] },
    { label: "Entrées du lot", cells: ["6 positions", "2 positions", "1 position"] },
  ],
}

function deliveries(finalOnly: boolean): Visual {
  return {
    kind: "matrix", title: finalOnly ? "Sorties visibles en mode FINAL_ONLY" : "Sorties visibles en mode DELTA",
    columns: ["Après le tour 1", "Après le tour 2", "Après le tour 3"],
    rows: [
      { label: "Lecteur A", cells: finalOnly ? ["En attente", "En attente", "17, 24, 9 · fin"] : ["17", "24", "9 · fin"] },
      { label: "Lecteur B", cells: finalOnly ? ["En attente", "31, 5 · fin", "Terminée"] : ["31", "5 · fin", "Terminée"] },
    ],
  }
}

function firstBudget(tokens: number, sequences: number): Visual {
  const grant = sequences > 2 ? Math.min(11, tokens - 2) : 0
  return {
    kind: "bars", title: `Premier tour · ${tokens} positions, ${sequences} places`, unit: "positions", max: 13,
    bars: [
      { label: "Décodage D1", value: 1 }, { label: "Décodage D2", value: 1 },
      { label: "Prompt P", value: grant, tone: "green" }, { label: "Budget inutilisé", value: tokens - 2 - grant, tone: "amber" },
    ],
  }
}

function pageTables(shared: boolean): Visual {
  return {
    kind: "matrix", title: shared ? "Deux tables lisent P5 et P2" : "Chaque table occupe ses propres pages",
    columns: ["Bloc 0 · positions 0–3", "Bloc 1 · positions 4–7", "Bloc 2 · positions 8–11"],
    rows: [
      { label: "Table de A · 10 tokens", cells: ["P5", "P2", "P8 · 2/4"] },
      { label: "Table de B · 11 tokens", cells: shared ? ["P5", "P2", "P9 · 3/4"] : ["P7", "P4", "P9 · 3/4"] },
    ],
  }
}

export const cases: Record<string, CaseStudy> = {
  [engine]: {
    title: "Suivre deux réponses dans trois lots successifs",
    simple: "La requête A attend trois tokens de sortie et B en attend deux. On conserve les mêmes lots et les mêmes tokens générés, puis on change ce que chaque lecteur reçoit à la fin de chaque tour.",
    real: { title: "Quel composant décide de publier ?", detail: "Dans v0.35.0, RequestState.make_request_output vérifie le mode de sortie et la fin de la requête. Le générateur AsyncLLM.generate lit le collecteur individuel associé à la requête.", source: output },
    setup: "Chronologie construite. Un seul cœur, texte seul, une complétion par requête, six positions de prompt au premier tour. Les numéros 17, 24, 9, 31 et 5 sont des identifiants de tokens fictifs. L’intervalle de diffusion vaut un et le lecteur consomme chaque sortie dès sa publication.",
    states: [
      { label: "Recevoir les incréments", visual: deliveries(false), operation: "En mode DELTA, le lecteur reçoit les identifiants ajoutés depuis sa dernière lecture. Le premier tour fournit un premier token à chacun. Au deuxième, B reçoit son dernier token et son indication de fin.", result: "A lit trois sorties et B deux. Les identifiants de B ne figurent jamais dans la suite reconstruite de A." },
      { label: "Recevoir la réponse complète", visual: deliveries(true), operation: "En mode FINAL_ONLY, le traitement de sortie conserve l’historique individuel et attend la fin de chaque génération pour publier. Le cœur continue d’exécuter les mêmes trois tours de l’exercice.", result: "B reçoit [31, 5] au tour 2, puis A reçoit [17, 24, 9] au tour 3. Cinq tokens ont été générés dans les deux cas, avec deux publications ici." },
    ],
    insight: "Pour attribuer un délai, distinguer la mise en file, le calcul du lot et la remise au lecteur. Une trace du cœur peut montrer des tokens déjà produits pendant qu’un lecteur en mode final attend encore.",
    challenge: { question: "Peut-on déduire le nombre de tours du nombre de messages reçus par le client HTTP ?", answer: "Non. Un collecteur DELTA peut regrouper des incréments si son lecteur prend du retard. L’intervalle de diffusion et la couche HTTP changent aussi le découpage visible. Pour compter les tours, il faut une observation au niveau du moteur." },
    source: core,
    code: { title: "Répartir des sorties simulées par identifiant", language: "Python 3", snippet: [
      "tours = [[('A', 17), ('B', 31)], [('A', 24), ('B', 5)], [('A', 9)]]",
      "limites = {'A': 3, 'B': 2}", "for mode in ('DELTA', 'FINAL_ONLY'):",
      "    historique = {nom: [] for nom in limites}", "    for tour, lot in enumerate(tours, 1):",
      "        for nom, token in lot:", "            suite = historique[nom]", "            suite.append(token)",
      "            if mode == 'DELTA' or len(suite) == limites[nom]:",
      "                print(mode, tour, nom, [token] if mode == 'DELTA' else suite)",
    ].join("\n"), expected: "DELTA 1 A [17]\nDELTA 1 B [31]\nDELTA 2 A [24]\nDELTA 2 B [5]\nDELTA 3 A [9]\nFINAL_ONLY 2 B [31, 5]\nFINAL_ONLY 3 A [17, 24, 9]",
    why: "Cette simulation sur processeur fixe l’ordre interne de chaque lot pour pouvoir relire sa trace. Elle illustre la règle de publication en supposant une lecture immédiate." },
  },
  [budget]: {
    title: "Admettre onze tokens de prompt à côté de deux décodages",
    simple: "Il reste à traiter le prompt P et deux clients attendent leur prochain token. On modifie un seul plafond à la fois pour découvrir ce qui empêche P de finir dès le premier tour.",
    real: { title: "Où les plafonds interviennent", detail: "Dans Scheduler.schedule, chaque attribution consomme un budget. Avant d’admettre une requête en attente, l’ordonnanceur vérifie aussi le nombre de requêtes en cours. Les contrôles de configuration relient certaines limites sans confondre leurs unités.", source: sched },
    setup: "Cas construit sur un seul rang. D1 et D2 occupent déjà une place chacun et demandent une position à chacun des deux premiers tours. P arrive avec onze tokens, sans préfixe en cache. Préremplissage par morceaux activé, max_num_active_seqs et max_num_scheduled_tokens non surchargés, blocs KV disponibles.",
    states: [
      { label: "8 tokens, 3 places", visual: firstBudget(8, 3), operation: "D1 et D2 reçoivent chacun une position. Il reste une place de séquence et 8 − 2 = 6 positions pour P. Au tour suivant, les cinq positions restantes tiennent avec les deux décodages.", result: "Le prompt s’achève au deuxième tour. À ce moment-là le modèle peut produire son premier token de réponse." },
      { label: "13 tokens, 3 places", visual: firstBudget(13, 3), operation: "La place de P est toujours disponible. Cette fois le budget restant après les deux décodages vaut exactement onze. Le modèle traite le prompt entier dans ce lot.", result: "P peut produire son premier token au premier tour. Ce lot traite treize positions, contre huit dans le cas initial. Le nombre de tours ne détermine pas leur durée." },
      { label: "8 tokens, 2 places", visual: firstBudget(8, 2), operation: "Les deux séquences en cours occupent toutes les places pendant les deux premiers tours. P reste en attente. Si D2 se termine à l’issue du tour 2, le tour 3 peut donner une position à D1 et sept à P.", result: "Au premier tour, six positions restent inutilisées malgré la file d’attente. Accroître le budget de tokens seul laisserait inchangé le verrou d’admission." },
    ],
    insight: "Un lot contenant plus de préremplissage peut avancer l’arrivée du premier token de P en nombre d’itérations. Il faut mesurer la durée des tours et l’espacement des tokens de D1 et D2 pour connaître le compromis de latence sur le service KServe.",
    challenge: { question: "Avec huit tokens de budget et trois places de séquence, que change max_num_active_seqs = 2 dans l’atelier ?", answer: "Le programme d’exécution conserve une capacité configurée de trois séquences. L’ordonnanceur n’en admet que deux à l’état RUNNING. P attend donc une libération comme dans le troisième état." },
    source: sched,
    terminal: { navTitle: "Lire les options vLLM", title: "Consulter l’aide du binaire vLLM", language: "Shell",
      snippet: "vllm serve --help=SchedulerConfig",
      expected: "Dans un environnement avec vLLM v0.35.0 installé, la rubrique SchedulerConfig affiche notamment --max-num-batched-tokens, --max-num-scheduled-tokens, --max-num-seqs et --max-num-active-seqs.",
      why: "Cette commande affiche les paramètres reconnus et quitte avant le chargement du modèle. Pour connaître les valeurs utilisées par le service, il faut aussi retrouver sa commande effective et la configuration résolue du moteur.", source: cliHelp },
    code: { title: "Recalculer les attributions du premier tour", language: "Python 3", snippet: [
      "longueur_prompt = 11", "decodages = 2", "for tokens, places in [(8, 3), (13, 3), (8, 2)]:",
      "    disponibles = tokens - decodages", "    prompt = min(longueur_prompt, disponibles) if places > decodages else 0",
      "    print(tokens, places, '→ prompt', prompt, '· libres', disponibles - prompt)",
    ].join("\n"), expected: "8 3 → prompt 6 · libres 0\n13 3 → prompt 11 · libres 0\n8 2 → prompt 0 · libres 6",
    why: "Le calcul sur processeur suppose que les deux décodages progressent chacun d’une position et qu’aucune autre contrainte ne limite le prompt. Il permet de modifier séparément les deux plafonds." },
  },
  [blocks]: {
    title: "Compter pages physiques et emplacements perdus",
    simple: "On garde les mêmes tokens dans les deux requêtes. On active ensuite le partage de préfixe et on recompte séparément les pages physiques, les entrées de table et les trous en fin de page.",
    real: { title: "Ce que vLLM retrouve dans le cache", detail: "KVCacheManager recherche le plus long préfixe admissible de blocs complets. BlockPool protège un bloc utilisé en augmentant son compteur de références et peut réaffecter un bloc libre quand il faut de nouvelles pages.", source: manager },
    setup: "Exercice d’adressage. A a déjà calculé ses dix positions et reste active. B contient onze tokens. Les positions 0 à 7 sont identiques, les suffixes divergent. Même groupe de cache, même contexte de hachage, bloc de quatre et aucune éviction avant l’arrivée de B. P5, P2, P8, P7, P4 et P9 sont des identifiants de pages choisis pour le dessin.",
    states: [
      { label: "Sans partage de préfixe", visual: pageTables(false), operation: "Chaque requête a besoin de trois entrées dans sa table, donc de trois pages privées. Les deux premiers blocs de B contiennent les mêmes positions calculées que ceux de A, mais occupent des pages différentes.", result: "Six pages physiques offrent 24 places, dont 21 occupées. Les trois trous proviennent uniquement des pages finales." },
      { label: "Avec deux blocs partagés", visual: pageTables(true), operation: "Le cache retrouve les huit premiers tokens de B et les comptes de P5 et P2 passent de un à deux. B attache ces pages, alloue P9 et calcule les trois positions restantes. A conserve sa fin de page privée P8.", result: "Quatre pages physiques offrent 16 places, dont 13 occupées. Les six entrées logiques et les trois trous en fin de page subsistent. Le partage a évité huit positions de préremplissage pour B." },
    ],
    insight: "Compter les entrées d’une table par requête surestime l’occupation physique des pages partagées. Compter uniquement les tokens distincts sous-estime l’espace réservé dans les pages finales. Pour obtenir des octets, il faut aussi connaître l’état stocké par position et sa répartition par rang.",
    challenge: { question: "Si A quitte le moteur avant B, combien de pages occupées par A deviennent immédiatement réaffectables ?", answer: "Une seule, P8. Les références à P5 et P2 passent de deux à une. À la fin de B, leur compteur tombe à zéro et elles peuvent rester indexées jusqu’à une nouvelle utilisation ou une éviction." },
    source: pool,
    code: { title: "Compter des adresses physiques avec et sans partage", language: "Python 3", snippet: [
      "taille = 4", "a = [5, 2, 8]", "for b in ([7, 4, 9], [5, 2, 9]):",
      "    adresses = {(table[i // taille], i % taille)", "                for table, longueur in [(a, 10), (b, 11)]",
      "                for i in range(longueur)}", "    pages = len(set(a + b))", "    print(pages, len(adresses), pages * taille - len(adresses))",
    ].join("\n"), expected: "6 21 3\n4 13 3",
    why: "Chaque paire (page physique, décalage) désigne un emplacement. Un ensemble sur processeur compte une seule fois les adresses lues par plusieurs requêtes. Les trois colonnes donnent les pages, les positions occupées et les places vides." },
  },
}

export const guides: Record<string, VisualGuide> = {
  [engine]: {
    title: "Suivre A et B du plan du cœur à leur lecteur", source: core,
    steps: [
      { label: "Enregistrer les deux lecteurs",
        visual: { kind: "matrix", title: "Avant le premier tour · deux états de sortie",
          columns: ["Entrée déjà préparée", "Destination", "But de l’exercice"],
          rows: [
            { label: "Requête A", cells: ["4 tokens", "Collecteur A", "3 tokens de sortie"] },
            { label: "Requête B", cells: ["2 tokens", "Collecteur B", "2 tokens de sortie"] },
          ] },
        explanation: "Le serveur associe chaque requête à son propre lecteur avant de la transmettre au cœur. A et B représentent ici les identifiants de suivi. Les deux appels peuvent rester ouverts en même temps." },
      { label: "Distribuer le calcul", visual: plan,
        explanation: "Au tour 1, l’exécuteur transmet aux travailleurs un plan portant sur six positions. Le modèle produit le premier token de chaque séquence. Aux tours suivants, chaque séquence qui continue présente son dernier token généré comme nouvelle entrée. Le dernier lot contient seulement A." },
      { label: "Rattacher les sorties à leur requête",
        visual: { kind: "tokens", title: "Identifiants échantillonnés dans l’ordre des tours", lanes: [
          { label: "A", cells: ["17", "24", { text: "9 · fin", tone: "green" }] },
          { label: "B", cells: ["31", { text: "5 · fin", tone: "green" }, { text: "Terminée", tone: "muted" }] },
        ] },
        explanation: "L’ordonnanceur applique le résultat au plan du tour. La tâche de sortie récupère des résultats portant un identifiant de requête. À partir du tour 2, le signal de fin de B ferme son lecteur alors que le collecteur de A reste ouvert." },
      { label: "Observer le retour final", visual: deliveries(true),
        explanation: "En mode FINAL_ONLY, le client B reçoit l’intégralité de sa réponse un tour avant A. Les deux premiers éléments de A sont déjà dans son historique lorsque le dernier arrive. Le mode de publication suffit à expliquer le silence initial de son lecteur dans cet exercice." },
    ],
  },
  [budget]: {
    title: "Construire puis contester un lot de huit positions", source: sched,
    steps: [
      { label: "Réserver les deux décodages",
        visual: { kind: "tokens", title: "Premier tour · huit positions à attribuer",
          lanes: [{ label: "Entrées du lot", cells: ["D1", "D2", "Libre", "Libre", "Libre", "Libre", "Libre", "Libre"] }] },
        explanation: "D1 et D2 sont déjà en cours. Chaque séquence a besoin d’une position pour traiter le token précédent et tirer le suivant. L’ordre dessiné comptabilise les positions attribuées, sans imposer leur disposition dans un tenseur réel." },
      { label: "Fractionner le prompt",
        visual: { kind: "timeline", title: "Onze positions de P, indices de début inclus et de fin exclus", unit: "positions du prompt", end: 11,
          lanes: [{ label: "P avec 8 tokens par tour", spans: [{ start: 0, end: 6, label: "Tour 1 · 6", tone: "green" }, { start: 6, end: 11, label: "Tour 2 · 5", tone: "accent" }] },
            { label: "P avec 13 tokens par tour", spans: [{ start: 0, end: 11, label: "Tour 1 · 11", tone: "green" }] }] },
        explanation: "Avec trois places, P peut entrer. Le premier budget en traite six au tour 1 et reprend à l’indice 6 au tour 2. Un budget de treize permet de traiter les onze positions dès le premier tour, en plus des deux décodages. Les longueurs tracées comptent des tokens." },
      { label: "Retirer une place de séquence",
        visual: { kind: "matrix", title: "Même budget de huit · deux places, D2 finit au tour 2",
          columns: ["Tour 1", "Tour 2", "Tour 3"], rows: [
            { label: "Places occupées", cells: ["D1 et D2", "D1 et D2", "D1 et P"] },
            { label: "Positions de P", cells: ["0", "0", "7"] },
            { label: "Budget inutilisé", cells: ["6", "6", "0"] },
          ] },
        explanation: "Jusqu’à la fin du deuxième tour, l’admission bloque P. Au troisième, D2 a rendu sa place et D1 consomme une position. Sept positions de P deviennent possibles. Il en reste quatre avant le premier token de P." },
    ],
  },
  [blocks]: {
    title: "D’une position logique à la réutilisation d’une page", source: pool,
    steps: [
      { label: "Localiser la position 6",
        visual: { kind: "tokens", title: "Lecture de la page P2 · deuxième bloc logique de A", lanes: [
          { label: "Position dans A", cells: ["4", "5", { text: "6", tone: "green" }, "7"] },
          { label: "Décalage dans P2", cells: ["0", "1", { text: "2", tone: "green" }, "3"] },
        ] },
        explanation: "Diviser 6 par 4 donne le quotient 1 et le reste 2. La table de A indique P2 pour le bloc logique 1. L’emplacement à lire est donc (P2, 2). L’ordre logique des tokens est conservé même si les numéros physiques sont dispersés." },
      { label: "Attacher B au préfixe", visual: pageTables(true),
        explanation: "Quand B arrive, les empreintes des blocs logiques 0 et 1 correspondent à des pages complètes déjà calculées. B peut les lire à la même adresse que A. La troisième entrée de B désigne P9, où elle place son suffixe de trois tokens." },
      { label: "Rendre les références",
        visual: { kind: "matrix", title: "Compteurs des pages physiques · APC actif",
          columns: ["A et B en cours", "Après la fin de A", "Après la fin de B"], rows: [
            { label: "P5 et P2 · chacune", cells: ["2", "1", "0 · indexée"] },
            { label: "P8 · fin de A", cells: ["1", "0 · libre", "0 · libre"] },
            { label: "P9 · fin de B", cells: ["1", "1", "0 · libre"] },
          ] },
        explanation: "Cette image fige les longueurs du cas, sans nouvelle allocation entre les fins de A et de B. P8 et P9 restent incomplètes. P5 et P2 deviennent réaffectables à la fin de B et leurs empreintes peuvent encore être retrouvées." },
      { label: "Évincer sous pression",
        visual: { kind: "matrix", title: "Une page libre peut encore répondre à une recherche",
          columns: ["P2 libre et indexée", "P2 reprise pour une autre requête"], rows: [
            { label: "Ancienne empreinte de P2", cells: ["Présente", "Retirée"] },
            { label: "Références actives de P2", cells: ["0", "1 · nouveau contenu"] },
            { label: "Préfixe de B retrouvable", cells: ["8 tokens", "4 tokens via P5"] },
          ] },
        explanation: "Supposons que les autres pages immédiatement disponibles aient été prises, que P2 arrive en tête de la file et que P5 garde son empreinte. Une demande de page neuve retire P2 de la file puis évince son ancienne clé. Une nouvelle copie de B ne retrouverait alors que son premier bloc." },
    ],
  },
}
