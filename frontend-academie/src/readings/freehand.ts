import type { CaseStudy } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"
import type { Citation, Paper, Purpose } from "../types"
import type { PaperStudy } from "./types"

const sourceId = "ACA-HARNESS-FREEHAND-PAPER"
const article = "article-freehand"

function passage(page: number, at: string): Citation {
  return { id: sourceId, page, at: "arXiv:2612.02442v1, " + at }
}

const audit = passage(4, "§ 2, tableau 1 (audit statique de 7 harnais sur les axes A1, A2 et A3).")
const design = passage(5, "§ 3, pp. 5–6 : prompt descriptif (~200 mots), outil bash unique à timeout libre, transcript.json et compteur par tour.")
const mainResults = passage(8, "§ 4.2, tableau 2 (11 configurations frontières sur 5 bancs) et tableau 9 p. 26 (tests stratifiés).")
const reversal = passage(10, "§ 5.2, figure 5 et annexe E tableau 7 p. 22 : inversion béquille → cage sur Terminal-Bench 4 (63 tâches, 5 essais).")
const edits = passage(23, "annexe E, tableau 8 : statistiques d’édition de transcript.json sur les cinq bancs.")

export const paper: Paper = {
  id: article,
  title: "Freehand: The Bitter Lesson Comes to Agent Harnesses",
  year: "2026",
  question: "Les règles, suites d’outils et compacteurs automatiques des harnais d’agents aident-ils encore les modèles frontières, ou brident-ils leurs décisions ?",
  method: "Zeng et al. (Microsoft Research, XJTU, ZJU, Fudan) auditent huit harnais courants selon trois axes (règles de prompt A1, outils et timeouts figés A2, compaction à seuil A3) et proposent Freehand : un prompt descriptif d’environ 200 mots (~0,35K tokens), un unique outil bash à timeout choisi par le modèle, un historique transcript.json éditable et un compteur par tour.",
  result: "Sur 11 configurations frontières couvrant cinq bancs (Terminal-Bench 4, TB-Science, Agents’ Last Exam, OSWorld 2.1, AutomationBench) et trois familles (GPT-6-astra, Claude Opus 5.5, Gemini 4 Carbon), les auteurs rapportent un gain macro de +5,1 points (IC95 [+3,3 ; +7,0], p < 0,001) et une baisse de coût agrégé de 49,2 % face aux harnais éditeurs (Codex, Claude Code, Gemini CLI). L’ordre s’inverse totalement sur trois modèles intermédiaires.",
  limit: "Tous les scores et coûts sont rapportés par les auteurs et non reproduits localement ; certains essais de référence (Gemini CLI et quelques essais Codex/Claude Code sur ALE) ont des journaux de coût incomplets (p. 25). Freehand n’inclut aucune sandbox native et suppose une isolation externe par conteneur ou VM.",
  source: passage(1, "Zeng et al., déposé le 1er décembre 2026, résumé p. 1, tableau 1 p. 4, tableau 2 p. 8, figure 5 p. 10 et tableau 9 p. 26."),
  related: ["harnais-agent", "harnais-codex", "harnais-freehand", "outils", "cache-prefixe"],
}

export const purposes: Record<string, Purpose> = {
  [article]: {
    why: "Les performances d’un agent de code ou d’ordinateur sont souvent attribuées au seul modèle alors que le harnais pré-décide la stratégie, les outils, les timeouts et l’oubli du contexte. Ce papier isole expérimentalement l’effet de ces décisions pré-câblées.",
    use: "Pour choisir entre un harnais structuré (Codex, Claude Code) et un harnais minimaliste (Freehand), consulter d’abord le niveau de capacité du modèle (figure 5), puis la frontière de sécurité (conteneur/VM) et l’impact sur le cache KV de préfixe.",
    source: sourceId,
  },
}

