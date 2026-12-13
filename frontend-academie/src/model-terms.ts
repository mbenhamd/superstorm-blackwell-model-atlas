import { getLesson } from "./library"
import type { PaperStudy } from "./readings/types"

// Keep the labels used on the diagrams next to the corresponding notions.
// Where a notation needs more context, give its meaning in this diagram.
const terms: Record<string, { term: string; meaning?: string; lesson?: string }> = {
  kda: {
    term: "KDA · Kimi Delta Attention",
    meaning: "Pour chaque séquence, la couche incorpore le token courant dans un état de taille fixe. Une porte règle quelle fraction de l’état précédent conserver dans chaque composante.",
  },
  mla: {
    term: "MLA · attention latente",
    meaning: "Chaque position laisse dans l’historique un vecteur comprimé, appelé latent. La couche peut relire ces vecteurs pour combiner les informations des positions accessibles.",
  },
  dsa: { term: "DSA · sélection d’historique" },
  classement: {
    term: "Indexeur et sélection top-k",
    lesson: "dsa",
    meaning: "L’indexeur attribue un score aux positions admissibles. Une sélection top-k fournit à l’attention les adresses des positions les mieux classées, dans la limite de k. Les contenus à lire se trouvent dans le cache.",
  },
  "etat-recurrent": { term: "État récurrent de Mamba-2", meaning: "À chaque token, Mamba-2 met à jour un état de taille fixe. Le moteur peut conserver des copies supplémentaires pour réutiliser des préfixes." },
  "cache-kv": {
    term: "KV · clés et valeurs",
    meaning: "Une clé sert à comparer une position à la requête courante. La valeur fournit le contenu à combiner selon le poids obtenu. Le cache conserve ces informations pour les lectures suivantes.",
  },
  gqa: { term: "GQA · groupes de requêtes" },
  gdn: {
    term: "GDN · Gated DeltaNet",
    meaning: "La couche met à jour une matrice de taille fixe. Pour la clé du token courant, elle corrige l’écart entre la valeur prédite par la mémoire et la valeur à retenir.",
  },
  ffn: { term: "FFN · réseau position par position" },
  moe: { term: "MoE · mélange d’experts" },
  "expert-partage": { term: "Expert partagé" },
  "cache-compresse": { term: "Entrée KV comprimée" },
  "fenetre-locale": {
    term: "Fenêtre locale",
    lesson: "fenetre-glissante",
    meaning: "La couche lit directement les positions les plus récentes. À chaque nouveau token, le bord de la fenêtre avance et la position la plus ancienne peut en sortir.",
  },
  "fenetre-glissante": {
    term: "Fenêtre locale et attention globale",
    meaning: "Une fenêtre locale limite la lecture directe aux positions récentes. Dans une couche causale globale, une position ancienne peut rester accessible même après sa sortie de la fenêtre locale.",
  },
  ple: {
    term: "N-gramme et table PLE",
    meaning: "Un n-gramme est une suite de n tokens consécutifs. Ici, le bigramme et le trigramme qui se terminent au token courant déterminent quelles lignes de la table lexicale PLE sont lues.",
  },
  embedding: {
    term: "Vecteur d’embedding",
    meaning: "Une ligne d’une table d’embeddings contient un vecteur appris. Dans la PLE, chaque adresse désigne une ligne dont les composantes participent à la représentation lexicale du token.",
  },
  "decodage-speculatif": { term: "Modèle cible et brouillon" },
  "bf16-fp16": {
    term: "BF16 · bfloat16",
    meaning: "Le format BF16 représente chaque composante sur 16 bits, soit deux octets. Pour calculer le volume logique des clés et valeurs dans ce format, on multiplie le nombre de composantes par deux.",
  },
  nvfp4: {
    term: "NVFP4 · 4 bits à échelle par bloc de 16",
    meaning: "Format flottant E2M1 avec une échelle E4M3 par groupe de 16 valeurs (4,5 bits idéaux par élément avant échelle globale), utilisé pour les experts d’Inkling 2 Mini (couches 0–19) et le cache KV QAT de Qwen4 35B A3B.",
  },
  dspark: {
    term: "DSpark · brouillon spéculatif intégré",
    meaning: "Petit module léger branché sur plusieurs couches cibles du modèle pour proposer un bloc de tokens vérifiés en un passage cible.",
  },
  qsa: {
    term: "QSA · Qwen Sparse Attention",
    meaning: "Attention éparse sélectionnant des microblocs de 4 tokens via un indexeur comprimé (budget 512 microblocs = 2 048 tokens), tout en conservant le cache KV complet.",
  },
}

const byModel: Record<string, string[]> = {
  "modele-kimi-k3": ["kda", "mla"],
  "modele-kimi-k3-1-pro": ["dsa", "mla"],
  "modele-glm-5-3": ["dsa", "ffn", "moe"],
  "modele-glm-5-3-flash": ["mla", "kda", "moe", "expert-partage"],
  "modele-deepseek-v4-flash-0731": ["cache-compresse", "classement", "fenetre-locale"],
  "modele-deepseek-v4-1-flash-1017": ["cache-kv", "classement"],
  "modele-qwen3-8-27b": ["gdn", "gqa", "cache-kv"],
  "modele-qwen3-8-flash-next": ["ple", "embedding"],
  "modele-gemma-4-31b-it": ["fenetre-glissante", "cache-kv", "decodage-speculatif"],
  "modele-muse-glimmer-30b": ["fenetre-glissante", "cache-kv", "bf16-fp16"],
  "modele-mistral-medium-3-5": ["gqa", "cache-kv", "bf16-fp16"],
  "modele-mistral-large-4": ["classement", "cache-kv", "mla"],
  "modele-inkling-2-mini": ["fenetre-glissante", "moe", "nvfp4", "dspark"],
  "modele-qwen4-35b-a3b": ["gdn", "qsa", "ple", "nvfp4"],
  "modele-gpt-oss-120b": ["fenetre-glissante", "gqa", "moe"],
  "modele-mistral-small-4": ["mla", "moe", "expert-partage"],
  "modele-nemotron-3-super-120b-a12b": ["etat-recurrent", "moe", "gqa"],
  "modele-nemotron-3-ultra-550b-a55b": ["etat-recurrent", "moe", "gqa"],
}

export function termsForModel(id: string): PaperStudy["vocabulary"] {
  return byModel[id].map(key => {
    const { term, meaning, lesson = key } = terms[key]
    return { term, lesson, meaning: meaning ?? getLesson(lesson)!.definition }
  })
}
