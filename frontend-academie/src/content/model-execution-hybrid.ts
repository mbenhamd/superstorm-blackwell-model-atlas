import type { ModelExecution } from "./model-execution-types"

export const hybridExecution = {
  "modele-qwen3-8-27b": {
    question: "Quelles couches de Qwen 3.8 27B ajoutent des clés et valeurs à chaque position ?",
    prefill: "Le motif se répète 16 fois. Trois couches récurrentes GDN résument le passé dans leur état, puis une couche d’attention globale conserve les clés et valeurs (KV) de chaque token.",
    decode: "La lecture de t₁ actualise 48 états récurrents. Dans chacune des 16 couches globales, 24 têtes de requête se partagent 4 paires de têtes KV. Chaque paire sert donc à 6 têtes de requête.",
    check: "Avec 256 valeurs par tête et 2 octets par valeur en BF16, le nouveau token ajoute 16 × 2 × 4 × 256 × 2 = 65 536 octets, soit 64 Kio de KV. Comptabiliser les états GDN séparément.",
    related: "gdn",
    source: { id: "qwen3.8-27b-CFG", at: "text_config.layer_types, num_attention_heads, num_key_value_heads, head_dim" },
  },
  "modele-qwen3-8-flash-next": {
    question: "Que se passe-t-il quand Qwen 3.8 Flash Next termine un microbloc de quatre tokens ?",
    prefill: "Le modèle alterne 36 couches récurrentes GDN avec 12 couches d’attention sélective QSA. Après 2 051 tokens, l’indexeur dispose de 512 microblocs complets et le bloc en cours contient 3 tokens.",
    decode: "Avec t₁, le 513ᵉ bloc devient complet. Sur le chemin QSA décrit par SGLang, l’indexeur retient au plus 512 blocs de 4 tokens. L’attention lit ensuite les clés et valeurs des tokens sélectionnés.",
    check: "Distinguer ce que le moteur lit de ce qu’il conserve. Un bloc écarté pour t₁ peut redevenir utile au pas suivant. Vérifier la gestion du bloc incomplet et du cache sur la version déployée.",
    related: "qsa",
    source: { id: "TOPQ-SGL-BLOG", at: "Architecture et Qwen Sparse Attention · sélection des microblocs complets et traitement de la fin de séquence" },
  },
  "modele-qwen4-35b-a3b": {
    question: "Comment estimer le coût d’une position supplémentaire dans Qwen4 35B A3B ?",
    prefill: "Les 30 couches GDN mettent à jour des états récurrents. Dans les 10 couches QSA, l’indexeur classe des groupes de positions. L’attention utilise les clés et valeurs des tokens choisis.",
    decode: "Pour t₁, chacune des 10 couches QSA ajoute 2 têtes de clés et 2 de valeurs, de largeur 256. Si le moteur les stockait en BF16, cela ferait 10 × 4 × 256 × 2 = 20 480 octets, soit 20 Kio.",
    check: "Utiliser ce calcul comme référence en BF16. Pour un cache quantifié, relever le format effectif, les échelles et les pages allouées. Ajouter les états GDN et les données de l’indexeur.",
    related: "qsa",
    source: { id: "qwen4-35b-a3b-CFG", at: "text_config.layer_types, num_key_value_heads, head_dim, indexer_compress_ratio, indexer_budget" },
  },
  "modele-gemma-4-31b-it": {
    question: "Quelle position sort de la fenêtre locale de Gemma 4 31B IT quand t₁ arrive ?",
    prefill: "Numérotons le prompt de 1 à 2 048. À sa dernière position, une couche locale voit les positions 1 025 à 2 048, soit 1 024 positions en comptant la position courante. Une couche globale voit le prompt entier.",
    decode: "Quand le moteur traite t₁ à la position 2 049, la fenêtre va de 1 026 à 2 049. La position 1 025 en sort. Les couches globales peuvent encore consulter cette position ainsi que la toute première.",
    check: "Distinguer les 50 couches locales des 10 globales. La fenêtre borne les lectures directes. Vérifier séparément quand le moteur recycle réellement les emplacements du cache.",
    related: "fenetre-glissante",
    source: { id: "gemma-4-31b-it-CFG", at: "text_config.layer_types, sliding_window, num_hidden_layers" },
  },
  "modele-muse-glimmer-30b": {
    question: "Pourquoi le cache de Muse Glimmer 30B peut-il encore croître après 2 048 tokens ?",
    prefill: "Sur 52 couches, 39 utilisent une fenêtre locale de 2 048 positions et 13 lisent tout le passé. À la fin d’un prompt de 2 048 tokens, les deux chemins couvrent encore le même texte.",
    decode: "Quand t₁ entre dans une fenêtre déjà pleine, sa première position en sort. Les 13 couches globales gardent accès au début du prompt et ajoutent chacune une nouvelle paire de tenseurs K et V.",
    check: "À 2 têtes KV de largeur 128 en BF16, chaque couche globale ajoute 2 × 2 × 128 × 2 = 1 024 octets. Soit 13 Kio par token pour ces seules couches. Vérifier si le moteur recycle les pages locales.",
    related: "fenetre-glissante",
    source: { id: "muse-glimmer-30b-CFG", at: "text_config.layer_types, sliding_window, num_key_value_heads, head_dim" },
  },
  "modele-inkling-2-mini": {
    question: "Comment les 24 couches d’Inkling 2 Mini donnent-elles 48 passages de calcul ?",
    prefill: "Les couches 0 à 5 s’exécutent une fois. Le cœur, des couches 6 à 17 incluses, s’exécute trois fois avec les mêmes poids. Les couches 18 à 23 terminent le parcours. On obtient 6 + 3 × 12 + 6 = 48 passages.",
    decode: "En lisant t₁, le moteur traverse de nouveau ce parcours. Chaque passage dans le cœur reçoit le résultat du précédent. Les mêmes poids peuvent donc produire des clés et valeurs différentes à chaque passage.",
    check: "Compter 40 passages locaux et 8 globaux. Si chacun des 8 passages globaux garde ses propres KV en BF16, leur ajout par token vaut 8 × 2 × 8 × 128 × 2 = 32 768 octets, soit 32 Kio.",
    related: "cache-kv",
    source: { id: "inkling-2-mini-CFG", at: "text_config.num_hidden_layers, local_layer_ids, loop_config.{core_start,core_end,num_passes}, num_key_value_heads, head_dim" },
  },
} satisfies Record<string, ModelExecution>
