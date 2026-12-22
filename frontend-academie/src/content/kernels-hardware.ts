import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"
import type { Citation, Lesson, Purpose } from "../types"
import { bars, cell, lanes, matrix, python, ref } from "../ateliers/hardware-visuals"

const cudaProg = ref("KRN-CUDA-PROG-GUIDE", "Guide CUDA C++, architecture SM, mémoire partagée, TMEM et barrières asynchrones.")
const hopper = ref("KRN-CUDA-HOPPER-TUNING", "NVIDIA Hopper Tuning Guide, mémoire partagée 228 Kio, TMA, WGMMA et clusters.")
const ptx94 = ref("FP8H-PTX94", "PTX ISA 9.4, instructions tcgen05.mma, règles cibles sm_103a et priorités d’éviction.")
const fa4 = ref("ATTF-FA4-PAPER", "FlashAttention-4, arXiv:2603.05451v1, §2.2 p. 4 débit EXP2 B200 vs B300 et §3.1 TMEM.")
const cdna4 = ref("KRN-AMD-CDNA4-ARCH", "AMD Instinct MI350 (CDNA4 / gfx950), 8 XCD, 256 CU, 160 Kio LDS (64 banques = 256 o/cycle), MFMA MXFP4 et 2 IOD.")
const hipPort = ref("KRN-AMD-HIP-PROG", "AMD HIP Porting Guide, wavefront de 64 fils, masques 64 bits, LDS et portage CUDA.")
const aiter = ref("KRN-AMD-AITER-REL", "AMD AITER v0.1.32, roues précompilées GPU_ARCHS=gfx942;gfx950.")
const nvcc = ref("RR-HK-CUDA13-NVCC", "NVIDIA nvcc CUDA 13, cibles sm_103, sm_103a et sm_103f.")
const bwCompat = ref("RR-HK-BLACKWELL-COMPAT", "Blackwell Compatibility Guide, compatibilité binaire des cibles a et f.")
const cutlassRel = ref("KRN-CUTLASS-REL", "NVIDIA CUTLASS 4.9.0, CuTe, CuTe-DSL et noyaux Blackwell tcgen05/TMEM.")

const bankGrid = (swizzled: boolean): Visual =>
  matrix(
    swizzled ? "Swizzling XOR (phys = col ^ ligne) · lecture colonne 0" : "Stockage naïf par ligne · lecture colonne 0",
    ["BG 0", "BG 1", "BG 2", "BG 3"],
    swizzled
      ? ["r = 0", cell("c0", "green"), "c1", "c2", "c3"]
      : ["r = 0", cell("c0", "red"), "c1", "c2", "c3"],
    swizzled
      ? ["r = 1", "c1", cell("c0", "green"), "c3", "c2"]
      : ["r = 1", cell("c0", "red"), "c1", "c2", "c3"],
    swizzled
      ? ["r = 2", "c2", "c3", cell("c0", "green"), "c1"]
      : ["r = 2", cell("c0", "red"), "c1", "c2", "c3"],
    swizzled
      ? ["r = 3", "c3", "c2", "c1", cell("c0", "green")]
      : ["r = 3", cell("c0", "red"), "c1", "c2", "c3"],
  )

