export interface LessonLabSection {
  lesson: string
  kind: "vision" | "inference" | "mechanism" | "kernel" | "flashinfer"
  section: string
  title: string
  description: string
}

export const interactiveLabSections: LessonLabSection[] = [
  { lesson: "filtre-convolutif", kind: "mechanism", section: "laboratoire", title: "Faire glisser un filtre", description: "Lire les neuf produits d’une fenêtre et leur somme." },
  { lesson: "convolution", kind: "mechanism", section: "laboratoire", title: "Faire glisser un filtre", description: "Lire les neuf produits d’une fenêtre et leur somme." },
  { lesson: "padding-image", kind: "mechanism", section: "laboratoire", title: "Faire glisser un filtre", description: "Ajouter une bordure et mesurer la nouvelle sortie." },
  { lesson: "stride", kind: "mechanism", section: "laboratoire", title: "Faire glisser un filtre", description: "Comparer les positions lues avec un pas de 1 ou 2." },
  { lesson: "softmax", kind: "mechanism", section: "laboratoire", title: "Modifier une distribution", description: "Changer la température et suivre les probabilités." },
  { lesson: "projection-affine", kind: "mechanism", section: "laboratoire", title: "Suivre une projection", description: "Voir chaque ligne de poids produire une sortie." },
  { lesson: "residuel", kind: "mechanism", section: "laboratoire", title: "Additionner le raccourci", description: "Doser la branche transformée dans une connexion résiduelle." },
  { lesson: "attention-visuelle", kind: "mechanism", section: "laboratoire", title: "Suivre une requête", description: "Sélectionner un patch et lire ses poids d’attention." },
  {
    lesson: "mae",
    kind: "vision",
    section: "laboratoire",
    title: "Comparer les cibles d’apprentissage",
    description: "Modifier le taux de masquage et compter les patches visibles et reconstruits.",
  },
  {
    lesson: "dinov2",
    kind: "vision",
    section: "laboratoire",
    title: "Comparer les cibles d’apprentissage",
    description: "Modifier la température de l’enseignant et observer la distribution des prototypes.",
  },
  {
    lesson: "dinov3",
    kind: "vision",
    section: "laboratoire",
    title: "Comparer les cibles d’apprentissage",
    description: "Inspecter la matrice Gram et la stabilité des relations entre patches.",
  },
  {
    lesson: "onnx-runtime",
    kind: "inference",
    section: "laboratoire",
    title: "Suivre les opérations sur le matériel",
    description: "Comparer la partition d’un même graphe ONNX entre fournisseurs.",
  },
  {
    lesson: "tensorrt-cuda",
    kind: "inference",
    section: "laboratoire",
    title: "Suivre les opérations sur le matériel",
    description: "Changer la taille du lot et vérifier si le profil du moteur TensorRT accepte la requête.",
  },
  {
    lesson: "onnx-intel",
    kind: "inference",
    section: "laboratoire",
    title: "Suivre les opérations sur le matériel",
    description: "Comparer CPU, GPU et NPU Intel en gardant visibles les frontières du graphe.",
  },
  {
    lesson: "architecture-sm-cu",
    kind: "kernel",
    section: "laboratoire",
    title: "Comparer banques SMEM/LDS et Warp-32 vs Wave-64",
    description: "Explorer l’impact de la largeur SIMT et du swizzling XOR sur NVIDIA Blackwell et AMD CDNA4.",
  },
  {
    lesson: "warp-vs-wavefront",
    kind: "kernel",
    section: "laboratoire",
    title: "Comparer banques SMEM/LDS et Warp-32 vs Wave-64",
    description: "Basculer entre 32 et 64 voies pour observer la profondeur de réduction, la coalescence et les conflits de banques.",
  },
  {
    lesson: "memoire-partagee-lds",
    kind: "kernel",
    section: "laboratoire",
    title: "Éliminer les conflits de banques par swizzling XOR",
    description: "Comparer accès ligne, colonne naïve et permutation XOR phys = c ^ r sur 8 groupes de banques.",
  },
  {
    lesson: "transferts-asynchrones-tma",
    kind: "kernel",
    section: "laboratoire",
    title: "Simuler le pipeline asynchrone TMA / LDS et la capacité sur puce",
    description: "Comparer 1, 2 et 3 étages en cycles et vérifier le budget SMEM (228 Kio) face à LDS CDNA4 (160 Kio) et CDNA3 (64 Kio).",
  },
  {
    lesson: "flashinfer",
    kind: "flashinfer",
    section: "laboratoire",
    title: "Explorer FlashInfer : équilibrage plan(), cascade BSR et CUDA Graph",
    description: "Manipuler le découpage Split-KV sur 4 SM, la factorisation d’un préfixe partagé en BSR et la boucle plan() CPU / run() GPU.",
  },
  {
    lesson: "backend-attention",
    kind: "flashinfer",
    section: "laboratoire",
    title: "Explorer FlashInfer : équilibrage plan(), cascade BSR et CUDA Graph",
    description: "Comparer l’attention naïve à la cascade de préfixes BSR et au patron plan() / run() utilisé par vLLM et SGLang.",
  },
  {
    lesson: "cuda-graph",
    kind: "flashinfer",
    section: "laboratoire",
    title: "Suivre plan() CPU et g.replay() dans un CUDA Graph",
    description: "Voir comment un tampon workspace fixe permet de rejouer un graphe CUDA malgré des longueurs de séquences variables.",
  },
  {
    lesson: "gemm-specialisation-warps",
    kind: "kernel",
    section: "laboratoire",
    title: "Simuler Roofline, précision et budget KV (B300 vs MI355X)",
    description: "Faire varier le lot M et la précision (BF16/FP8/FP4) sur la courbe Roofline interactive pour localiser le basculement mémoire → calcul.",
  },
  {
    lesson: "attention-decode-splitkv-mla",
    kind: "kernel",
    section: "laboratoire",
    title: "Simuler Roofline, précision et budget KV (B300 vs MI355X)",
    description: "Comparer les volumes KV et les temps de lecture HBM / NIXL entre MHA, GQA-8 et MLA sur la courbe Roofline.",
  },
  {
    lesson: "attention-eparse-materielle",
    kind: "kernel",
    section: "laboratoire",
    title: "Visualiser les trois branches NSA et le gain mémoire 8k → 64k",
    description: "Faire varier le contexte et les paramètres des trois branches (comprimée, blocs de 64, fenêtre) pour mesurer la baisse des lectures HBM.",
  },
  {
    lesson: "vattention-memoire-virtuelle",
    kind: "kernel",
    section: "laboratoire",
    title: "Comparer PagedAttention et mémoire virtuelle CUDA VMM (vAttention)",
    description: "Changer la taille de page physique (64 Kio à 2 Mio) et le lot pour visualiser la contiguïté virtuelle et la fragmentation interne.",
  },
  {
    lesson: "noyaux-moe-groupes",
    kind: "kernel",
    section: "laboratoire",
    title: "Simuler le déséquilibre MoE et le chevauchement TBO",
    description: "Observer l’effet du lot global, de la concentration sur un expert chaud et du double micro-lot (TBO) sur la chronologie calcul/réseau.",
  },
  {
    lesson: "noyaux-collectifs-chevauchement",
    kind: "kernel",
    section: "laboratoire",
    title: "Simuler le chevauchement calcul / All-to-All par double micro-lot",
    description: "Ajuster la durée réseau et le déséquilibre d’experts pour voir quand TBO masque entièrement la communication EP.",
  },
  {
    lesson: "profilage-nsight-rocprof",
    kind: "kernel",
    section: "laboratoire",
    title: "Simuler Roofline, précision et budget KV (B300 vs MI355X)",
    description: "Relier l’intensité arithmétique théorique aux plafonds SOL calcul et HBM de B300 et MI355X sur le graphe Roofline.",
  },
  {
    lesson: "llm-d",
    kind: "kernel",
    section: "laboratoire",
    title: "Simuler budget KV et durée de transfert RDMA / NIXL",
    description: "Estimer l’empreinte KV et le temps de transfert P/D sur un lien 400 Gbit/s selon MHA, GQA-8 ou MLA.",
  },
]

export function lessonLabSection(lesson: string): LessonLabSection | undefined {
  return interactiveLabSections.find((item) => item.lesson === lesson)
}