export const study: PaperStudy = {
  vocabulary: [
    { term: "Harnais (harness)", meaning: "Boucle logicielle entourant le modèle : assemblage du prompt, appels d’outils, timeouts, gestion du contexte et frontière d’exécution.", lesson: "harnais-agent" },
    { term: "Axes A1 / A2 / A3", meaning: "Trois dimensions où les harnais interviennent avant de voir la tâche : règles comportementales (A1), suite d’outils et timeouts fixes (A2), compaction à seuil fixe (A3)." },
    { term: "Auto-gestion du contexte", meaning: "Exposition de l’historique (transcript.json) au format natif du fournisseur afin que le modèle élague lui-même les sorties obsolètes ou insère des images via bash.", lesson: "harnais-freehand" },
    { term: "Inversion béquille → cage", meaning: "Phénomène mesuré sur Terminal-Bench 4 où les mêmes pré-réglages aident trois modèles intermédiaires mais pénalisent trois modèles frontières." },
  ],
  mechanism: [
    {
      title: "Trois décisions que les harnais classiques prennent avant de voir la tâche",
      paragraphs: [
        "L’audit statique du tableau 1 (p. 4) examine les instructions et schémas d’outils chargés par défaut. Codex CLI présente un préfixe statique d’environ 15,1K tokens et 23 outils, Gemini CLI environ 9,5K et 16 outils, Claude Code environ 8,5K et 22 outils, et DeepSeek Harness environ 6,5K et 34 outils. Tous appliquent par défaut une compaction automatique à seuil fixe (autour de 80 à 90 % de la fenêtre).",
        "Les auteurs montrent dans leurs études de cas (p. 23) que ces choix ancrent les modèles frontières dans des espaces d’actions trop étroits : une vingtaine d’outils GUI pousse vers des centaines de clics pixel par pixel là où bash autorise un script ciblé ; un timeout fixe de 30 s (mini-swe-agent) interrompt 38 des 63 tâches de Terminal-Bench 4.",
      ],
      source: audit,
    },
    {
      title: "La règle unique de Freehand : un shell, sa mémoire et un compteur",
      paragraphs: [
        "Freehand réduit le préfixe statique à environ 0,35K tokens (~200 mots) sans aucune règle de workflow (A1), ne fournit qu’un seul outil bash dont le modèle choisit le timeout à chaque appel (A2), et écrit la conversation dans transcript.json au format natif de l’API (A3). Si une édition produit un JSON rejeté par l’API, le runtime restaure transcript.last_good.json et renvoie l’erreur.",
        "Après chaque tour, une ligne de compteur indique l’indice de tour, la taille du contexte, les tokens (avec la part en cache), le coût estimé et le temps écoulé. Sur les tâches courtes d’AutomationBench, le modèle laisse transcript.json intact dans 99,8 % des cas (tableau 8, p. 23) ; sur OSWorld 2.1 (GUI), il l’édite dans 77,8 % à 91,7 % des tâches pour insérer puis purger des captures d’écran recadrées.",
      ],
      source: design,
    },
    {
      title: "Pourquoi le résultat s’inverse selon le niveau du modèle",
      paragraphs: [
        "Sur les mêmes 63 tâches de Terminal-Bench 4 (5 essais par modèle), les harnais éditeurs surclassent Freehand sur les trois modèles intermédiaires évalués : DeepSeek V4.1 Flash gagne +5,1 points avec DeepSeek Harness (28,9 % vs 23,8 %), GPT-6 Sol gagne +5,7 points avec Codex (34,9 % vs 29,2 %) et Claude Sonnet 5.5 gagne +6,7 points avec Claude Code (41,6 % vs 34,9 %).",
        "À l’inverse, sur trois modèles frontières, Freehand passe en tête dans chaque famille : +7,6 points sur Gemini 4 Carbon (57,1 % vs 49,5 %), +2,5 points sur GPT-6-astra (57,1 % vs 54,6 %) et +7,0 points sur Claude Opus 5.5 (61,9 % vs 54,9 %). Le même DeepSeek Harness qui aide DeepSeek V4.1 Flash pénalise GPT-6-astra et Claude Opus 5.5, ce qui attribue l’inversion à la capacité du modèle plutôt qu’à un défaut isolé d’implémentation.",
      ],
      source: reversal,
    },
  ],
  diagram: {
    file: "figures/articles/article-freehand.svg",
    clickablePanels: true,
    title: "Harnais classiques contre Freehand : axes A1–A3 et inversion sur Terminal-Bench 4",
    alt: "Comparaison en haut entre harnais classiques (préfixe 8,5 à 15,1K, 16 à 34 outils, compaction 80–90 %) et Freehand (~0,35K, outil bash unique, transcript.json + compteur), et en bas résultats Terminal-Bench 4 illustrant l’inversion entre modèles intermédiaires et frontières.",
    caption: "Synthèse fidèle au tableau 1 (p. 4), au § 3 (pp. 5–6), au tableau 2 (p. 8) et à la figure 5 (p. 10) de Zeng et al. (arXiv:2612.02442v1). Tous les scores sont rapportés par les auteurs.",
    regions: [
      { label: "Harnais classiques (A1–A3)", box: [2, 12, 46, 48], explanation: "Les harnais éditeurs combinent un préfixe prescriptif (~8,5K à ~15,1K), 16 à 34 outils prédéfinis à timeouts fixes et une compaction automatique vers 80–90 % de la fenêtre." },
      { label: "Freehand (3 primitives)", box: [52, 12, 46, 48], explanation: "Freehand ramène le préfixe à ~0,35K (~200 mots), remplace la suite d’outils par un seul outil bash à timeout libre et rend transcript.json directement éditable avec un compteur de ressources." },
      { label: "Inversion béquille → cage", box: [2, 62, 96, 36], explanation: "Sur Terminal-Bench 4, les harnais éditeurs gagnent de 5,1 à 6,7 points sur les trois modèles intermédiaires (à gauche), tandis que Freehand gagne sur les 11 configurations frontières (+5,1 points macro, −49,2 % de coût agrégé, à droite)." },
    ],
    source: audit,
  },
  worked: {
    title: "Comparer l’économie de préfixe et le coût d’une édition de transcript",
    assumptions: "Exemple arithmétique construit sur 25 tours. On suppose que Codex envoie un préfixe statique de 15 100 tokens et Freehand 350 tokens, avec 1 200 tokens de sortie/observation ajoutés par tour. On compare le seul surcoût du préfixe initial au premier tour, puis l’effet d’une purge de 18 000 tokens de logs au tour 12.",
    steps: [
      { label: "Mesurer l’écart au tour 1", detail: "Avant même la première commande, le préfixe statique de Codex pèse 15 100 − 350 = 14 750 tokens de plus que Freehand. Si le cache KV est chaud ensuite, ce préfixe reste facturé en tokens cachés à chaque tour." },
      { label: "Purger 18 000 tokens au tour 12", detail: "Si un log de 18 000 tokens issu du tour 4 reste dans le contexte jusqu’au tour 25, il est relu 13 fois (234 000 tokens d’entrée cumulés, même en cache). Le supprimer dans transcript.json au tour 12 coûte un recalcul de préfixe ponctuel sur les tours 4..12 (~9 600 tokens) mais évite ces 13 relectures et garde la fenêtre sous le seuil de débordement." },
    ],
    conclusion: "Le gain réel combine un préfixe initial 43× plus court, moins de tours de polling/ancrage sur outils rigides et une purge ciblée des logs volumineux — mais toute édition précoce paie une invalidation ponctuelle du cache KV en aval.",
  },
  experiment: {
    title: "Terminal-Bench 4 (63 tâches, 5 essais) : modèles frontières et intermédiaires",
    protocol: "Tableaux 2 (p. 8) et 7 (p. 22) de Zeng et al. (arXiv:2612.02442v1). Mêmes 63 tâches système/sécurité dans des conteneurs identiques et vérificateurs officiels, 5 essais indépendants par configuration, effort de raisonnement élevé. Coûts aux tarifs catalogue unifiés (annexe C) ; DeepSeek V4.1 Flash est auto-hébergé (coût API omis).",
    columns: ["Modèle (niveau)", "Harnais éditeur", "Score éditeur (%)", "Score Freehand (%)", "Coût éditeur vs Freehand"],
    rows: [
      ["DeepSeek V4.1 Flash (interm.)", "DeepSeek Harness", "28,9", "23,8", "Auto-hébergé (24,7M vs 18,5M tok)"],
      ["GPT-6 Sol (interm.)", "Codex", "34,9", "29,2", "2,42 $ vs 0,97 $"],
      ["Claude Sonnet 5.5 (interm.)", "Claude Code", "41,6", "34,9", "1,70 $ vs 1,75 $"],
      ["Gemini 4 Carbon (frontière)", "Gemini CLI", "49,5", "57,1", "13,72 $ vs 8,76 $"],
      ["GPT-6-astra (frontière)", "Codex", "54,6", "57,1", "5,88 $ vs 3,12 $"],
      ["Claude Opus 5.5 (frontière)", "Claude Code", "54,9", "61,9", "4,91 $ vs 3,38 $"],
    ],
    interpretation: "Sur ces 63 tâches identiques, l’écart (Freehand − éditeur) est négatif pour les trois modèles intermédiaires (−5,1 à −6,7 points) et positif pour les trois modèles frontières (+2,5 à +7,6 points), avec des coûts systématiquement inférieurs pour Freehand sur les modèles frontières.",
    boundary: "Les résultats sont publiés par les auteurs et non reproduits dans ce dépôt. Les 30 essais sur modèles intermédiaires sont évalués séparément des 191 essais frontières (tableau 7). Sur certains essais Gemini CLI et ALE, les journaux de coût des harnais de référence sont incomplets (p. 25), ce qui constitue une borne inférieure sur leur coût réel. Enfin, Freehand exige un conteneur ou une VM pour fournir la frontière de sécurité que les harnais éditeurs intègrent nativement.",
    source: mainResults,
  },
  check: {
    question: "Si l’on déploie un modèle léger auto-hébergé (tel que DeepSeek V4.1 Flash sur vLLM/SGLang derrière KServe), le papier recommande-t-il de supprimer toutes les règles et outils du harnais ?",
    answer: "Non. Sur Terminal-Bench 4 (figure 5, p. 10), DeepSeek V4.1 Flash perd 5,1 points avec Freehand (23,8 %) par rapport à DeepSeek Harness (28,9 %). Les auteurs concluent explicitement que les pré-réglages du harnais restent une béquille utile pour les modèles moins capables.",
  },
}