export const lessons: Lesson[] = [
  {
    id: "architecture-sm-cu",
    chapter: "materiel",
    title: "SM NVIDIA (Blackwell) vs Compute Unit & XCD AMD (CDNA4)",
    question: "Pourquoi deux GPU à 288 Go de HBM3e et 8 To/s ordonnancent-ils le même calcul différemment ?",
    definition: "Sur un GPU NVIDIA Blackwell (B300, SM103), l’unité de calcul est le Streaming Multiprocessor (SM), découpé en quatre sous-partitions qui ordonnancent des warps de 32 fils et alimentent un Tensor Core de 5ᵉ génération (`tcgen05.mma`) adossé à 256 Kio de mémoire dédiée TMEM. Sur une AMD Instinct MI355X (CDNA4, `gfx950`), le calcul est réparti en huit puces XCD totalisant 256 Compute Units (CU) qui exécutent des wavefronts de 64 fils sur des pipelines scalaires (SALU), vectoriels (VALU) et quatre Matrix Cores (`MFMA`) par CU, reliés à deux puces d’E/S (IOD).",
    steps: [
      { label: "Comparer les unités", detail: "Blackwell réunit registres généraux, mémoire partagée (jusqu’à 228 Kio/SM, 227 Kio/bloc max) et 256 Kio de TMEM dans chaque SM. CDNA4 associe 32 CU actifs par XCD, 160 Kio de LDS par CU (64 banques, 256 o/cycle) et des registres séparés SGPR (scalaires), VGPR (vectoriels) et AGPR (accumulateurs matriciels, pool unifié 512 Kio/CU).", lesson: "hierarchie-cuda" },
      { label: "Identifier l’unité matricielle", detail: "Sur B300, un seul fil peut soumettre `tcgen05.mma` pour un bloc ou une paire coopérative de 2 SM en NVFP4/FP8 (mais `sm_103a` omet `tcgen05.mma.kind::i8`). Sur MI355X, chaque wavefront de 64 fils exécute des instructions `MFMA` natives en BF16, OCP FP8, MXFP6, MXFP4 et INT8.", lesson: "gemm-quantifie" },
      { label: "Repérer les asymétries matérielles", detail: "B300 double le débit exponentiel matériel `MUFU.EX2` à 32 opérations/cycle/SM contre 16 sur B200. Sur MI355X, les 8 XCD imposent une localité L2 par chiplet et autorisent le partitionnement SPX/NPS1 (1 × 288 Go), DPX/NPS2 (2 × 144 Go), QPX/NPS2 ou CPX/NPS2." },
    ],
    example: "Sur MI355X, 256 CU répartis en 8 XCD signifient 32 CU par XCD. Lancer un noyau avec 32 groupes de travail non permutés peut concentrer la charge sur un seul XCD ou disperser la réutilisation L2 entre puces, alors que la même carte offre 288 Go et 8 To/s nominaux comme le B300.",
    caveat: "Les débits de crête publiés (ex. 5 PFLOPS FP8 dense sur B300/MI355X ou 10,1 PFLOPS MXFP4 sur MI355X) supposent la précision native correspondante, des formes compatibles et l’absence de limitation mémoire ou réseau. Ils ne classent pas un service KServe sans mesure.",
    aliases: ["SM103", "gfx950", "CDNA4", "XCD", "Compute Unit", "TMEM", "tcgen05", "MFMA", "SPX", "DPX"],
    related: ["warp-vs-wavefront", "memoire-partagee-lds", "hierarchie-cuda", "hbm"],
    figures: [
      {
        file: "figures/noyaux-pile-cuda-rocm.svg",
        alt: "Comparaison en sept couches entre NVIDIA Blackwell B300 SM103 et AMD Instinct MI355X CDNA4 gfx950, du silicium jusqu’à KServe et au profilage.",
        caption: "Carte de correspondance en sept couches entre CUDA (Blackwell SM103) et ROCm (CDNA4 gfx950) : exécution matérielle, mémoire sur puce, compilation, bibliothèques de noyaux (FlashInfer/CUTLASS vs AITER/CK), collectives, KServe/llm-d et profilage.",
        credit: "Schéma original de l’Académie, d’après les spécifications publiques NVIDIA Blackwell Ultra, AMD CDNA4 (gfx950), vLLM v0.35.0 et SGLang v1.0.0.",
      },
    ],
    sources: [cudaProg, ptx94, fa4, cdna4],
  },
  {
    id: "warp-vs-wavefront",
    chapter: "materiel",
    title: "Warp de 32 fils vs Wavefront de 64 fils",
    question: "Que casse une hypothèse cachée de 32 fils lorsqu’un noyau CUDA passe sur un GPU AMD CDNA ?",
    definition: "En exécution SIMT, un groupe fixe de fils partage le même compteur d’instructions. Ce groupe compte 32 fils (warp) sur les GPU NVIDIA et 64 fils (wavefront `wave64`) sur les GPU AMD CDNA3/CDNA4. Cette largeur gouverne la divergence de branchement, la profondeur des réductions par registres, la taille des masques binaires et la largeur d’une transaction mémoire coalescée.",
    steps: [
      { label: "Compter les étapes de réduction", detail: "Une réduction papillon (`__shfl_xor`) sur 32 fils demande log₂(32) = 5 échanges (pas 16, 8, 4, 2, 1). Sur un wavefront de 64 fils, il faut 6 échanges (pas 32, 16, 8, 4, 2, 1) ; oublier le pas 32 laisse deux demi-sommes séparées." },
      { label: "Vérifier les masques de vote", detail: "Sur CUDA, `__ballot_sync` renvoie un masque de 32 bits (`uint32_t`). Sur ROCm CDNA (ROCm 6.2+), passer `0xffffffff` masque explicitement les voies 32 à 63 et `__ballot` renvoie 64 bits (`uint64_t`) : utiliser `~0ULL` et un type 64 bits." },
      { label: "Mesurer la coalescence", detail: "Une lecture contiguë de flottants 32 bits demande 32 × 4 = 128 octets par warp CUDA, contre 64 × 4 = 256 octets par wavefront CDNA. Sur les lignes L1D/L2 de 128 octets d’AMD CDNA, un accès stridé en BF16 amplifie le gaspillage jusqu’à 64×." },
    ],
    example: "Pour une tête d’attention de largeur 32, un warp CUDA remplit 100 % de ses 32 voies. Sur un wavefront AMD de 64 fils, si une ligne est confiée à un wavefront entier, 32 voies sur 64 (50 %) restent masquées à moins de regrouper deux lignes par wavefront.",
    caveat: "Les GPU AMD RDNA (grand public/station de travail) emploient `wave32`, tandis que les accélérateurs datacenter CDNA3/CDNA4 (`gfx942`/`gfx950`) exécutent `wave64`. Ne jamais coder en dur `32` ou `64` : utiliser `warpSize` ou `__AMDGCN_WAVEFRONT_SIZE`.",
    aliases: ["warp32", "wave64", "wavefront", "divergence", "shfl_xor", "ballot", "coalescence", "HIP"],
    related: ["architecture-sm-cu", "hierarchie-cuda", "pile-rocm-hip-aiter-ck"],
    sources: [hipPort, cudaProg, cdna4],
  },
  {
    id: "memoire-partagee-lds",
    chapter: "materiel",
    title: "Mémoire partagée / LDS, conflits de banques et swizzling XOR",
    question: "Pourquoi lire une colonne dans la mémoire locale sur puce peut-il être 32 fois plus lent que lire une ligne ?",
    definition: "La mémoire partagée NVIDIA (SMEM, jusqu’à 228 Kio/SM, 32 banques de 4 octets = 128 o/cycle) et le Local Data Share AMD (LDS : 64 Kio/CU et 32 banques sur CDNA3 `gfx942`, mais **160 Kio/CU et 64 banques = 256 o/cycle** sur CDNA4 `gfx950`) sérialisent tout accès simultané de plusieurs fils visant des adresses distinctes dans la même banque : c’est un conflit de banques. Le swizzling XOR permute l’indice de colonne par un OU exclusif avec l’indice de ligne pour supprimer ces conflits sans perdre d’espace.",
    steps: [
      { label: "Calculer la banque", detail: "Pour une adresse en octets `addr`, le numéro de banque vaut `(addr / 4) mod 32` sur NVIDIA SMEM et AMD CDNA3, mais `(addr / 4) mod 64` sur AMD CDNA4 (`gfx950`). Une lecture contiguë touche alors toutes les banques en parallèle en un seul cycle." },
      { label: "Provoquer le conflit", detail: "Sur une architecture 32 banques, le pas d’une matrice `float tile[32][32]` vaut 128 octets = 32 banques : lire la colonne 0 envoie les 32 fils dans la banque 0 (conflit à 32 voies). Sur CDNA4 (64 banques), le même repliement survient sur un pas multiple de 256 octets." },
      { label: "Appliquer le swizzling XOR", detail: "En rangeant le bloc logique `c` de la ligne `r` à la position physique `c ^ r`, une ligne reste une bijection sur toutes les banques et une colonne parcourt des banques toutes distinctes, sans aucun octet de remplissage (padding) et en préservant l’alignement 128 bits pour TMA et `buffer_load_lds`." },
    ],
    example: "Sur 4 groupes de banques (0 à 3), stocker `c` en `c ^ r` place `c0` dans les groupes 0, 1, 2 et 3 pour les lignes 0 à 3. La lecture de la colonne 0 passe de 4 cycles sérialisés à 1 seul cycle.",
    caveat: "Lire exactement la même adresse depuis plusieurs fils déclenche une diffusion matérielle (broadcast) sans conflit. Sur AMD CDNA4 (`gfx950`), les 160 Kio et 64 banques doublent la bande passante LDS (256 o/cycle) et modifient la géométrie optimale de swizzle par rapport à CDNA3 ou CUDA.",
    aliases: ["shared memory", "SMEM", "LDS", "bank conflict", "conflit de banques", "XOR swizzle", "CuTe Swizzle"],
    related: ["architecture-sm-cu", "transferts-asynchrones-tma", "gemm-specialisation-warps"],
    sources: [cudaProg, hopper, cdna4, hipPort],
  },
  {
    id: "registres-occupation-spill",
    chapter: "materiel",
    title: "Registres, occupation et register spilling",
    question: "Pourquoi augmenter le nombre de registres par fil peut-il diviser la vitesse d’un noyau par trois ?",
    definition: "Les registres constituent la mémoire la plus rapide du GPU, privée à chaque fil (banc de registres RF sur NVIDIA ; VGPR, SGPR et AGPR sur AMD). L’occupation mesure la fraction de warps ou de wavefronts actifs sur un SM ou un CU par rapport au plafond matériel. Si un noyau dépasse son budget de registres par fil, le compilateur déverse des variables en mémoire locale (CUDA) ou scratch (ROCm), qui transite par les caches et la HBM : c’est le register spilling.",
    steps: [
      { label: "Calculer le plafond d’occupation", detail: "Sur un banc de 65 536 registres de 32 bits par SM (alloués par granularité de warp, avec arrondi matériel au multiple supérieur), un noyau consommant 128 registres/fil ne peut héberger au maximum que 65 536 / 128 = 512 fils actifs (16 warps), même si le matériel supporte 2 048 fils." },
      { label: "Distinguer faible occupation et débordement", detail: "Une occupation de 25 à 50 % peut rester très rapide sur un GEMM Tensor Core si le pipeline asynchrone cache la latence. En revanche, dépasser 255 registres/fil (CUDA) ou le plafond VGPR (ROCm) provoque des lectures/écritures locales très coûteuses." },
      { label: "Exploiter TMEM et __launch_bounds__", detail: "Sur Blackwell, les 256 Kio de TMEM sortent les accumulateurs MMA du banc de registres général. Attention au portage : sur CUDA le 2ᵉ argument de `__launch_bounds__` vaut `MIN_BLOCKS_PER_SM`, tandis que sur HIP il vaut `MIN_WARPS_PER_EXECUTION_UNIT` (et `hipcc` ne prend pas en charge `--maxrregcount`)." },
    ],
    example: "Passer de 64 à 128 registres/fil sur un SM de 65 536 registres divise les fils résidents par deux (1 024 → 512). Si le noyau reste à 240 registres sans déborder, il tient en registre ; à 270 variables simultanées, le compilateur écrit les 15 variables excédentaires en mémoire locale à chaque tour de boucle.",
    caveat: "Réduire artificiellement `--maxrregcount` pour forcer 100 % d’occupation est souvent contre-productif : le compilateur élimine les registres en introduisant du spilling. Toujours contrôler les compteurs `local_op` (`ncu`) ou `SCRATCH` (`rocprof-compute`).",
    aliases: ["VGPR", "SGPR", "AGPR", "register spilling", "occupancy", "occupation", "launch_bounds", "TMEM"],
    related: ["architecture-sm-cu", "chaine-compilation-ptx-amdgcn", "profilage-nsight-rocprof"],
    sources: [cudaProg, cdna4, fa4, hipPort],
  },
  {
    id: "transferts-asynchrones-tma",
    chapter: "materiel",
    title: "Transferts asynchrones : TMA & mbarrier vs buffer_load_lds & s_waitcnt",
    question: "Comment charger la prochaine tuile depuis la HBM sans bloquer le calcul ni consommer de registres ?",
    definition: "Pour éviter que les unités matricielles attendent la HBM (400–600 cycles), les GPU modernes dissocient le transfert de données du calcul grâce à des moteurs de copie asynchrone vers la mémoire locale. NVIDIA utilise le Tensor Memory Accelerator (TMA) coordonné par des barrières `mbarrier` ; AMD CDNA utilise des chargements directs vers LDS (`buffer_load_lds`) synchronisés par des compteurs matériels `s_waitcnt`.",
    steps: [
      { label: "Contourner les registres", detail: "Une copie classique lit HBM → registres → SMEM/LDS, mobilisant des dizaines de registres par fil. TMA (CUDA) et `buffer_load_lds` (ROCm) déposent directement la tuile en mémoire partagée/LDS sans passer par les registres vectoriels." },
      { label: "Superposer les étages", detail: "Un tampon circulaire de 2 à 4 étages en SMEM/LDS permet de calculer la tuile k sur les Tensor/Matrix Cores pendant que la tuile k + 1 arrive depuis la HBM3e." },
      { label: "Synchroniser finement", detail: "Sur Hopper/Blackwell, un fil producteur arme `mbarrier.arrive.expect_tx` et le matériel valide l’arrivée des octets TMA. Sur CDNA4, `s_waitcnt vmcnt(1)` attend seulement la plus ancienne opération en vol tout en laissant les suivantes progresser." },
    ],
    example: "Si charger une tuile prend 400 cycles et la calculer prend 400 cycles, une boucle séquentielle coûte 800 cycles par itération. Avec un double tampon asynchrone (2 étages), le régime permanent tombe à 400 cycles — un facteur 2× sur le temps de boucle.",
    caveat: "Multiplier les étages (ex. `num_stages = 4` en Triton) consomme proportionnellement plus de SMEM/LDS. Un réglage optimal sur B300 (228 Kio SMEM) peut déborder des 160 Kio LDS d’une MI355X ou des 64 Kio d’une MI300X.",
    aliases: ["TMA", "Tensor Memory Accelerator", "mbarrier", "cp.async", "buffer_load_lds", "s_waitcnt", "double buffering", "pipelining"],
    related: ["memoire-partagee-lds", "gemm-specialisation-warps", "architecture-sm-cu"],
    figures: [
      {
        file: "figures/noyaux-memoire-tma-lds.svg",
        alt: "Trajet asynchrone HBM vers mémoire locale et unités matricielles sur NVIDIA Blackwell (TMA, SMEM, tcgen05, TMEM) face à AMD CDNA4 (buffer_load_lds, LDS 160 Kio 64 banques, MFMA, AGPR).",
        caption: "Comparaison des pipelines asynchrones sur puce : TMA + mbarrier + 256 Kio TMEM sur Blackwell contre buffer_load_lds + s_waitcnt + 160 Kio LDS (64 banques) et AGPR sur AMD CDNA4 (gfx950).",
        credit: "Schéma original de l’Académie, d’après NVIDIA Hopper/Blackwell Guides, PTX ISA 9.4 et AMD CDNA4 Architecture Reference.",
      },
    ],
    sources: [hopper, cudaProg, ptx94, cdna4],
  },
  {
    id: "chaine-compilation-ptx-amdgcn",
    chapter: "materiel",
    title: "Chaîne de compilation : PTX/SASS vs LLVM/AMDGCN",
    question: "Pourquoi un conteneur compilé pour B200 (sm_100a) ou MI300X (gfx942) peut-il échouer ou ralentir sur B300 ou MI355X ?",
    definition: "Le code GPU suit deux chaînes d’abaissement distinctes. Sur NVIDIA, `nvcc`/NVRTC produit du PTX (assembleur virtuel), que `ptxas` traduit en code machine SASS (`cubin`) embarqué dans un fatbin. Sur AMD ROCm, `hipcc` (AMD Clang) abaisse le code en LLVM IR puis en code machine AMDGCN (`HSACO`) pour chaque architecture explicite (`gfx942`, `gfx950`).",
    steps: [
      { label: "Distinguer les suffixes CUDA", detail: "`sm_103` est la cible générique. `sm_103a` débloque les instructions Tensor Core spécifiques mais n’offre aucune compatibilité ascendante (un binaire `sm_100a` ne tourne pas sur B300). `sm_100f` couvre la famille `10.0 → 10.3+`, tandis que `sm_103f` cible uniquement `10.3+`." },
      { label: "Vérifier les cibles ROCm", detail: "ROCm ne dispose pas d’un PTX portable compilé à la volée par le pilote : les roues précompilées doivent embarquer le code objet exact, par exemple `GPU_ARCHS=gfx942;gfx950` dans AITER v0.1.32, avec le bon mode `xnack`/`sramecc`." },
      { label: "Inspecter le binaire du conteneur", detail: "Avant un déploiement KServe, contrôler les architectures réellement compilées dans les `.so` avec `cuobjdump --list-elf` (NVIDIA) ou `llvm-objdump --offloading` (AMD) et vérifier la persistance des caches JIT (Triton, FlashInfer, AITER)." },
    ],
    example: "Dans FlashAttention-4 (tableau 4, p. 14), remplacer les gabarits C++ de FA3 par CuTe-DSL JIT en Python réduit la compilation d’un noyau de 55 s à 2,5 s en passe avant (22×) et de 45 s à 1,4 s en passe arrière (32×) — à condition de mettre en cache le résultat JIT.",
    caveat: "Un conteneur démarrant sans erreur sur B300 peut exécuter un noyau générique ou un chemin de repli si les cubins `sm_103a` manquent. De même sur MI355X sans cible `gfx950`, l’exécution échoue ou retombe sur Triton.",
    aliases: ["PTX", "SASS", "cubin", "HSACO", "AMDGCN", "sm_103a", "sm_103f", "gfx950", "cuobjdump", "llvm-objdump"],
    related: ["compilation-pytorch-triton", "pile-rocm-hip-aiter-ck", "openshift-noyaux-gpu"],
    sources: [nvcc, bwCompat, aiter, fa4, cutlassRel],
  },
]

