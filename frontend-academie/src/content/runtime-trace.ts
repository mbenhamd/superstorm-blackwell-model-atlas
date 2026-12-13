import type { Lesson } from "../types"
import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"

const id = "requete-jusqu-au-gpu"
export const traceSection = {
  lesson: id, section: "trace", title: "Simuler une requête",
  description: "Simulateur de requête. Longueur de l’entrée tokenisée, préfixe disponible sur A, têtes KV, comparaison MHA et GQA, taille des pages, placement du décodage, débit utile et transfert entre workers.",
}
const dynamo = { id: "ACA-EXEC-DYNAMO-ARCH", at: "Dynamo 1.7.1, Request Flow et Communication Planes, de la requête HTTP à la réponse" }
const transfer = { id: "ACA-EXEC-DYNAMO-PD", at: "Dynamo 1.7.1, Prefill Routing, KV Transfer et Backend-Specific Transfer Metadata" }
const distserve = { id: "AC-DISTSERVE", at: "DistServe v3, §2.1 et §2.3, temps jusqu’au premier token (TTFT), temps moyen par token de sortie après le premier (TPOT) et interférence entre phases" }
const kserve = { id: "AC-KS-CONTROL", at: "KServe Controller, réconciliation des ressources du service" }
const prefix = { id: "ACAD-VLLM-APC", at: "Automatic Prefix Caching, partage des KV d’un préfixe et effet limité à son prefill" }

export const lessons: Lesson[] = [{
  id, chapter: "plateforme", title: "Suivre une requête jusqu’au GPU",
  question: "Qui choisit le worker, qui choisit le lot et qui calcule le prochain token ?",
  definition: "Le routage choisit une instance capable de servir la requête. Dans cette instance, l’ordonnanceur de vLLM ou de SGLang décide quelles positions de quelles requêtes travailler ensemble. Le processus d’exécution prépare les tenseurs et lance les opérations du modèle. Un kernel, ou noyau, est un programme exécuté sur le GPU pour réaliser une partie de ces opérations.",
  steps: [
    { label: "Rendre le service disponible", detail: "Dans l’infrastructure de l’atlas, KServe réconcilie le service déclaré. Le contrôleur assure cette gestion même quand aucune requête de génération n’arrive. Pour déterminer le trajet réseau réel, il faut identifier les composants installés.", lesson: "kserve" },
    { label: "Choisir où envoyer le prompt", detail: "Dans une topologie équipée de NVIDIA Dynamo, le routeur peut tenir compte de la charge et des blocs de préfixe signalés par les workers. Envoyer la requête à A désigne le lieu du calcul. Les identifiants de blocs servent à retrouver les données de cache.", lesson: "dynamo-routage-kv" },
    { label: "Former le prochain pas", detail: "L’ordonnanceur connaît les requêtes admissibles de son moteur, leur progression et les ressources disponibles. Une requête admise peut encore avoir plusieurs morceaux de prompt à traiter avant son premier token de sortie.", lesson: "vllm-budget-iteration" },
    { label: "Passer des tenseurs au texte", detail: "Dans un bloc d’attention classique, des projections produisent les requêtes, clés et valeurs. Un backend exécute l’attention sur les états accessibles. Après les couches du modèle, la tête de sortie produit des logits, des scores pour les identifiants du vocabulaire. La politique de génération choisit le prochain identifiant. Le serveur peut alors transmettre le texte correspondant.", lesson: "backend-attention" },
  ],
  example: "Un prompt de 13 positions arrive sur un worker qui conserve exactement les huit premières en deux blocs complets de quatre. Il reste cinq positions à calculer au prefill. Si un autre worker doit poursuivre la génération et que son cache est vide, il lui faut aussi les KV des huit positions déjà calculées. Le simulateur permet de modifier ces deux conditions séparément.",
  caveat: "Le simulateur utilise deux architectures fictives à attention causale complète, des caches de même format sur A et B et un débit de copie imposé. Le processus qui émet le premier token, les transferts partiels et le recouvrement varient selon le connecteur et le moteur. La version installée de KServe, la présence de Dynamo et la disposition des workers dans le cluster restent à établir.",
  sources: [kserve, dynamo, transfer, prefix, distserve,
    { id: "ACA-ARCH-GQA", at: "GQA v3 · §2, partage des clés et valeurs au sein de chaque groupe de têtes de requête" },
    { id: "ATTF-PAGEDATTENTION", at: "PagedAttention v1 · §4, blocs logiques et physiques, fragmentation interne" },
    { id: "ACA-EXEC-VLLM-035-KVM", at: "vLLM v0.35.0 · KVCacheManager.get_computed_blocks, longueur maximale réutilisable et correspondance de blocs complets" },
    { id: "ACA-EXEC-VLLM-035-FI-DECODE", at: "vLLM v0.35.0 · branche FIDecode de FlashInfer, choix des buffers KV et appels decode_wrapper.run" }],
  aliases: ["NVIDIA Dynamo", "request lifecycle", "request flow", "worker", "scheduler", "runtime", "kernel", "GPU"],
  related: ["runtime", "gqa", "vllm-engine-core", "sglang-processus", "nvidia-dynamo", "dynamo-transfert-kv", "backend-attention", "profilage-gpu", "ttft"],
}]

function timeline(queueEnd: number): Visual {
  return { kind: "timeline", title: "De la réception API au premier token reçu par le client", unit: "ms", end: 54,
    lanes: [
      { label: "File du moteur", spans: [{ start: 0, end: queueEnd, label: "Attente", tone: "amber" }] },
      { label: "Calcul du prompt", spans: [{ start: queueEnd, end: 48, label: "Prefill", tone: "accent" }] },
      { label: "Envoi au client", spans: [{ start: 48, end: 54, label: "Retour", tone: "green" }] },
    ] }
}