export const cases: Record<string, CaseStudy> = {
  [article]: {
    simple: "Une même conception de harnais peut aider un modèle intermédiaire et gêner un modèle frontière. L’expérience clé du papier consiste à tester les deux niveaux sur exactement les mêmes 63 tâches.",
    real: {
      title: "Tableaux 2, 7 et 9 de Zeng et al. (2026)",
      detail: "Freehand bat chaque harnais éditeur dans les 11 configurations frontières (+5,1 points macro, −49,2 % de coût agrégé), mais cède 5,1 à 6,7 points sur les trois modèles intermédiaires de Terminal-Bench 4.",
      source: mainResults,
    },
    title: "Observer le coût des presets (A1–A3) et le basculement de capacité",
    setup: "On compare les trois axes d’un harnais minimaliste puis le profil exact des scores Terminal-Bench 4 entre modèles intermédiaires et modèles frontières.",
    states: [
      {
        label: "3 primitives Freehand",
        visual: {
          kind: "image",
          title: "Un shell, transcript.json et un compteur (~0,35K tokens de préfixe)",
          alt: "Architecture Freehand reliant le modèle à bash, transcript.json et au compteur de ressources.",
          file: "figures/ateliers/harness-freehand-0.svg",
        },
        operation: "Au lieu d’imposer un flux de travail, 20+ outils et un seuil fixe de compaction, le harnais rend la décision au modèle tout en lui affichant contexte, coût et temps.",
        result: "Sur OSWorld 2.1 (GPT-6-astra), le coût moyen rapporté tombe de 14,94 $ (Codex) à 3,96 $ (Freehand) pour un score passant de 68,3 % à 76,2 %.",
      },
      {
        label: "Basculement TB4",
        visual: {
          kind: "image",
          title: "Béquille à gauche (−5,1 à −6,7 pts), cage à droite (+2,5 à +7,6 pts)",
          alt: "Histogramme Terminal-Bench 4 opposant trois modèles intermédiaires et trois modèles frontières.",
          file: "figures/ateliers/harness-freehand-1.svg",
        },
        operation: "On garde les mêmes 63 tâches et on compare chaque modèle avec son harnais éditeur puis avec Freehand.",
        result: "La supériorité de Freehand ne tient que dans le régime frontière ; en dessous, le harnais prescriptif demeure gagnant.",
      },
    ],
    insight: "Le choix du harnais est une fonction de la capacité du modèle et du besoin d’isolation — jamais une constante figée une fois pour toutes.",
    challenge: {
      question: "Dans l’ablation du tableau 6 (p. 22) sur ALE, retirer l’auto-gestion du contexte de Freehand réduit-il fortement le score de GPT-6-astra ?",
      answer: "Non : sur Agents’ Last Exam, Freehand obtient 67,5 % (1,92 $) contre 67,7 % (2,28 $) sans auto-gestion du contexte. En revanche, rajouter le prompt et les outils de Codex ramène le score à 63,7 % et le coût à 3,23 $, ce qui isole le rôle majeur de A1 et A2 sur ce banc.",
    },
    source: edits,
  },
}