export const purposes: Record<string, Purpose> = {
  "architecture-sm-cu": {
    why: "Deux accélérateurs dotés de la même capacité HBM3e et de la même bande passante de 8 To/s n’exécutent pas les mêmes tuiles ni les mêmes formats matériels. Relier SM/TMEM et XCD/CU/LDS évite de transposer aveuglément une recette CUDA sur ROCm.",
    use: "Pour décider s’il faut conserver une réplique TP1 en NVFP4 sur B300 ou en MXFP4 sur MI355X, vérifier d’abord quelles unités matricielles (`tcgen05` vs `MFMA`) et quelle mémoire locale (228 Kio SMEM + 256 Kio TMEM vs 160 Kio LDS) portent le calcul.",
    source: "KRN-AMD-CDNA4-ARCH",
  },
  "warp-vs-wavefront": {
    why: "Un noyau qui fonctionne parfaitement sur 32 fils peut produire des résultats faux sans planter sur 64 fils. Connaître la largeur SIMT permet de repérer immédiatement les masques tronqués et les réductions incomplètes lors d’un portage CUDA vers HIP.",
    use: "Avant de porter un noyau RMSNorm ou Top-K vers MI355X, inspecter chaque `__ballot`, chaque boucle de shuffle et chaque test de bordure de tête pour vérifier qu’il s’adapte à 64 voies.",
    source: "KRN-AMD-HIP-PROG",
  },
  "memoire-partagee-lds": {
    why: "Même lorsque toutes les données tiennent sur la puce, un mauvais agencement en mémoire partagée ou en LDS divise le débit local par le nombre de voies en conflit. Le swizzling XOR élimine ce goulot sans gaspiller de capacité.",
    use: "Pour diagnostiquer une attention ou un GEMM lent malgré une faible pression HBM, vérifier les compteurs de conflits de banques et contrôler si la tuile utilise un agencement permuté par XOR.",
    source: "KRN-CUDA-PROG-GUIDE",
  },
  "registres-occupation-spill": {
    why: "Le compilateur résout un manque de registres en déversant discrètement des variables en mémoire locale ou scratch, transformant un noyau calculatoire en trafic mémoire caché.",
    use: "Lorsqu’un noyau Triton ou CUDA ralentit brutalement après l’ajout d’une fusion, comparer son nombre de registres et ses accès locaux (`local_op` / `SCRATCH`) avant de toucher au pavage.",
    source: "KRN-CUDA-PROG-GUIDE",
  },
  "transferts-asynchrones-tma": {
    why: "Une unité matricielle à 5 PFLOPS reste sous-utilisée si elle attend 500 cycles à chaque lecture HBM. Les copies asynchrones directes vers SMEM ou LDS permettent de masquer ces trajets derrière le calcul courant.",
    use: "Pour choisir le nombre d’étages de pipeline d’un noyau GEMM, équilibrer la latence HBM à masquer contre la capacité locale disponible (228 Kio SMEM sur Blackwell contre 160 Kio LDS sur CDNA4).",
    source: "KRN-CUDA-HOPPER-TUNING",
  },
  "chaine-compilation-ptx-amdgcn": {
    why: "Un modèle servi sur une carte récente ne profite de ses instructions dédiées que si l’image contient le binaire ou le cache JIT exact de cette architecture.",
    use: "Avant d’évaluer un conteneur vLLM ou SGLang sous KServe sur B300 ou MI355X, contrôler la présence des cibles `sm_103a`/`sm_103f` ou `gfx950` dans les bibliothèques embarquées.",
    source: "RR-HK-CUDA13-NVCC",
  },
}