export const cases: Record<string, CaseStudy> = { [id]: {
  title: "Deux premiers tokens à 54 ms, deux explications",
  simple: "Un chronomètre au point d’entrée indique quand le texte commence à arriver. Pour savoir où les millisecondes ont été dépensées, il faut aussi connaître le moment où le moteur a commencé à traiter la requête.",
  real: { title: "Pourquoi DistServe suit deux objectifs de latence", detail: "DistServe sépare le délai avant le premier token et la cadence des tokens suivants. Les auteurs étudient comment les requêtes en prefill et en decode se disputent les ressources. Les deux chronologies ci-dessous sont construites pour isoler un problème de diagnostic.", source: distserve },
  setup: "Scénario fictif sur une horloge commune. Le client et l’API sont colocalisés pour cet exemple, la réception démarre le chronomètre. Trois intervalles successifs, sans recouvrement, couvrent tout le trajet considéré. Le prefill inclut la production du premier identifiant.",
  states: [
    { label: "File longue", visual: timeline(30), operation: "La requête est admise à 30 ms. Le prefill se termine à 48 ms. Le client reçoit le premier token à 54 ms.", result: "30 ms d’attente, 18 ms de calcul du prompt et 6 ms de retour. Pour ce cas, examiner l’admission et la charge concurrente avant d’attribuer le délai à un noyau." },
    { label: "Prefill long", visual: timeline(4), operation: "Cette fois, l’admission a lieu à 4 ms. Les deux dernières bornes restent 48 et 54 ms.", result: "4 ms d’attente, 44 ms de prefill et 6 ms de retour. Le même total invite ici à vérifier les positions réellement calculées et la trace des opérations du worker." },
  ],
  insight: "Il manque une information au seul TTFT (time to first token) pour départager les deux cas. Un horodatage d’admission rattaché à la même requête révèle à quelle étape chercher. Sur plusieurs machines, il faut aussi connaître la synchronisation des horloges et les chevauchements.",
  challenge: { question: "Un kernel dure 4 ms dans une capture. Que manque-t-il pour lui attribuer 4 ms du délai utilisateur ?", answer: "Il faut relier son lancement au pas et à la requête considérés, puis vérifier si le travail dont dépend la réponse attend effectivement sa fin. Les requêtes d’un lot partagent le kernel, et deux streams peuvent exécuter des travaux qui se recouvrent." },
  source: distserve,
  code: { title: "Reconstituer les intervalles sur une horloge commune", language: "Python 3", snippet: [
    'for name, marks in [("A", [0, 30, 48, 54]), ("B", [0, 4, 48, 54])]:',
    '    parts = [end - start for start, end in zip(marks, marks[1:])]',
    '    print(name, parts, sum(parts))',
  ].join("\n"), expected: "A [30, 18, 6] 54\nB [4, 44, 6] 54", why: "Les trois intervalles sont adjacents dans ces données construites. Additionner des événements GPU appartenant à des streams qui se recouvrent produirait un autre indicateur." },
} }

export const guides: Record<string, VisualGuide> = { [id]: {
  title: "Suivre les données sur deux workers", source: transfer, steps: [
    { label: "Repérer les positions", visual: { kind: "tokens", title: "Un prompt de treize positions sur A", lanes: [
      { label: "Bloc 0 · présent", cells: ["1", "2", "3", "4"] }, { label: "Bloc 1 · présent", cells: ["5", "6", "7", "8"] },
      { label: "Suffixe à calculer", cells: ["9", "10", "11", "12", "13"] },
    ] }, explanation: "Les numéros du dessin sont des positions. Les hypothèses imposent que les identifiants et le contexte d’exécution des deux premiers blocs correspondent au préfixe en cache. Les cinq positions du suffixe doivent encore consulter le contexte antérieur et passer par le modèle." },
    { label: "Distinguer message et données", visual: { kind: "graph", title: "Les références de transfert et les tenseurs KV suivent des chemins différents", nodes: [
      { id: "a", label: "A · prefill", column: 0, row: 1 }, { id: "r", label: "Routeur", column: 1, row: 0 }, { id: "b", label: "B · decode", column: 2, row: 1 },
    ], edges: [{ from: "a", to: "r", label: "références" }, { from: "r", to: "b", label: "requête" }, { from: "a", to: "b", label: "KV utiles", tone: "green" }] }, explanation: "Dans le trajet Dynamo illustré, le routeur transmet les métadonnées nécessaires au destinataire. Le connecteur coordonne la copie des KV entre les workers. Leur taille dépend des positions et du format d’état nécessaires à B. Les octets de tenseurs suivent le chemin du transfert." },
    { label: "Décoder la suite", visual: { kind: "tokens", title: "Exemple où A a choisi le premier token de sortie", lanes: [
      { label: "État initial de B", cells: ["KV du prompt · positions 1 à 13"] },
      { label: "Entrée du pas", cells: ["token de sortie 1 · position 14"] },
      { label: "Fin du pas", cells: ["KV de la position 14", "logits pour le token de sortie 2"] },
    ] }, explanation: "L’exemple transmet aussi le premier identifiant de sortie à B. B utilise l’état du prompt et calcule les couches pour la nouvelle position. Les logits obtenus permettent de choisir le deuxième identifiant. Ce découpage explicite la frontière retenue par le simulateur." },
  ],
} }
