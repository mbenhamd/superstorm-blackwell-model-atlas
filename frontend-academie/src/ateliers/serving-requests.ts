import type { CodeSample } from "./types"

export function chatRequest(engine: "vllm" | "sglang"): CodeSample {
  const stream = engine === "sglang"
  const snippet = [
    "# Besoin de Bash, curl 7.82+ et jq. Service de chat déjà exposé par KServe.",
    "# Définir API_BASE (URL publique de base, p. ex. /v1 ou /openai/v1) et MODEL_ID (nom servi).",
    "# export API_BASE=https://modele.exemple.invalid/v1",
    "# export MODEL_ID=nom-de-modele-servi",
    "set -o pipefail",
    ': "${API_BASE:?Indiquer la base de l API}" "${MODEL_ID:?Indiquer le nom du modèle servi}"',
    "auth=()",
    'if [[ -n "${API_TOKEN:-}" ]]; then auth=(-H "Authorization: Bearer $API_TOKEN"); fi',
    "",
    'body=$(jq -n --arg m "$MODEL_ID" \'{',
    '  model: $m, messages: [{role: "user", content: "Nomme une couleur de pomme."}],',
    "  temperature: 0, max_tokens: 32, stream: " + stream,
    "}\')",
    stream
      ? 'curl -fsS -N "${auth[@]}" --json "$body" "${API_BASE%/}/chat/completions"'
      : 'curl -fsS "${auth[@]}" --json "$body" "${API_BASE%/}/chat/completions" |\n  jq \'{fin: .choices[0].finish_reason, texte: .choices[0].message.content, usage}\'',
  ].join("\n")
  return {
    title: stream ? "Voir arriver les fragments d’une réponse SGLang" : "Lire les compteurs d’une réponse vLLM",
    language: "Bash · curl et jq",
    snippet,
    expected: stream
      ? "Des lignes data: contiennent des événements du flux. Quand delta.content contient du texte, sa valeur ajoute un fragment à la réponse. Lire finish_reason dans choices pour la raison d’arrêt. La sentinelle [DONE] marque la fin du flux."
      : "Trois champs apparaissent. fin indique la raison d’arrêt, texte contient la réponse visible, usage donne les nombres de tokens d’entrée et de sortie rapportés par le moteur.",
    why: stream
      ? "L’option -N de curl désactive sa mise en tampon. Un fragment reçu peut porter un rôle, du texte ou une information de fin. Compter les lignes à l’écran ne suffit donc pas à mesurer le débit de tokens ou les réutilisations du cache."
      : "Le compteur d’entrée comprend les tokens du gabarit de dialogue que le moteur a appliqué. La limite de 32 porte sur la génération, qui peut aussi inclure des tokens de raisonnement selon le modèle. Le champ texte peut alors être vide. Une réponse complète permet de vérifier le chemin réseau et le modèle servi. Elle ne donne pas la table des pages KV de l’atelier.",
    source: stream
      ? { id: "ACA-SGLANG-CHAT", at: "SGLang 1.0.0 · Chat Completions, Usage et Streaming mode" }
      : { id: "ACA-VLLM-CHAT", at: "vLLM 0.34.0 · OpenAI-Compatible Server, Chat API" },
  }
}
