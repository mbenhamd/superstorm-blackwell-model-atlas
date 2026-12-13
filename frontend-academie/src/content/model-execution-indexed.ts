import type { ModelExecution } from "./model-execution-types"

export const indexedExecution = {
  "modele-kimi-k3": {
    question: "Pourquoi Kimi K3 conserve-t-il deux formes d’historique ?",
    prefill: "Dans les trois premières couches, KDA résume le texte dans un état récurrent. La quatrième, en attention latente (MLA), garde une représentation compacte par position. Ces mécanismes s’entrelacent sur 93 couches.",
    decode: "En lisant t₁, chacune des 69 couches KDA actualise son état. Les 24 couches MLA disposent aussi des entrées des positions précédentes. Les deux dernières couches utilisent toutes deux MLA.",
    check: "Avec un prompt deux fois plus long, la matrice récurrente finale garde ses dimensions. Compter séparément les entrées MLA qui s’ajoutent et vérifier leur format dans le moteur.",
    related: "kda",
    source: { id: "kimi-k3-CFG", at: "text_config.linear_attn_config.{kda_layers,full_attn_layers} (couches comptées dès 1), kv_lora_rank" },
  },
  "modele-kimi-k3-1-pro": {
    question: "Que choisissent l’indexeur d’attention et le routeur d’experts de Kimi K3.1 Pro ?",
    prefill: "Les 69 couches récurrentes KDA alternent avec 24 couches d’attention latente. Dans chacune de ces 24 couches, l’indexeur DSA détermine quelles positions du texte consulter.",
    decode: "Pour t₁, l’indexeur peut retenir jusqu’à 2 048 positions. Dans un bloc à experts, le routeur choisit 16 experts parmi 896 pour transformer la représentation du token. Les experts partagés s’ajoutent à ce choix.",
    check: "Observer les indices des positions lues et les identifiants des experts activés séparément. La limite de 2 048 concerne la sélection et laisse ouverte la taille de l’historique stocké.",
    related: "dsa",
    source: { id: "kimi-k3.1-pro-CFG", at: "text_config.linear_attn_config, dsa_config.{dsa_layers,index_topk}, num_experts_per_token, num_experts, num_shared_experts" },
  },
  "modele-glm-5-3": {
    question: "À quel moment GLM 5.3 recalcule-t-il les positions à lire ?",
    prefill: "Dans les 78 couches principales, 21 calculent leur propre sélection de positions et 57 réutilisent une sélection antérieure. La liste indique où lire dans l’historique.",
    decode: "Pour t₁, en comptant depuis zéro, la couche 2 sélectionne jusqu’à 2 048 positions. Les couches 3 à 5 reprennent cette liste. La couche 6 la recalcule. Le pas de quatre décrit la cadence entre couches.",
    check: "Distinguer le nombre d’appels à l’indexeur du volume des clés et valeurs (KV). Deux couches peuvent lire les mêmes positions dans des caches différents.",
    related: "cache-kv",
    source: { id: "glm-5.3-CFG", at: "num_hidden_layers, indexer_types, index_topk_freq, index_topk" },
  },
  "modele-glm-5-3-flash": {
    question: "Quelle part de l’état de GLM 5.3 Flash garde une taille fixe ?",
    prefill: "Sur 45 couches, 34 mettent à jour un état récurrent KDA. Les 11 autres conservent des représentations compactes du texte pour une attention qui sélectionne les entrées à relire.",
    decode: "Quand le moteur traite t₁, chaque matrice KDA change de contenu en gardant sa forme. Les couches d’attention enrichissent leur historique et sélectionnent les entrées utiles à ce nouveau calcul.",
    check: "Pour une séquence, si chaque élément occupe 4 octets, les seules matrices KDA représentent 34 × 64 × 128² × 4 = 136 Mio. Vérifier la précision, les états de convolution et les caches d’attention en plus.",
    related: "cache-compresse",
    source: { id: "glm-5.3-flash-CFG", at: "text_config.layer_types, linear_attn_config.{num_heads,head_dim,short_conv_kernel_size}, kv_lora_rank, index_topk" },
  },
  "modele-deepseek-v4-flash-0731": {
    question: "Comment DeepSeek V4 Flash 0731 combine-t-il détails récents et historique comprimé ?",
    prefill: "Chaque couche dispose d’une fenêtre de 128 positions. À la couche 2 (indices dès zéro), une entrée comprimée s’ajoute tous les quatre tokens. Après 2 051 tokens, on compte 512 entrées complètes.",
    decode: "La lecture de t₁ porte le total à 2 052 tokens et forme la 513ᵉ entrée. L’indexeur en retient au plus 512, en complément de la fenêtre locale. Une même zone du texte peut contribuer aux deux lectures.",
    check: "Suivre les indices de fenêtre et les indices comprimés séparément. Le calcul concerne la couche de rapport 4. Les couches de rapport 128 suivent une autre cadence.",
    related: "fenetre-glissante",
    source: { id: "deepseek-v4-flash-0731-INFER-SRC", at: "inference/model.py · Indexer.forward (end_pos // ratio), Attention.forward et get_window_topk_idxs. Paramètres dans config.json" },
  },
  "modele-deepseek-v4-1-flash-1017": {
    question: "Deux couches de DeepSeek V4.1 Flash 1017 peuvent-elles lire différemment le même cache ?",
    prefill: "Les couches 2, 8, 14 et 20 (indices dès zéro) produisent les entrées KV de l’historique partagé. Chaque couche conserve aussi sa fenêtre locale. La couche 20 prépare des blocs candidats pour les sélections suivantes.",
    decode: "Pour t₁, la couche 24 consulte les KV produits par la couche 20 et choisit ses propres indices parmi les candidats. La couche 25 reprend ensuite la sélection de la couche 24.",
    check: "Tracer trois opérations distinctes dans le moteur. Qui écrit les KV partagés, qui propose les blocs candidats et qui choisit les entrées à lire ? Les trois rôles peuvent revenir à des couches différentes.",
    related: "cache-kv",
    source: { id: "deepseek-v4.1-flash-1017-INFER-SRC", at: "inference/model.py · Indexer.forward, Attention._compress_topk_idxs et _compress_kv. Listes de couches sources dans text_config" },
  },
} satisfies Record<string, ModelExecution>