export const cases: Record<string, CaseStudy> = {
  "architecture-sm-cu": {
    title: "Répartir 1 024 tuiles sur B300 vs MI355X (8 XCD × 32 CU)",
    simple: "À bande passante HBM égale (8 To/s), le nombre d’unités de calcul et leur découpage en chiplets changent le nombre de vagues nécessaires pour couvrir la puce.",
    real: { title: "MI355X (256 CU) et B300 (SM103) sur des formats 4 bits distincts", detail: "La fiche AMD MI355X publie 256 CU répartis en 8 XCD avec 160 Kio de LDS (64 banques) par CU et 10,1 PFLOPS MXFP4 denses. Sur B300 SM103, NVIDIA associe `tcgen05` NVFP4 (13,5 PF HGX / 15,0 PF puce), 256 Kio de TMEM et 32 EXP2/cycle/SM.", source: cdna4 },
    setup: "Un GEMM de décodage produit 1 024 tuiles de sortie. On compare une exécution sur une puce à 256 CU (MI355X) avec 1 ou 2 groupes résidents par CU, en vérifiant aussi la répartition entre les 8 XCD.",
    states: [
      { label: "1 groupe / CU (4 vagues)", visual: matrix("MI355X · 256 CU (8 XCD × 32 CU) · 1 024 tuiles", ["Vague", "Tuiles / XCD", "Total actif"], ["Vagues 1 à 4", "4 vagues pleines", "32 / XCD / vague (128 total)", cell("256 / 256 (100 %)", "green")], ["Reste final", "0 tuile", "0", "0 % perte de queue"]), operation: "1 024 est un multiple exact de 256. Chaque XCD exécute 32 tuiles par vague (128 tuiles au total en quatre vagues complètes), sans effet de queue.", result: "Couverture matérielle uniforme. Reste à ordonner les tuiles par XCD pour réutiliser le cache L2 local." },
      { label: "300 tuiles (effet de queue)", visual: matrix("MI355X · 256 CU · 300 tuiles (petit lot)", ["Vague", "CU actifs", "Occupation de vague"], ["Vague 1", "256 tuiles", "256 / 256", cell("100 %", "green")], ["Vague 2", "44 tuiles", "44 / 256", cell("17,2 %", "amber")]), operation: "Avec 300 tuiles, la première vague sature les 256 CU mais la seconde n’en occupe que 44. Si chaque vague dure 10 µs, le noyau prend 20 µs pour 1,17 vague de travail utile.", result: "L’effet de queue (wave quantization) gaspille 82,8 % de la seconde vague. Stream-K ou Split-K permet de répartir les 300 tuiles plus uniformément." },
    ],
    insight: "Un nombre de tuiles légèrement supérieur au nombre de SM ou de CU crée une seconde vague presque vide. C’est pourquoi les bibliothèques modernes utilisent des noyaux persistants ou Stream-K.",
    challenge: { question: "Pourquoi une partition DPX/NPS2 sur MI355X divise-t-elle aussi par deux le nombre de CU visibles par un processus ?", answer: "En mode DPX/NPS2, chaque carte expose deux GPU logiques de 144 Go et 128 CU (4 XCD) chacun. Un petit modèle TP1 répliqué sur 16 GPU logiques obtient alors des vagues de 128 CU au lieu de 256, réduisant l’effet de queue sur les petits lots." },
    source: cdna4,
    code: python("Calculer l’efficacité de vague selon le nombre de tuiles", `cus = 256
for tuiles in (1024, 300, 128):
    vagues = (tuiles + cus - 1) // cus
    efficacite = tuiles / (vagues * cus)
    print(f"tuiles={tuiles:4d} vagues={vagues} efficacite={efficacite:.1%}")`, "tuiles=1024 vagues=4 efficacite=100.0%\ntuiles= 300 vagues=2 efficacite=58.6%\ntuiles= 128 vagues=1 efficacite=50.0%", "À 300 tuiles sur 256 CU, la seconde vague à 44 tuiles ramène l’efficacité moyenne de grille à 58,6 % même si chaque CU isolé tourne à plein régime."),
  },
  "warp-vs-wavefront": {
    title: "Réduire 64 valeurs en registres sur CUDA vs ROCm",
    simple: "Une réduction papillon combine des paires de voies séparées par un décalage divisé par deux à chaque étape. Le décalage initial dépend de la largeur SIMT.",
    real: { title: "Portage HIP d’une réduction RMSNorm", detail: "Le guide de portage AMD HIP souligne que `warpSize` vaut 64 sur CDNA et que `__ballot` renvoie un entier 64 bits. Une boucle démarrant à `offset = 16` échoue sur les 32 voies supérieures.", source: hipPort },
    setup: "64 valeurs égales à 1 sont réparties sur les 64 voies d’un wavefront CDNA (indices 0 à 63). On compare une boucle CUDA codée en dur (`offset = 16, 8, 4, 2, 1`) à une boucle paramétrée (`offset = 32, 16, 8, 4, 2, 1`).",
    states: [
      { label: "Bug : départ à 16", visual: bars("Somme lue en voie 0 après la boucle", "somme", 64, ["Attendu (64 voies)", 64, "green"], ["Obtenu avec départ 16", 32, "red"]), operation: "Les voies 0..31 s’additionnent entre elles (total 32) et les voies 32..63 font de même séparément (total 32). Aucun échange ne franchit la frontière 32.", result: "La voie 0 obtient 32 au lieu de 64 : la variance RMSNorm est divisée par deux sans aucune erreur de compilation ni plantage !" },
      { label: "Correct : départ à waveSize/2", visual: bars("Somme lue en voie 0 avec 6 étapes", "somme", 64, ["Attendu (64 voies)", 64, "green"], ["Obtenu avec départ 32", 64, "green"]), operation: "La première étape `offset = 32` additionne chaque voie i avec i + 32, puis les cinq étapes suivantes réduisent 32 → 16 → 8 → 4 → 2 → 1.", result: "Toutes les voies convergent vers 64. Le même code paramétré sur `warpSize` donne 32 sur un warp CUDA de 32 uns." },
    ],
    insight: "Les bugs de largeur SIMT sont les pires défauts de portage CUDA → ROCm : ils compilent proprement et altèrent silencieusement les logits.",
    challenge: { question: "Que renvoie `(uint32_t)__ballot(tid >= 32)` sur un GPU AMD CDNA4 ?", answer: "Zéro ! Les bits 32 à 63 valent 1 dans le `uint64_t` renvoyé par `__ballot`, mais la troncature en `uint32_t` ne conserve que les 32 bits de poids faible, qui valent tous 0." },
    source: hipPort,
    code: python("Simuler la réduction papillon sur 64 voies", `def reduire(vals, start_offset):
    v = list(vals)
    off = start_offset
    while off >= 1:
        v = [v[i] + v[i ^ off] for i in range(len(v))]
        off //= 2
    return v[0]

print("bug_start_16:", reduire([1]*64, 16))
print("ok_start_32 :", reduire([1]*64, 32))`, "bug_start_16: 32\nok_start_32 : 64", "L’opérateur `i ^ off` reproduit exactement `__shfl_xor`. Omettre `off = 32` isole deux sous-groupes de 32 voies."),
  },
  "memoire-partagee-lds": {
    title: "Lire une colonne sans conflit grâce au swizzling XOR",
    simple: "Une permutation XOR entre ligne et colonne répartit les éléments d’une même colonne sur des banques distinctes, tout en gardant chaque ligne sans conflit.",
    real: { title: "CuTe Swizzle et Composable Kernel ck_tile", detail: "Dans CUTLASS/CuTe (NVIDIA) comme dans `ck_tile` (AMD), les tuiles en mémoire partagée et en LDS sont permutées par XOR pour nourrir `tcgen05` ou `MFMA` en 128 bits sans conflit de banque.", source: cudaProg },
    setup: "Tuile de 4 lignes × 4 groupes de banques (0 à 3). Quatre fils lisent simultanément la colonne logique `c = 0` sur les lignes `r = 0, 1, 2, 3`.",
    states: [
      { label: "Disposition naïve", visual: bankGrid(false), operation: "Sans permutation, `(r, 0)` réside toujours dans le groupe de banques 0. Les quatre fils adressent la même banque à quatre décalages différents.", result: "Conflit à 4 voies : la lecture prend 4 cycles au lieu d’un (et 32 cycles sur une tuile 32 × 32)." },
      { label: "Swizzling XOR (c ^ r)", visual: bankGrid(true), operation: "On place `(r, c)` dans le groupe physique `c ^ r`. Pour `c = 0`, les lignes 0..3 tombent dans les groupes 0, 1, 2 et 3. Pour une ligne fixe `r`, `c ^ r` parcourt encore `{0, 1, 2, 3}` sans doublon.", result: "Zéro conflit en écriture par ligne ET zéro conflit en lecture par colonne, avec 0 octet de remplissage supplémentaire." },
    ],
    insight: "Le padding `+1` corrige les conflits en FP32 scalaire mais brise l’alignement 128 bits exigé par TMA et `ds_read_b128`. Le swizzling XOR préserve à la fois la capacité et la vectorisation.",
    challenge: { question: "Avec la règle `phys = c ^ r`, où se trouve l’élément logique `(r = 3, c = 2)` ?", answer: "En binaire, `3 = 11₂` et `2 = 10₂`, donc `3 ^ 2 = 01₂ = 1`. L’élément est stocké dans le groupe de banques 1 de la ligne 3." },
    source: cudaProg,
    code: python("Vérifier l’absence de conflits en ligne et en colonne", `for mode in ("naif", "xor"):
    col0_banques = [0 if mode == "naif" else (0 ^ r) for r in range(8)]
    row5_banques = [c if mode == "naif" else (c ^ 5) for c in range(8)]
    print(mode, "col0 uniques:", len(set(col0_banques)), "row5 uniques:", len(set(row5_banques)))`, "naif col0 uniques: 1 row5 uniques: 8\nxor col0 uniques: 8 row5 uniques: 8", "Une valeur de 8 banques uniques sur 8 signifie un accès en un seul cycle sans sérialisation."),
  },
  "registres-occupation-spill": {
    title: "Calculer le plafond d’occupation et détecter un débordement",
    simple: "Chaque SM ou SIMD partage un banc fixe de registres entre tous ses fils actifs. Au-delà du plafond par fil, le compilateur déverse en mémoire locale.",
    real: { title: "Pourquoi Blackwell introduit 256 Kio de TMEM par SM", detail: "Sur Hopper, les accumulateurs FP32 de `wgmma` occupaient le banc de registres général, forçant FlashAttention-3 à redistribuer les registres entre groupes de warps. Sur Blackwell, TMEM retire ces accumulateurs du banc RF.", source: fa4 },
    setup: "Un SM dispose de 65 536 registres de 32 bits et d’un plafond de 2 048 fils (64 warps). On compare un noyau à 64 registres/fil, un noyau à 128 registres/fil et un noyau qui nécessite 272 variables simultanées (plafond matériel 255/fil).",
    states: [
      { label: "64 vs 128 reg/fil (sans spill)", visual: bars("Fils résidents max par SM (plafond 2 048)", "fils", 2048, ["64 reg/fil (50 % occ.)", 1024, "green"], ["128 reg/fil (25 % occ.)", 512, "amber"]), operation: "65 536 / 64 = 1 024 fils (32 warps = 50 % d’occupation). À 128 registres/fil, on descend à 512 fils (16 warps = 25 %), toujours sans aucun débordement.", result: "Les deux cas restent 100 % en registres. Pour un GEMM Tensor Core, 25 % d’occupation sans spill bat souvent 50 % avec spill." },
      { label: "272 variables → spill (17 vars)", visual: matrix("Dépassement du plafond 255 registres/fil", ["Variables en RF", "Variables spillées", "Coût mémoire"], ["Cas sain (128 reg)", "128", cell("0", "green"), "0 octet local"], ["Cas saturé (272 vars)", "255", cell("17 vars × 4 B = 68 B/fil", "red"), "Trafic L1/L2/HBM par boucle"]), operation: "Les 17 variables excédentaires sont écrites et relues en mémoire locale (CUDA) ou scratch (ROCm) à chaque itération.", result: "La latence passe de ~1 cycle (registre) à 35–400 cycles (cache/HBM), effondrant le débit du noyau." },
    ],
    insight: "Toujours séparer deux diagnostics : une occupation modérée volontaire (normale pour un gros GEMM ou FA4) versus un débordement de registres (`local_op` / `SCRATCH > 0`), presque toujours pathologique.",
    challenge: { question: "Si un noyau de 256 fils par bloc utilise 96 registres/fil sur un SM de 65 536 registres, combien de blocs tiennent simultanément sur un SM ?", answer: "Un bloc consomme 256 × 96 = 24 576 registres. ⌊65 536 / 24 576⌋ = 2 blocs par SM (soit 512 fils actifs, 25 % d’occupation)." },
    source: cudaProg,
    code: python("Calculer les blocs résidents et l’occupation théorique", `rf_sm, max_threads = 65536, 2048
for block_threads, regs in [(256, 64), (256, 96), (256, 128)]:
    blocs = rf_sm // (block_threads * regs)
    actifs = min(max_threads, blocs * block_threads)
    print(f"regs={regs:3d} -> blocs/SM={blocs} fils={actifs} occ={actifs/max_threads:.1%}")`, "regs= 64 -> blocs/SM=4 fils=1024 occ=50.0%\nregs= 96 -> blocs/SM=2 fils=512 occ=25.0%\nregs=128 -> blocs/SM=2 fils=512 occ=25.0%", "Entre 96 et 128 registres/fil, le nombre entier de blocs par SM reste bloqué à 2 : économiser quelques registres ne change l’occupation qu’au franchissement d’un palier."),
  },
  "transferts-asynchrones-tma": {
    title: "Masquer 400 cycles HBM grâce au double tampon asynchrone",
    simple: "Une boucle séquentielle additionne le temps de transfert et le temps de calcul. Un tampon circulaire à deux étages les superpose.",
    real: { title: "TMA (Blackwell) vs buffer_load_lds (CDNA4 160 Kio LDS)", detail: "Les deux architectures évitent le détour par les registres. Sur CDNA4, le passage de 64 Kio à 160 Kio de LDS par CU rend le double tampon viable pour les grandes tuiles GEMM et FlashAttention.", source: hopper },
    setup: "Quatre tuiles le long de K. Charger une tuile depuis la HBM prend 400 cycles ; la calculer en MMA prend 400 cycles. On compare un tampon unique (1 étage) à un double tampon asynchrone (2 étages).",
    states: [
      { label: "1 étage (séquentiel)", visual: bars("Durée totale pour 4 tuiles K", "cycles", 3600, ["4 chargements HBM", 1600, "amber"], ["4 calculs MMA", 1600, "accent"], ["Total séquentiel", 3200, "red"]), operation: "Le calcul attend la fin complète du chargement, puis le chargement suivant attend la libération du tampon unique : 4 × (400 + 400) = 3 200 cycles.", result: "Les Tensor/Matrix Cores restent inactifs 50 % du temps." },
      { label: "2 étages (asynchrone)", visual: bars("Durée totale avec double tampon", "cycles", 3600, ["Prologue (tuile 0)", 400, "amber"], ["4 calculs superposés", 1600, "green"], ["Total pipeliné", 2000, "green"]), operation: "La tuile 0 est préchargée (400 cycles). Ensuite, pendant le calcul de k (400 cycles), la tuile k + 1 arrive dans l’autre moitié de SMEM/LDS : 400 + 4 × 400 = 2 000 cycles.", result: "Gain de 37,5 % sur 4 tuiles, qui tend vers 50 % (2× plus rapide) lorsque le nombre de tranches K grandit." },
    ],
    insight: "Le gain du pipelining exige que la capacité SMEM/LDS contienne au moins deux étages de tuiles (A + B) sans forcer une réduction de la taille de tuile.",
    challenge: { question: "Quelle taille de LDS consomme un double tampon pour des tuiles A (128 × 64) et B (128 × 64) en BF16 (2 octets) ?", answer: "Un étage occupe (128 × 64 + 128 × 64) × 2 = 32 768 octets (32 Kio). Deux étages occupent 64 Kio — ce qui saturait les 64 Kio d’une MI300X (CDNA3) mais tient confortablement dans les 160 Kio d’une MI355X (CDNA4)." },
    source: hopper,
    code: python("Calculer le gain du double tampon selon le nombre de tranches K", `for k_tiles in (4, 16, 64):
    seq = k_tiles * (400 + 400)
    pipe = 400 + k_tiles * 400
    print(f"K_tiles={k_tiles:2d} seq={seq:5d} pipe={pipe:5d} gain={seq/pipe:.2f}x")`, "K_tiles= 4 seq= 3200 pipe= 2000 gain=1.60x\nK_tiles=16 seq=12800 pipe= 6800 gain=1.88x\nK_tiles=64 seq=51200 pipe=26000 gain=1.97x", "Plus la dimension K est longue (ex. K = 8192 → 64 tranches de 128), plus le prologue de 400 cycles s’amortit."),
  },
  "chaine-compilation-ptx-amdgcn": {
    title: "Comparer compatibilité binaire et démarrage à froid",
    simple: "Une image qui embarque les mauvais codes objets force une recompilation JIT ou rejette le matériel cible.",
    real: { title: "Cibles sm_103a / sm_100f / sm_103f (CUDA 13) et gfx950 (AITER v0.1.32)", detail: "NVIDIA distingue `sm_100a` (verrouillé B200) de `sm_103a` (B300), `sm_100f` (`10.0 → 10.3+`) et `sm_103f` (`10.3+`). AMD publie des roues AITER ciblant explicitement `gfx942;gfx950`.", source: nvcc },
    setup: "Deux déploiements d’un même modèle sur B300 (SM103) et MI355X (`gfx950`). On compare un conteneur correctement ciblé avec cache JIT monté face à un conteneur sans code objet natif.",
    states: [
      { label: "Image mal ciblée", visual: matrix("Conteneur sans cible native ni cache JIT", ["Cible trouvée", "Comportement observé"], ["B300 + cubin sm_100a seul", "sm_100a (verrouillé)", cell("Inexécutable sur SM103 → repli ou erreur", "red")], ["MI355X + roue gfx942 seule", "gfx942 seul", cell("HSACO incompatible gfx950 → erreur ou repli", "red")]), operation: "Le binaire spécifique `a` ne passe pas de SM100 à SM103, et un HSACO `gfx942` ne correspond pas à `gfx950`.", result: "Échec au chargement ou bascule silencieuse vers un chemin générique beaucoup plus lent." },
      { label: "Image ciblée + cache JIT", visual: matrix("Conteneur natif avec PVC de cache JIT", ["Cible embarquée", "Comportement observé"], ["B300 (SM103)", "sm_103a + sm_103f + FlashInfer cache", cell("Exécution native tcgen05 · démarrage rapide", "green")], ["MI355X (gfx950)", "GPU_ARCHS=gfx942;gfx950 + AITER_JIT_DIR", cell("Exécution native MFMA MXFP4 · cache réutilisé", "green")]), operation: "Le pilote charge directement le code objet natif ; les noyaux Triton/FlashInfer/AITER compilés sont relus depuis le volume persistant.", result: "La sonde `startupProbe` KServe reste maîtrisée et les instructions matérielles attendues s’exécutent." },
    ],
    insight: "Une vérification binaire de 5 secondes (`cuobjdump` / `llvm-objdump`) avant la mise en production évite des heures de débogage sur un pod OpenShift.",
    challenge: { question: "Pourquoi ne faut-il jamais partager un même répertoire `TRITON_CACHE_DIR` sans sous-dossier d’architecture entre des nœuds H100 et B300 ?", answer: "Les noyaux compilés et les réglages d’autotuning dépendent de la capacité de calcul, du pilote et de la bibliothèque. Un cloisonnement par `(arch, image_digest)` évite les collisions ou recompilations inutiles." },
    source: nvcc,
    terminal: {
      navTitle: "Inspecter un binaire",
      title: "Contrôler les architectures embarquées dans une bibliothèque .so",
      language: "Shell · CUDA / ROCm",
      snippet: "# NVIDIA CUDA\ncuobjdump --list-elf /chemin/vers/_C.abi3.so | grep -E 'sm_90|sm_100|sm_103'\n# AMD ROCm\n/opt/rocm/llvm/bin/llvm-objdump --offloading /chemin/vers/libaiter.so | grep -E 'gfx942|gfx950'",
      expected: "Liste des objets ELF (`sm_103a`, `sm_103f`, ou `gfx950`) effectivement compilés dans la bibliothèque du conteneur.",
      why: "Exécuter cette inspection sur l’image OCI exacte avant un essai KServe prouve si les noyaux natifs sont présents dans le binaire avant même de lancer le serveur.",
      source: nvcc,
    },
  },
}