export const guides: Record<string, VisualGuide> = {
  [article]: {
    title: "Décomposer les ablations du papier Freehand (Tableau 6, p. 22)",
    source: passage(22, "annexe E, tableau 6 (ablations contrôlées sur ALE et Terminal-Bench 4 avec GPT-6-astra)."),
    steps: [
      {
        label: "Isoler l’effet de l’auto-gestion",
        visual: {
          kind: "matrix",
          title: "Ablations contrôlées sur Agents’ Last Exam (GPT-6-astra, Tableau 6 p. 22)",
          columns: ["Score (%)", "Coût ($)", "Tokens entrée (M)"],
          rows: [
            { label: "Freehand complet", cells: [{ text: "67,5", tone: "green" }, { text: "1,92", tone: "green" }, "0,59"] },
            { label: "Freehand sans auto-gestion", cells: ["67,7", "2,28", "0,92"] },
            { label: "Freehand + prompt & outils Codex", cells: [{ text: "63,7", tone: "amber" }, "3,23", "1,33"] },
            { label: "Codex complet", cells: [{ text: "63,6", tone: "amber" }, { text: "4,45", tone: "red" }, "2,70"] },
          ],
        },
        explanation: "Retirer l’auto-gestion de transcript.json augmente surtout les tokens d’entrée (0,59M → 0,92M) et le coût (1,92 $ → 2,28 $), tandis que réintroduire le prompt et les outils Codex fait chuter le score de 67,5 % à 63,7 %.",
      },
      {
        label: "Comparer avec un bash rigide",
        visual: {
          kind: "bars",
          title: "Coût moyen sur Terminal-Bench 4 avec GPT-6-astra (Tableau 2 & p. 23)",
          unit: "USD / tâche",
          max: 6.5,
          bars: [
            { label: "Codex (23 outils)", value: 5.88, tone: "amber" },
            { label: "mini-swe-agent (bash + timeout 30 s)", value: 4.21 },
            { label: "Freehand (bash + timeout libre)", value: 3.12, tone: "green" },
          ],
        },
        explanation: "Utiliser uniquement bash ne suffit pas : mini-swe-agent impose un timeout fixe de 30 s (qui coupe 38/63 tâches) et un gabarit en 6 étapes, ce qui coûte plus cher (4,21 $ vs 3,12 $) et obtient 3,5 points de moins que Freehand.",
      },
    ],
  },
}
