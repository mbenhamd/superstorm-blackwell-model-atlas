import type { CaseStudy, Cell, Tone, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"
import type { Citation, Lesson, Purpose } from "../types"

const codexLoop: Citation = { id: "ACA-HARNESS-CODEX-LOOP", at: "OpenAI · Unrolling the Codex agent loop (boucle /v1/responses, ordre du prompt, cache de préfixe, /responses/compact)." }
const codexRepo: Citation = { id: "ACA-HARNESS-CODEX-REPO", at: "openai/codex (commit 3b6d3cf8) · codex-rs/core/src (agents_md, apply_patch, compact_remote_v2, exec_policy, mcp_tool_call, sandboxing, session_prefix)." }
const freehandPaper: Citation = { id: "ACA-HARNESS-FREEHAND-PAPER", page: 4, at: "Zeng et al. (arXiv:2612.02442v1), tableau 1 p. 4, § 3 pp. 5–6, tableau 2 p. 8 et figure 5 p. 10." }
const freehandRepo: Citation = { id: "ACA-HARNESS-FREEHAND-REPO", at: "microsoft/FreeHand (commit 114545c3) · src/freehand/runtime/agent.py et docs/security.md." }
const chat: Citation = { id: "ACA-LNG-CHAT", at: "Chat templates, rôles et passage des résultats d’outils." }

const hi = (text: string, tone: Tone = "accent"): Cell => ({ text, tone })
function matrix(title: string, columns: string[], rows: [string, ...Cell[]][]): Visual {
  return { kind: "matrix", title, columns, rows: rows.map(([label, ...cells]) => ({ label, cells })) }
}
function bars(title: string, unit: string, max: number, rows: [string, number, Tone?][]): Visual {
  return { kind: "bars", title, unit, max, bars: rows.map(([label, value, tone]) => ({ label, value, tone })) }
}
function graph(title: string, columns: string[][], edges: [string, string, string?][]): Visual {
  const nodes = columns.flatMap((col, column) => col.map((label, row) => ({ id: label, label, column, row })))
  return { kind: "graph", title, nodes, edges: edges.map(([from, to, label]) => ({ from, to, label })) }
}

export const harnessLabSection = {
  lesson: "harnais-agent",
  section: "laboratoire-harnais",
  title: "Laboratoire interactif : Codex vs Freehand",
  description: "Suivre quatre tours d’un agent de code (préfixe initial, changement de sandbox, grosse sortie, gestion de contexte), observer les hits/miss de cache KV et explorer l’inversion béquille → cage sur Terminal-Bench 4.",
}

export const lessons: Lesson[] = [
  {
    id: "harnais-agent",
    chapter: "generation",
    title: "Harnais d’agent (agent harness)",
    question: "Quelle couche logicielle transforme un modèle texte-vers-texte en agent capable d’agir en boucle ?",
    definition: "Un harnais d’agent est le programme déterministe qui entoure le modèle : il assemble le contexte (instructions, schémas d’outils, historique), appelle l’API d’inférence, analyse les appels d’outils, exécute les commandes dans un environnement borné, réinjecte les observations et gère la fenêtre de contexte et les budgets jusqu’à l’arrêt.",
    steps: [
      { label: "Assemblage du préfixe", detail: "Le harnais sérialise les instructions, la liste des outils autorisés et l’historique en une séquence de tokens. Garder ce préfixe stable conditionne directement la réutilisation du cache KV.", lesson: "cache-prefixe" },
      { label: "Exécution et frontière de sécurité", detail: "Le modèle n’exécute rien lui-même : le harnais valide chaque appel d’outil, l’exécute (dans un bac à sable, un conteneur ou le shell local selon la politique) et capture la sortie bornée.", lesson: "outils" },
      { label: "Gestion de la mémoire longue", detail: "Sur des dizaines de tours, les logs de tests et lectures de fichiers saturent la fenêtre : le harnais résume à seuil fixe (compaction) ou expose la mémoire au modèle." },
    ],
    example: "Sur une boucle de 30 tours qui envoie un préfixe croissant de 10 000 à 60 000 tokens, un préfixe strictement stable en ajout seul laisse vLLM ou SGLang (derrière KServe) réutiliser l’essentiel du cache KV ; permuter l’ordre de deux schémas d’outils au tour 15 force le recalcul complet du prefill à partir de ce bloc.",
    caveat: "Évaluer un modèle d’agent mesure toujours le couple indissociable « modèle + harnais + environnement ». Changer le prompt système, les timeouts ou la politique de compaction modifie à la fois le taux de réussite, le coût et la latence d’inférence.",
    sources: [codexLoop, freehandPaper, chat],
    aliases: ["agent harness", "scaffolding", "boucle d’agent", "agent loop", "ReAct"],
    related: ["outils", "conversation", "harnais-codex", "harnais-freehand", "cache-prefixe"],
  },
  {
    id: "harnais-codex",
    chapter: "generation",
    title: "Harnais Codex (OpenAI)",
    question: "Comment Codex CLI structure-t-il sa boucle, son cache de préfixe, son bac à sable et sa compaction ?",
    definition: "Codex CLI (OpenAI) implémente un harnais structuré autour d’appels sans état à l’API Responses (/v1/responses). Il assemble le prompt dans un ordre fixe (instructions, outils CLI et MCP triés, règles sandbox, fichiers AGENTS.md jusqu’à 32 Kio, contexte local, historique), isole l’exécution système par bac à sable OS avec approbations, et compresse l’historique via /responses/compact lorsqu’un seuil de tokens est atteint.",
    steps: [
      { label: "Pile ordonnée et sans état", detail: "Chaque tour renvoie l’historique complet sans dépendre d’un état serveur persistant (compatible Zero Data Retention grâce aux items de raisonnement chiffrés). Les instructions de projet sont agrégées de la racine Git au dossier courant (AGENTS.md, plafond 32 Kio par défaut)." },
      { label: "Protection du cache de préfixe", detail: "Pour éviter les cache-miss liés à un préfixe modifié, Codex trie de façon déterministe ses outils (y compris MCP) et ajoute tout changement de sandbox, de mode d’approbation ou de répertoire courant comme un nouveau message en fin de fil plutôt que d’éditer le préfixe.", lesson: "cache-prefixe" },
      { label: "Bac à sable OS et compaction", detail: "Les commandes shell et correctifs (apply_patch) passent par un bac à sable natif de l’OS et une politique d’approbation ; lorsque le contexte approche le seuil configuré, /responses/compact remplace les anciens tours par une liste réduite incluant un item de compaction latent." },
    ],
    example: "Dans l’audit statique de Zeng et al. (2026, tableau 1), Codex CLI expose un préfixe statique d’environ 15,1K tokens, 23 points d’entrée d’outils par défaut et déclenche la compaction automatique autour de 90 % de la fenêtre.",
    caveat: "OpenAI précise explicitement que les outils fournis par des serveurs MCP externes ne sont pas placés dans le bac à sable Codex et doivent appliquer leurs propres garde-fous, et qu’une notification MCP tools/list_changed en milieu de session peut casser le cache de préfixe si elle est appliquée immédiatement.",
    sources: [codexLoop, codexRepo, freehandPaper],
    aliases: ["Codex", "Codex CLI", "Responses API", "AGENTS.md", "compaction", "apply_patch"],
    related: ["harnais-agent", "harnais-freehand", "outils", "cache-prefixe"],
  },
  {
    id: "harnais-freehand",
    chapter: "generation",
    title: "Harnais Freehand (Microsoft Research)",
    question: "Que change un harnais minimaliste qui laisse le modèle décider ses outils, ses timeouts et sa mémoire ?",
    definition: "Freehand (Zeng et al., déc. 2026) applique la Bitter Lesson aux harnais d’agents : au lieu d’imposer des règles de workflow, une vingtaine d’outils spécialisés et une compaction à seuil fixe, il fournit un prompt descriptif d’environ 200 mots (~0,35K tokens), un unique outil bash dont le modèle choisit chaque timeout, un fichier transcript.json modifiable directement par le modèle et un compteur par tour (contexte, tokens, coût, temps).",
    steps: [
      { label: "Prompt descriptif sans règles (A1)", detail: "Le prompt (~200 mots) décrit uniquement le fonctionnement du runtime et l’emplacement de transcript.json, sans prescrire de méthode de résolution." },
      { label: "Unique outil bash à timeout libre (A2)", detail: "Le modèle compose ses propres scripts, lit/édite des fichiers et choisit timeout_s par commande au lieu d’être interrompu par des coupures fixes ou ancré dans des outils spécialisés." },
      { label: "Mémoire éditable et compteur (A3)", detail: "transcript.json stocke les messages au format natif du fournisseur : le modèle peut élaguer des sorties anciennes ou insérer des captures recadrées (avec repli sur transcript.last_good.json si le JSON est rejeté), guidé par une ligne d’état après chaque tour." },
    ],
    example: "D’après Zeng et al. (tableau 2 et figure 5), Freehand surpasse les harnais éditeurs dans les 11 configurations frontières testées (+5,1 points en moyenne, −49,2 % de coût agrégé), mais l’ordre s’inverse totalement sur trois modèles intermédiaires sur Terminal-Bench 4 (DeepSeek V4.1 Flash : 23,8 % contre 28,9 % avec DeepSeek Harness ; GPT-6 Sol : 29,2 % contre 34,9 % avec Codex).",
    caveat: "Freehand n’embarque aucune sandbox et ne demande aucune approbation : docs/security.md impose d’isoler tout code non fiable dans un conteneur ou une VM (avec un crochet pre_bash optionnel). De plus, modifier un ancien tour dans transcript.json invalide le cache KV de préfixe à partir du point édité ; la compaction automatique reste disponible en option (désactivée par défaut).",
    sources: [freehandPaper, freehandRepo],
    aliases: ["Freehand", "Bitter Lesson", "transcript.json", "status line", "crutch to cage"],
    related: ["harnais-agent", "harnais-codex", "modele-deepseek-v4-1-flash-1017", "cache-prefixe"],
  },
]

export const purposes: Record<string, Purpose> = {
  "harnais-agent": {
    why: "Un modèle de langage ne possède ni boucle d’exécution, ni terminal, ni mémoire persistante. Les choix du harnais déterminent directement la réussite d’une tâche, la sécurité et le taux de réutilisation du cache KV sur le serveur d’inférence.",
    use: "Identifier quels réglages du harnais (stabilité du préfixe, tri des outils, bornes de sortie, sandbox) expliquent une hausse de latence TTFT ou une baisse de qualité sur vLLM ou SGLang derrière KServe.",
    source: "ACA-HARNESS-CODEX-LOOP",
  },
  "harnais-codex": {
    why: "Codex illustre l’ingénierie d’un harnais éditeur complet : préfixe déterministe, intégration MCP, bac à sable OS natif et compaction serveur.",
    use: "Comparer le coût d’un préfixe riche (~15,1K tokens, 23 outils) avec les bénéfices d’un bac à sable natif, d’approbations granulaires et d’une politique explicite de préservation du cache prompt.",
    source: "ACA-HARNESS-CODEX-LOOP",
  },
  "harnais-freehand": {
    why: "Freehand teste l’hypothèse inverse : lorsque le modèle est assez fort, retirer les règles, outils figés et compacteurs automatiques réduit à la fois les erreurs d’ancrage et le coût par tâche.",
    use: "Décider selon le niveau du modèle (frontière vs modèle plus léger comme DeepSeek V4.1 Flash) s’il faut un harnais prescriptif ou minimaliste, et placer la sécurité au niveau du conteneur/OS plutôt que dans le prompt.",
    source: "ACA-HARNESS-FREEHAND-PAPER",
  },
}

export const cases: Record<string, CaseStudy> = {
  "harnais-agent": {
    simple: "Dans une boucle d’agent, chaque nouveau tour renvoie tout l’historique précédent. Si le début du prompt ne bouge pas d’un octet, le serveur d’inférence relit son cache KV au lieu de tout recalculer.",
    real: {
      title: "Sensibilité du cache de préfixe dans une boucle d’agent réelle",
      detail: "Dans « Unrolling the Codex agent loop », OpenAI montre qu’un simple tri non déterministe des outils MCP ou une modification en place de la configuration sandbox en milieu de session provoque un cache-miss sur tout l’historique qui suit.",
      source: codexLoop,
    },
    title: "Ce qu’une petite mutation de préfixe coûte au cache KV",
    setup: "Un agent effectue trois tours : un préfixe système + outils, une tâche de 4 000 tokens, puis deux résultats d’outils. On compare un ajout strictement en fin de fil à une permutation d’ordre de deux outils au tour 3.",
    states: [
      {
        label: "Ajout seul (cache hit)",
        visual: {
          kind: "image",
          title: "Préfixe figé : seul le nouveau résultat d’outil est calculé en prefill",
          alt: "Trois tours d’agent où les blocs Système + Outils, Tâche et Résultat 1 restent verts (cache KV relu) et seul Résultat 2 est calculé.",
          file: "figures/ateliers/harness-loop-0.svg",
        },
        operation: "Au tour 3, tous les blocs antérieurs au Résultat 2 correspondent exactement aux tokens du tour 2 : le moteur d’inférence réutilise leurs états KV.",
        result: "Plus de 90 % du prompt est lu en cache KV ; le coût de prefill reste proportionnel au seul nouveau bloc.",
      },
      {
        label: "Mutation d’outils (cache miss)",
        visual: {
          kind: "image",
          title: "Permuter [A, B] en [B, A] invalide tout le suffixe en aval",
          alt: "Au tour 3, l’ordre des outils passe de [A, B] à [B, A], forçant le recalcul rouge de tout l’historique qui suit (84 % de prefill redondant).",
          file: "figures/ateliers/harness-loop-1.svg",
        },
        operation: "L’attention causale fait dépendre chaque clé et valeur de tous les tokens situés à sa gauche : inverser deux définitions d’outils en début de requête change les états de tout l’historique ultérieur.",
        result: "84 % du prompt doit être recalculé en prefill, augmentant la latence TTFT et la facture.",
      },
    ],
    insight: "Un harnais d’agent n’est pas indépendant du moteur d’inférence : un préfixe stable en ajout seul transforme une charge quadratique en charge presque linéaire côté prefill.",
    challenge: {
      question: "Pourquoi injecter l’heure courante (à la seconde près) dans le message système au début de chaque tour nuit-il autant au débit ?",
      answer: "Parce que le timestamp change dès les premiers tokens du prompt. Le préfixe commun retombe presque à zéro à chaque tour, annulant les hits de cache KV (APC dans vLLM ou RadixAttention dans SGLang).",
    },
    source: codexLoop,
    code: {
      title: "Calculer les tokens recalculés sur 20 tours avec ou sans cache de préfixe",
      language: "Python 3",
      snippet: `prefix_init = 12000
ajout_par_tour = 1500
tours = 20

sans_cache = sum(prefix_init + t * ajout_par_tour for t in range(tours))
avec_cache = prefix_init + (tours - 1) * ajout_par_tour
print("sans_cache_prefill:", sans_cache)
print("avec_cache_prefill:", avec_cache)
print("ratio:", round(sans_cache / avec_cache, 2))`,
      expected: `sans_cache_prefill: 525000
avec_cache_prefill: 40500
ratio: 12.96`,
      why: "Sans réutilisation du préfixe, les 20 tours recalculent 525 000 tokens (croissance quadratique) au lieu de 40 500 tokens nouveaux (~13× moins de prefill).",
    },
  },
  "harnais-codex": {
    simple: "Codex protège son cache de préfixe en empilant les couches dans un ordre strict et en ajoutant les changements de session à la fin ; quand la fenêtre approche du plein, il compresse via /responses/compact.",
    real: {
      title: "Boucle Codex CLI sur /v1/responses et /responses/compact",
      detail: "OpenAI décrit l’assemblage ordonné (instructions, outils, règles sandbox, AGENTS.md jusqu’à 32 Kio, environnement), l’ajout en fin de fil lors d’un changement de répertoire ou d’approbation, et le remplacement d’historique via /responses/compact.",
      source: codexLoop,
    },
    title: "Préfixe ordonné contre déclenchement de /responses/compact",
    setup: "On inspecte d’abord l’empilement fixe qui rend la boucle Codex compatible avec le cache prompt, puis l’opération de compaction qui intervient lorsque l’historique approche du seuil de fenêtre.",
    states: [
      {
        label: "Pile ordonnée (préfixe)",
        visual: {
          kind: "image",
          title: "Ordre strict des couches Codex + ajout en fin de fil en cas de changement",
          alt: "Cinq blocs ordonnés (Instructions, Outils triés, Developer/sandbox, AGENTS.md ≤ 32 Kio, Fil des tours) avec accolade de préfixe stable.",
          file: "figures/ateliers/harness-codex-0.svg",
        },
        operation: "Les quatre premiers blocs restent immobiles. Si l’utilisateur change le mode sandbox ou le dossier courant en cours de tâche, Codex ajoute un nouveau message en fin du bloc 5.",
        result: "Le cache de préfixe reste valide jusqu’au tour précédent, et les requêtes restent sans état (compatibles ZDR).",
      },
      {
        label: "Compaction au seuil",
        visual: {
          kind: "image",
          title: "Appel /responses/compact vers 90 % de la fenêtre",
          alt: "Barre de contexte pleine à 90 % envoyée à POST /responses/compact, remplacée par le préfixe, un item compacté et la queue récente.",
          file: "figures/ateliers/harness-codex-1.svg",
        },
        operation: "Quand la taille d’entrée franchit la limite automatique, Codex appelle /responses/compact qui synthétise les tours anciens en une liste plus courte portant un item de compaction.",
        result: "La session peut se poursuivre sans erreur de contexte maximal, au prix d’une réinitialisation du cache en aval du résumé.",
      },
    ],
    insight: "Codex privilégie la prévisibilité opérationnelle : bac à sable natif, règles d’approbation, préfixe rigoureusement stable et compaction automatique pilotée par seuil.",
    challenge: {
      question: "Pourquoi un serveur MCP qui ajoute dynamiquement un nouvel outil au tour 25 peut-il ralentir soudainement le tour 26 ?",
      answer: "Parce que le bloc des définitions d’outils se situe en tête de requête (bloc 2). Modifier sa liste invalide le cache de préfixe pour tous les tours 1 à 25 qui suivent.",
    },
    source: codexLoop,
  },
  "harnais-freehand": {
    simple: "Freehand retire les règles de workflow, les vingt outils spécialisés et la compaction automatique : le modèle dispose d’un shell bash, de son fichier transcript.json et d’un compteur de ressources.",
    real: {
      title: "Expérience « béquille → cage » sur Terminal-Bench 4 (Zeng et al., 2026)",
      detail: "Sur les 63 tâches de Terminal-Bench 4 (5 essais), les harnais éditeurs devancent Freehand sur trois modèles intermédiaires (DeepSeek V4.1 Flash, GPT-6 Sol, Claude Sonnet 5.5), tandis que Freehand devance chaque harnais éditeur sur trois modèles frontières (Gemini 4 Carbon, GPT-6-astra, Claude Opus 5.5).",
      source: freehandPaper,
    },
    title: "Architecture à 3 primitives et inversion « béquille → cage »",
    setup: "On observe d’abord les trois leviers fournis au modèle par Freehand (~0,35K de préfixe, bash, transcript.json + compteur), puis les scores moyens publiés sur les 63 tâches de Terminal-Bench 4.",
    states: [
      {
        label: "3 primitives Freehand",
        visual: {
          kind: "image",
          title: "Shell bash à timeout libre + mémoire transcript.json + compteur",
          alt: "Diagramme Freehand reliant le modèle frontière (~200 mots) aux trois primitives : bash, transcript.json et compteur par tour.",
          file: "figures/ateliers/harness-freehand-0.svg",
        },
        operation: "Le modèle écrit ses propres scripts, choisit le timeout de chaque commande et édite transcript.json (avec sauvegarde transcript.last_good.json) lorsqu’il juge utile de purger d’anciennes sorties.",
        result: "Un seul harnais fonctionne sur terminal, calcul scientifique, GUI (captures recadrées) et automatisation, sans outil dédié.",
      },
      {
        label: "Inversion Terminal-Bench 4",
        visual: {
          kind: "image",
          title: "Les harnais éditeurs gagnent sur modèles intermédiaires ; Freehand gagne sur frontières",
          alt: "Histogramme Terminal-Bench 4 : DeepSeek V4.1 Flash 28,9 vs 23,8, GPT-6 Sol 34,9 vs 29,2, Sonnet 5.5 41,6 vs 34,9 ; inversement Gemini 4 Carbon 49,5 vs 57,1, GPT-6-astra 54,6 vs 57,1, Opus 5.5 54,9 vs 61,9.",
          file: "figures/ateliers/harness-freehand-1.svg",
        },
        operation: "Le même protocole sur 63 tâches montre un basculement net entre la moitié gauche (modèles intermédiaires, −5,1 à −6,7 pts pour Freehand) et la moitié droite (modèles frontières, +2,5 à +7,6 pts).",
        result: "Un harnais minimaliste n’est pas universellement supérieur : son avantage dépend directement de la capacité du modèle sous-jacent.",
      },
    ],
    insight: "Retirer les garde-fous de workflow libère les modèles frontières mais laisse sans béquille un modèle moins capable — et transfère toute la sécurité vers l’isolation du conteneur ou de la VM.",
    challenge: {
      question: "Que se passe-t-il côté cache KV si le modèle édite l’entrée n° 3 d’un fichier transcript.json de 30 tours pour supprimer un gros log ?",
      answer: "L’historique envoyé au tour suivant est plus court, ce qui réduit le nombre total de tokens pour tous les tours futurs, mais le cache KV de préfixe est invalidé à partir de l’entrée n° 3 pour le tour immédiatement suivant. L’opération est rentable si l’économie cumulée sur les tours suivants dépasse ce recalcul ponctuel.",
    },
    source: freehandPaper,
    code: {
      title: "Vérifier l’écart béquille → cage (différence des différences) sur Terminal-Bench 4",
      language: "Python 3",
      snippet: `lower = [
    ("DeepSeek V4.1 Flash", 28.9, 23.8),
    ("GPT-6 Sol",           34.9, 29.2),
    ("Claude Sonnet 5.5",   41.6, 34.9),
]
frontier = [
    ("Gemini 4 Carbon",     49.5, 57.1),
    ("GPT-6-astra",         54.6, 57.1),
    ("Claude Opus 5.5",     54.9, 61.9),
]
d_low = [fh - fp for _, fp, fh in lower]
d_front = [fh - fp for _, fp, fh in frontier]
print("deltas_intermediaires:", [round(x, 1) for x in d_low], "moy:", round(sum(d_low)/3, 2))
print("deltas_frontieres:    ", [round(x, 1) for x in d_front], "moy:", round(sum(d_front)/3, 2))`,
      expected: `deltas_intermediaires: [-5.1, -5.7, -6.7] moy: -5.83
deltas_frontieres:     [7.6, 2.5, 7.0] moy: 5.7`,
      why: "Sur les mêmes 63 tâches de Terminal-Bench 4 (Zeng et al., Fig. 5 p. 10), l’écart moyen bascule d’environ −5,8 points sur modèles intermédiaires à +5,7 points sur modèles frontières.",
    },
  },
}

export const guides: Record<string, VisualGuide> = {
  "harnais-agent": {
    title: "Suivre un tour complet dans la boucle d’un harnais d’agent",
    source: codexLoop,
    steps: [
      {
        label: "Assembler la requête",
        visual: graph(
          "De la consigne à l’appel d’inférence",
          [["Instructions + Outils", "Historique des tours"], ["Payload JSON"], ["Moteur vLLM / SGLang"]],
          [
            ["Instructions + Outils", "Payload JSON", "préfixe stable"],
            ["Historique des tours", "Payload JSON", "ajout seul"],
            ["Payload JSON", "Moteur vLLM / SGLang", "API compatible"],
          ],
        ),
        explanation: "Le harnais rassemble instructions, schémas d’outils et historique dans un ordre déterministe puis envoie la requête au moteur d’inférence (vLLM ou SGLang derrière KServe dans notre plateforme cible).",
      },
      {
        label: "Exécuter dans la frontière",
        visual: graph(
          "Sortie structurée → contrôle → exécution bornée",
          [["Appel d’outil émis"], ["Politique / Sandbox"], ["Shell ou outil local"], ["Observation bornée"]],
          [
            ["Appel d’outil émis", "Politique / Sandbox", "validation"],
            ["Politique / Sandbox", "Shell ou outil local", "si autorisé"],
            ["Shell ou outil local", "Observation bornée", "stdout + code retour"],
          ],
        ),
        explanation: "Le harnais intercepte l’appel d’outil, applique les règles d’approbation ou le bac à sable OS/conteneur, exécute la commande avec un délai et borne la taille de la sortie capturée.",
      },
      {
        label: "Décider la suite du contexte",
        visual: matrix("Deux stratégies quand l’historique enfle", ["Qui décide ?", "Quand ?", "Effet sur le cache KV"], [
          ["Compaction auto (Codex)", "Harnais", "Seuil fixe (~90 %)", hi("Invalide au seuil", "amber")],
          ["Auto-édition (Freehand)", "Modèle via bash", "Fin de sous-tâche choisie", hi("Invalide au point édité", "amber")],
          ["Ajout seul (tours courts)", "Aucun élagage", "Chaque tour normal", hi("Préfixe réutilisé", "green")],
        ]),
        explanation: "Tant que la fenêtre suffit, l’ajout seul préserve le cache KV. Dès qu’un élagage ou une compaction réécrit des tours anciens, le préfixe change à cet endroit pour le tour suivant afin de libérer de la mémoire pour la suite.",
      },
    ],
  },
  "harnais-codex": {
    title: "Inspecter les décisions internes de Codex CLI",
    source: codexLoop,
    steps: [
      {
        label: "Charger AGENTS.md et les outils",
        visual: matrix("Couches initiales envoyées à /v1/responses", ["Contenu", "Stabilité"], [
          ["Système / modèle", "Instructions intégrées", hi("Fixe", "green")],
          ["Outils", "CLI + MCP triés", hi("Doit rester trié", "green")],
          ["Developer", "Sandbox, approbations, dossiers", "Modifié par ajout en fin"],
          ["Utilisateur", "AGENTS.md (≤ 32 Kio) + env + consigne", "Stable après ouverture"],
        ]),
        explanation: "Codex assemble les couches du plus général au plus spécifique afin que la tête de requête reste inchangée d’un tour à l’autre.",
      },
      {
        label: "Exécuter sous sandbox OS",
        visual: matrix("Périmètre de sécurité de Codex CLI", ["Bac à sable Codex ?", "Remarque source"], [
          ["Commandes shell locales", hi("Oui (OS natif)", "green"), "Politique de fichiers et réseau appliquée"],
          ["Correctifs apply_patch", hi("Oui", "green"), "Restreint aux dossiers autorisés"],
          ["Serveurs MCP externes", hi("Non", "amber"), "Chaque serveur MCP gère ses propres garde-fous"],
        ]),
        explanation: "OpenAI distingue explicitement les outils natifs sandboxés par Codex des outils MCP externes, qui s’exécutent hors du bac à sable Codex.",
      },
      {
        label: "Compacter la session longue",
        visual: bars("Occupation typique de fenêtre avant et après /responses/compact (exemple illustratif)", "% fenêtre", 100, [
          ["Avant seuil de compaction", 90, "amber"],
          ["Après /responses/compact", 28, "green"],
        ]),
        explanation: "Lorsque le compteur de tokens franchit la limite automatique, Codex appelle /responses/compact pour remplacer l’historique accumulé par une représentation compacte tout en conservant le fil de la tâche.",
      },
    ],
  },
  "harnais-freehand": {
    title: "Comparer l’empreinte et le comportement de Freehand",
    source: freehandPaper,
    steps: [
      {
        label: "Réduire le préfixe initial",
        visual: bars("Taille du préfixe statique (instructions + outils par défaut, Tableau 1 p. 4)", "K tokens", 16, [
          ["Codex CLI (23 outils)", 15.1, "amber"],
          ["Gemini CLI (16 outils)", 9.5],
          ["Claude Code (22 outils)", 8.5],
          ["OpenCode (10 outils)", 5.2],
          ["Pi (4 outils)", 1.2],
          ["Freehand (1 outil bash)", 0.35, "green"],
        ]),
        explanation: "L’audit statique de Zeng et al. (Tableau 1, p. 4) mesure ~0,35K tokens de préfixe pour Freehand contre ~8,5K à ~15,1K pour les trois harnais éditeurs.",
      },
      {
        label: "Laisser le modèle éditer sa mémoire",
        visual: matrix("Fréquence réelle d’édition de transcript.json (Tableau 8, p. 23)", ["Longueur moyenne", "Tâches éditées", "Usage observé"], [
          ["AutomationBench (Astra)", "16,4 tours", "0,2 %", "Tâches courtes laissées intactes"],
          ["Terminal-Bench 4 (Astra)", "30,2 tours", "39,7 %", "Élagage ponctuel de gros logs"],
          ["TB-Science (Astra)", "63,4 tours", "64,3 %", "Nettoyage entre sous-étapes"],
          ["OSWorld 2.1 GUI (Astra)", "59,2 tours", hi("91,7 %", "green"), "Insertion puis purge de captures"],
        ]),
        explanation: "Sur les tâches courtes, le modèle n’édite quasiment jamais transcript.json ; sur les tâches longues ou visuelles, il élague ses sorties et insère/retire des captures recadrées à la demande.",
      },
      {
        label: "Vérifier les limites de sécurité et de capacité",
        visual: matrix("Deux conditions préalables d’utilisation de Freehand", ["Constat vérifié", "Action requise"], [
          ["Capacité du modèle", "Battu sur 3 modèles intermédiaires (TB4)", hi("Réserver aux modèles frontières", "amber")],
          ["Isolation système", "Aucune sandbox ni approbation intégrée", hi("Exécuter en conteneur / VM + pre_bash", "red")],
        ]),
        explanation: "La minimalité de Freehand suppose deux choses : un modèle capable de planifier sans béquilles et une frontière de sécurité fournie par le conteneur ou la machine virtuelle.",
      },
    ],
  },
}
