export interface LessonLabSection {
  lesson: string
  kind: "vision" | "inference" | "mechanism" | "kernel"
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
    lesson: "gemm-specialisation-warps",
    kind: "kernel",
    section: "laboratoire",
    title: "Simuler Roofline, précision et budget KV (B300 vs MI355X)",
    description: "Faire varier le lot M et la précision (BF16/FP8/FP4) pour localiser le basculement mémoire → calcul.",
  },
  {
    lesson: "attention-decode-splitkv-mla",
    kind: "kernel",
    section: "laboratoire",
    title: "Simuler Roofline, précision et budget KV (B300 vs MI355X)",
    description: "Comparer les volumes KV et les temps de lecture HBM / NIXL entre MHA, GQA-8 et MLA.",
  },
  {
    lesson: "profilage-nsight-rocprof",
    kind: "kernel",
    section: "laboratoire",
    title: "Simuler Roofline, précision et budget KV (B300 vs MI355X)",
    description: "Relier l’intensité arithmétique théorique aux plafonds SOL calcul et HBM de B300 et MI355X.",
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