export const guides: Record<string, VisualGuide> = {
  "architecture-sm-cu": {
    title: "De l’instruction matricielle au bloc matériel sur B300 et MI355X",
    source: cdna4,
    steps: [
      { label: "Comparer les deux puces", visual: matrix("Deux accélérateurs à 288 Go HBM3e et 8 To/s", ["NVIDIA B300 (SM103)", "AMD MI355X (gfx950)"], ["Unité SIMT", "Warp de 32 fils", "Wavefront de 64 fils"], ["Mémoire locale", "228 Kio SMEM + 256 Kio TMEM", "160 Kio LDS (64 banques)"], ["Format 4 bits natif", "NVFP4 [1,16] E4M3 + MXFP4", "OCP MXFP4 [1,32] E8M0"]), explanation: "Les deux cartes partagent capacité et bande passante HBM3e, mais divergent dès le niveau du fil, des registres, des banques LDS et du format 4 bits." },
      { label: "Placer les accumulateurs", visual: lanes("Où résident les sommes FP32 pendant un GEMM ?", ["NVIDIA Hopper", "Registres RF", cell("Pression RF", "amber")], ["NVIDIA Blackwell", cell("TMEM 256 Kio", "green"), "RF libéré"], ["AMD CDNA4", "AGPR + VGPR", "4 Matrix Cores / CU"]), explanation: "TMEM sur Blackwell et les AGPR sur CDNA répondent au même défi : ne pas saturer les registres généraux pendant les produits matriciels." },
    ],
  },
  "warp-vs-wavefront": {
    title: "Tracer 64 fils dans une réduction papillon",
    source: hipPort,
    steps: [
      { label: "Étape 1 · décalage 32", visual: lanes("Wavefront CDNA4 · 64 voies", ["Voies 0..31", "reçoivent 32..63", cell("sommes = 2", "green")], ["Voies 32..63", "reçoivent 0..31", "sommes = 2"]), explanation: "C’est l’étape absente d’un noyau CUDA codé pour 32 fils. Sans elle, les deux moitiés du wavefront ne communiquent jamais." },
      { label: "Étapes 2 à 6 · 16 → 1", visual: bars("Progression de la somme en voie 0", "somme", 64, ["Après off=32", 2], ["Après off=16", 4], ["Après off=8", 8], ["Après off=4", 16], ["Après off=2", 32], ["Après off=1", 64, "green"]), explanation: "Cinq étapes supplémentaires réduisent les 32 sommes partielles jusqu’au résultat final 64 en registre, sans accès LDS." },
    ],
  },
  "memoire-partagee-lds": {
    title: "Éliminer un conflit de banques par XOR",
    source: cudaProg,
    steps: [
      { label: "Identifier le conflit", visual: bankGrid(false), explanation: "Chaque ligne commençant à un multiple de 32 banques, toute colonne tombe intégralement dans une seule banque." },
      { label: "Permuter avec c ^ r", visual: bankGrid(true), explanation: "Le OU exclusif entre l’indice de bloc et la ligne disperse la colonne sur des banques toutes distinctes tout en préservant l’alignement vectoriel." },
    ],
  },
  "registres-occupation-spill": {
    title: "Lire l’équilibre registres, occupation et spill",
    source: cudaProg,
    steps: [
      { label: "Calculer le palier", visual: bars("Warps actifs par SM (banc de 65 536 registres)", "warps", 64, ["32 reg/fil", 64, "green"], ["64 reg/fil", 32, "green"], ["128 reg/fil", 16, "amber"]), explanation: "Doubler les registres par fil divise par deux le plafond de warps actifs, mais reste sans pénalité d’accès local tant qu’on reste sous 255 registres/fil." },
      { label: "Repérer le débordement", visual: matrix("Indicateurs de débordement (spill)", ["NVIDIA ncu", "AMD rocprof-compute"], ["Compteur clé", "l1tex local_op ld/st", "SCRATCH bytes"], ["Seuil sain", cell("0", "green"), cell("0", "green")]), explanation: "Tout trafic local/scratch non nul dans une boucle chaude signale un débordement à corriger en priorité." },
    ],
  },
  "transferts-asynchrones-tma": {
    title: "Enchaîner chargement asynchrone et calcul MMA",
    source: hopper,
    steps: [
      { label: "Précharger l’étage 0", visual: lanes("Tampon circulaire 2 étages en SMEM / LDS", ["Étage 0", cell("Charge tuile 0", "amber"), "Prêt → MMA k=0", cell("Charge tuile 2", "amber")], ["Étage 1", "Libre", cell("Charge tuile 1", "amber"), "Prêt → MMA k=1"]), explanation: "Pendant que le Tensor/Matrix Core consomme l’étage 0, TMA ou `buffer_load_lds` remplit l’étage 1 en parallèle." },
      { label: "Choisir la barrière", visual: matrix("Primitive de synchronisation", ["NVIDIA Hopper/Blackwell", "AMD CDNA4"], ["Transfert", "TMA (1 fil)", "buffer_load_lds"], ["Attente", "mbarrier.try_wait", "s_waitcnt vmcnt(k)"]), explanation: "Les deux mécanismes permettent d’attendre uniquement la tuile la plus ancienne sans vider tout le pipeline mémoire." },
    ],
  },
  "chaine-compilation-ptx-amdgcn": {
    title: "De la source au binaire chargé par le GPU",
    source: nvcc,
    steps: [
      { label: "Abaisser le code", visual: lanes("Deux chaînes d’abaissement", ["NVIDIA", "CUDA / CuTe", "PTX (9.4)", "ptxas", cell("SASS sm_103a", "green")], ["AMD ROCm", "HIP / CK / AITER", "LLVM IR", "AMDGPU llc", cell("HSACO gfx950", "green")]), explanation: "Les deux piles convergent vers un code machine spécifique à l’architecture embarqué dans un fatbin ou mis en cache par JIT." },
      { label: "Vérifier avant KServe", visual: matrix("Contrôles avant mise en service", ["NVIDIA B300", "AMD MI355X"], ["Cible attendue", "sm_103a / sm_103f", "gfx950"], ["Pilote minimal", "R580+ (CUDA 13)", "ROCm hôte compatible"]), explanation: "Confirmer la cible compilée et monter un volume de cache JIT évite les replis silencieux et les expirations de sonde au démarrage." },
    ],
  },
}
