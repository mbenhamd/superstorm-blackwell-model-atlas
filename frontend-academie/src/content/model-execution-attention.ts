import type { ModelExecution } from "./model-execution-types"

export const attentionExecution = {
  "modele-mistral-medium-3-5": {
    question: "Pourquoi Mistral Medium 3.5 stocke-t-il 8 paires de têtes KV pour 96 têtes de requête ?",
    prefill: "Chacune des 88 couches regroupe les têtes de requête par 12. Dans chaque groupe, elles consultent les mêmes clés et valeurs (KV). Le moteur peut donc garder 8 paires de vecteurs par position et par couche.",
    decode: "Quand le moteur traite t₁, il ajoute ces 8 paires et consulte le passé complet. En BF16, la nouvelle position occupe 8 × 2 × 128 × 2 = 4 096 octets par couche, soit 352 Kio pour les 88 couches.",
    check: "Relever la précision effective du cache indépendamment de celle des poids. Comparer les 352 Kio logiques aux pages réservées par le moteur en tenant compte du partage et de la répartition sur les GPU.",
    related: "taille-cache-kv",
    source: { id: "mistral-medium-3.5-CFG", at: "text_config.num_hidden_layers, num_attention_heads, num_key_value_heads, head_dim, sliding_window" },
  },
  "modele-mistral-large-4": {
    question: "Que partagent les couches 36 à 39 de Mistral Large 4 ?",
    prefill: "Deux listes décrivent l’attention. La première indique qui choisit les positions à lire. La seconde indique qui fournit les clés et valeurs (KV) de ces positions. Comptons les couches à partir de zéro.",
    decode: "Pour t₁, les couches 37 et 38 reprennent les indices choisis par la couche 36 et lisent leurs propres KV. La couche 39 refait une sélection et consulte les KV de la couche 35.",
    check: "Suivre les appels de l’indexeur et les écritures du cache séparément. Éviter un classement de positions économise du calcul. Réutiliser des KV peut aussi éviter de stocker une seconde copie.",
    related: "dsa",
    source: { id: "mistral-large-4-CFG", at: "text_config.indexer_types et kv_source_layers, entrées 35 à 39" },
  },
  "modele-mistral-small-4": {
    question: "Que contient une entrée du cache latent de Mistral Small 4 ?",
    prefill: "Dans l’attention latente (MLA), le moteur peut conserver par couche et par position un vecteur comprimé de 256 composantes et 64 composantes de clé portant l’information de position.",
    decode: "À la lecture de t₁, une nouvelle entrée s’ajoute à chaque couche. Avec cette représentation, les 36 couches ajoutent 36 × (256 + 64) = 11 520 valeurs. À 2 octets par valeur en BF16, cela donne 22,5 Kio.",
    check: "Vérifier si le moteur garde cette forme compacte ou développe les clés et valeurs par tête. La taille calculée suppose la première représentation et exclut le remplissage des pages.",
    related: "mla",
    source: { id: "mistral-small-4-CFG", at: "text_config.num_hidden_layers, kv_lora_rank et qk_rope_head_dim" },
  },
  "modele-nemotron-3-super-120b-a12b": {
    question: "Pourquoi compter seulement 8 blocs pour le cache d’attention de Nemotron 3 Super ?",
    prefill: "Sur les 88 blocs principaux, 40 blocs Mamba mettent à jour un état récurrent et 40 blocs à experts transforment la représentation des tokens. Les 8 autres blocs utilisent l’attention et conservent les clés et valeurs (KV).",
    decode: "Quand t₁ arrive, chaque bloc Mamba actualise son état. Chaque bloc d’attention ajoute 2 paires de vecteurs de largeur 128. En BF16, les KV augmentent donc de 8 × 2 × 2 × 128 × 2 = 8 192 octets, soit 8 Kio.",
    check: "Relever séparément les états Mamba et les pages KV. Le champ mamba_ssm_cache_dtype concerne les matrices récurrentes. La précision des clés et valeurs dépend du chemin d’attention retenu.",
    related: "cache-compresse",
    source: { id: "nemotron-3-super-CFG", at: "hybrid_override_pattern, num_hidden_layers, num_key_value_heads, head_dim, mamba_ssm_cache_dtype" },
  },
  "modele-nemotron-3-ultra-550b-a55b": {
    question: "Quel historique de Nemotron 3 Ultra grandit à chaque token ?",
    prefill: "La liste des 108 blocs principaux distingue 48 blocs Mamba, 48 blocs à experts et 12 blocs d’attention. Les premiers résument le passé dans des états récurrents. Les blocs d’attention conservent une entrée par position.",
    decode: "À la lecture de t₁, les 12 blocs d’attention ajoutent chacun 2 vecteurs de clés et 2 de valeurs de largeur 128. En BF16, cela représente 12 × 4 × 128 × 2 = 12 288 octets, soit 12 Kio supplémentaires.",
    check: "Pour 1 024 positions supplémentaires, compter 12 Mio de KV dans cette hypothèse. Vérifier à part le format du cache, les états Mamba et les allocations temporaires sur chaque GPU.",
    related: "cache-kv",
    source: { id: "nemotron-3-ultra-CFG", at: "layers_block_type, num_key_value_heads, head_dim et sliding_window" },
  },
  "modele-gpt-oss-120b": {
    question: "Le premier token du prompt reste-t-il visible après 128 positions dans gpt-oss-120b ?",
    prefill: "Prenons un prompt de 128 tokens. Les 18 couches locales alternent avec 18 couches globales. À la dernière position du prompt, les deux types de couches peuvent encore lire directement le premier token.",
    decode: "Le moteur traite t₁ à la position 129. Avec une fenêtre de 128 positions incluant la position courante, une couche locale lit les positions 2 à 129. La couche globale suivante peut aussi lire la position 1.",
    check: "Vérifier le masque d’attention, puis la gestion des pages. Une position peut sortir de la fenêtre locale tout en restant utile aux couches globales. Le moteur peut conserver des pages au-delà des positions lues.",
    related: "fenetre-glissante",
    source: { id: "gpt-oss-120b-CFG", at: "layer_types, num_hidden_layers et sliding_window" },
  },
} satisfies Record<string, ModelExecution>
