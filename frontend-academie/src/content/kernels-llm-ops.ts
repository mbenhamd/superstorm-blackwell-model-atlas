import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"
import type { Lesson, Purpose } from "../types"
import { bars, cell, lanes, matrix, python, ref } from "../ateliers/hardware-visuals"

const aiter = ref("KRN-AMD-AITER-REL", "AMD AITER v0.1.32, roues précompilées gfx942;gfx950 pour GEMM, FA, MLA et MoE.")
const ck = ref("KRN-AMD-CK-REPO", "AMD Composable Kernel (CK et ck_tile), gabarits GEMM et FlashAttention sur CDNA.")
const cdna4 = ref("KRN-AMD-CDNA4-ARCH", "AMD Instinct MI350 (CDNA4 / gfx950), MFMA MXFP4/FP8 et 160 Kio LDS (64 banques).")
const cutlass = ref("KRN-CUTLASS-REL", "NVIDIA CUTLASS 4.9.0, warp specialization, ping-pong et tcgen05/TMEM.")
const fa3 = { id: "KRN-FA3-PAPER", at: "FlashAttention-3, arXiv:2407.08608v2, §3.1 spécialisation de warps et tableau 2 p. 11.", page: 11 }
const flashinfer = { id: "KRN-FLASHINFER-PAPER", at: "FlashInfer, arXiv:2501.01005v2, algorithme 1 p. 7 et figure 7 p. 8.", page: 7 }
const flashinferRel = ref("KRN-FLASHINFER-REL", "FlashInfer v0.7.7, cache KV FP8/NVFP4 invariant au lot, graphes CUDA, MLA et MoE quantifié Blackwell.")
const cudaVllm = ref("KRN-VLLM-CUDA-DISPATCH", "vLLM v0.35.0, vllm/platforms/cuda.py, priorité FlashInfer sur Blackwell SM100/SM103.")
const sglAttnReg = ref("KRN-SGLANG-ATTN-REG", "SGLang v1.0.0, attention_registry.py, enregistrement des backends FlashInfer, FA3/FA4, FlashMLA et AITER.")
const nsaPaper = { id: "KRN-NSA-PAPER", at: "Native Sparse Attention, arXiv:2502.11089v2, figure 2 p. 3, figure 3 p. 9 et tableau 4 p. 14.", page: 14 }
const mlaPaper = { id: "ACA-ARCH-MLA", at: "DeepSeek-V2, arXiv:2405.04434v5, §2.1 pp. 7–9 et tableau 1 p. 9.", page: 9 }
const moeSel = ref("R20-V-MOE", "vLLM oracle/nvfp4.py, sélection de noyau MoE groupé et contraintes de format.")
const mega = ref("KRN-AMD-MEGAKERNEL", "Blog technique AMD ROCm, megakernel persistant de décodage sur GPU Instinct.")
const mamba2 = { id: "KRN-MAMBA2-PAPER", at: "Mamba-2 SSD, arXiv:2405.21060v1, §6–7 pp. 21–24 et §9.3 / tableau 3 p. 31.", page: 22 }
const gdn = ref("ACA-ARCH-GDN", "Gated Delta Networks, arXiv:2412.06464v3, règle delta à porte et algorithme par blocs.")
const rocmVllm = ref("KRN-VLLM-ROCM-DISPATCH", "vLLM v0.35.0, vllm/platforms/rocm.py, priorités AITER et HIP_ONLINE_TUNING.")

export const lessons: Lesson[] = [
  {
    id: "pile-rocm-hip-aiter-ck",
    chapter: "materiel",
    title: "Noyaux ROCm : HIP, Composable Kernel (CK), AITER et ATOM",
    question: "Comment vLLM et SGLang choisissent-ils leurs noyaux sur une AMD MI355X (gfx950) ?",
    definition: "L’écosystème de noyaux ROCm superpose quatre couches : HIP C++ (langage GPU portable), Composable Kernel (`CK` / `ck_tile`, équivalent AMD de CUTLASS/CuTe), AITER (AI Tensor Engine for ROCm, qui unifie micro-noyaux assembleur `.co`, gabarits CK, `hipBLASLt` et Triton), et ATOM (moteur/plugin d’inférence optimisé pour les architectures récentes sur CDNA4).",
    steps: [
      { label: "Distinguer les couches", detail: "HIP fournit les primitives SIMT ; `ck_tile` fournit les gabarits C++ de tuilage LDS/MFMA ; AITER expose directement aux moteurs vLLM et SGLang des opérateurs pré-assemblés en AMDGCN (`.co`) pour MLA, FlashAttention, GEMM MXFP4/FP8 et MoE groupé." },
      { label: "Activer la sélection AITER", detail: "Dans `vllm/platforms/rocm.py` (v0.35.0), `VLLM_ROCM_USE_AITER` active les chemins `ROCM_AITER_FA`, `ROCM_AITER_MLA` et `ROCM_AITER_UNIFIED_ATTN` ; `HIP_ONLINE_TUNING=1` n’est positionné (lignes 454–460) que lorsque `VLLM_ROCM_USE_AITER`, `VLLM_ROCM_USE_AITER_LINEAR` et `VLLM_ROCM_USE_AITER_LINEAR_HIPBMM` (par défaut `False`) sont tous trois actifs sur CDNA3+." },
      { label: "Preshuffling au chargement", detail: "Comme CUTLASS entrelace ses échelles NVFP4, AITER réorganise les poids FP8/MXFP4 au chargement (`shuffle_weight`) afin que chaque lecture vectorielle alimente directement les registres `MFMA` sans transposition en LDS." },
    ],
    example: "Sur vLLM v0.35.0 pour un modèle MLA sur MI355X, si AITER MLA est actif, le sélecteur essaie `ROCM_AITER_MLA` avant `TRITON_MLA`. Si un connecteur KV (NIXL/Mooncake/MoriIO) est activé sur un modèle GQA, `rocm.py` exclut `ROCM_ATTN` et privilégie `ROCM_AITER_FA`.",
    caveat: "AITER publie des roues binaires ciblées (`GPU_ARCHS=gfx942;gfx950`) et recourt à la compilation JIT pour les formes absentes. Dans un conteneur OpenShift, toujours relever le digest exact de l’image ROCm et le journal de sélection de backend.",
    aliases: ["ROCm", "HIP", "Composable Kernel", "ck_tile", "AITER", "ATOM", "hipBLASLt", "preshuffle"],
    related: ["architecture-sm-cu", "chaine-compilation-ptx-amdgcn", "backend-attention", "flashinfer", "openshift-noyaux-gpu"],
    figures: [
      {
        file: "figures/noyaux-pile-cuda-rocm.svg",
        alt: "Correspondance en sept couches entre la pile NVIDIA CUDA (FlashInfer, CUTLASS) et la pile AMD ROCm (AITER, Composable Kernel, HIP) sous OpenShift et KServe.",
        caption: "Positionnement d’AITER, de Composable Kernel et d’ATOM dans l’empilement ROCm face à FlashInfer et CUTLASS côté NVIDIA.",
        credit: "Schéma original de l’Académie, d’après les dépôts publics AMD AITER v0.1.32, Composable Kernel et vLLM v0.35.0.",
      },
    ],
    sources: [aiter, ck, cdna4, rocmVllm],
  },
  {
    id: "flashinfer",
    chapter: "materiel",
    title: "FlashInfer : BSR composable, cascade de préfixes et plan/run",
    question: "Comment un même moteur d’attention sert-il pages KV, préfixes partagés et lots irréguliers à l’intérieur d’un CUDA Graph ?",
    definition: "FlashInfer est un moteur de noyaux CUDA dédié au service LLM (attention causale, décodage Split-KV, MLA absorbé, GEMM et MoE quantifiés). Il repose sur trois idées complémentaires : une représentation unifiée en matrice creuse par blocs (`BSR`) couvrant pages, lots irréguliers et arbres de préfixes ; l’attention en cascade qui calcule un préfixe partagé une seule fois pour tout le lot ; et le patron Inspector-Executor (`plan()` sur CPU, `run()` sur GPU) qui rend l’équilibrage dynamique compatible avec CUDA Graph.",
    steps: [
      { label: "Unifier le cache KV en BSR", detail: "Qu’il s’agisse d’un prefill irrégulier (ragged), d’une table de pages vLLM ou d’un arbre radix SGLang, FlashInfer décrit la structure d’accès comme une matrice creuse par blocs (`BSR` / `CSR`, figures 2–3 p. 4). Un même gabarit JIT couvre ainsi toutes les dispositions sans multiplier les noyaux.", lesson: "cache-pagine" },
      { label: "Factoriser le préfixe en cascade", detail: "Quand B requêtes partagent un long préfixe système P, l’attention en cascade traite ce préfixe une seule fois en tuile dense (intensité arithmétique multipliée par B sur Tensor Cores), puis fusionne le résultat avec les suffixes uniques de chaque requête par log-sum-exp exact (`merge_state`).", lesson: "cache-prefixe" },
      { label: "Séparer plan() CPU et run() GPU", detail: "À chaque pas de décodage, `plan()` inspecte les longueurs réelles sur CPU, découpe les séquences longues sur plusieurs SM et regroupe les courtes (algorithme 1, p. 7), puis écrit les métadonnées dans un tampon GPU de taille fixe. Le graphe CUDA `g.replay()` exécute ensuite `run()` sur toutes les couches sans recompilation (listing 1, p. 8).", lesson: "cuda-graph" },
      { label: "Déployer sur Blackwell (vs ROCm)", detail: "Dans vLLM v0.35.0 (`vllm/platforms/cuda.py`) et SGLang v1.0.0 (`attention_registry.py`), FlashInfer (v0.7.7) est un backend prioritaire sur SM100/SM103 pour l’attention dense, MLA (`FLASHINFER_MLA`) et le cache KV FP8/NVFP4. Écosystème CUDA uniquement : sur AMD MI355X, AITER et Composable Kernel remplissent ce rôle.", lesson: "pile-rocm-hip-aiter-ck" },
    ],
    example: "Pour un lot de B = 16 requêtes partageant un prompt système de 8 192 tokens et ayant chacune 512 tokens uniques (60 couches, GQA-8 FP8 = 122 880 o/token), la lecture naïve relit 16 fois préfixe + suffixe (17,11 Go au total). L’attention en cascade ne lit le préfixe partagé qu’une fois (1,01 Go) + 16 suffixes (1,01 Go) = 2,01 Go, divisant par 8,50× le trafic KV lu.",
    caveat: "Les gains ITL de 26,7 à 50,3 % tracés à la figure 7 (p. 8) mesurent FlashInfer v0.2 dans SGLang v0.3.4 sur H100 FP16 face au backend Triton ; les performances de FlashInfer v0.7.7 sur B300 sous KServe exigent une mesure propre et la persistance du cache JIT (`FLASHINFER_WORKSPACE_BASE`) pour ne pas ralentir le démarrage des pods.",
    aliases: ["FlashInfer", "BSR", "Block-Sparse Row", "cascade attention", "plan/run", "Inspector-Executor", "merge_state", "FLASHINFER_MLA", "FLASHINFER_WORKSPACE_BASE"],
    related: ["attention-decode-splitkv-mla", "backend-attention", "cuda-graph", "cache-pagine", "pile-rocm-hip-aiter-ck", "openshift-noyaux-gpu"],
    figures: [
      {
        file: "figures/flashinfer-architecture.svg",
        alt: "Architecture visuelle de FlashInfer : représentation creuse par blocs BSR, factorisation en cascade d’un préfixe partagé, séparation plan CPU et run CUDA Graph dans un tampon fixe, et équilibrage Split-KV sur quatre SM.",
        caption: "Vue d’ensemble de FlashInfer : comment le format BSR, la cascade de préfixes et la séparation plan()/run() résolvent ensemble la fragmentation du cache KV, les retardataires de lots irréguliers et la compatibilité CUDA Graph.",
        credit: "Schéma original de l’Académie, d’après Ye et al., FlashInfer (arXiv:2501.01005v2, figs. 2–3, alg. 1 et listing 1) et FlashInfer v0.7.7.",
      },
    ],
    sources: [flashinfer, flashinferRel, cudaVllm, sglAttnReg],
  },
  {
    id: "gemm-specialisation-warps",
    chapter: "materiel",
    title: "GEMM moderne : warp specialization, ping-pong et Stream-K",
    question: "Comment maintenir les Tensor Cores ou Matrix Cores occupés à la fois en prefill large et en décodage mince ?",
    definition: "Un GEMM moderne ne lance plus un bloc naïf par case de sortie. Il combine des noyaux persistants (1 bloc résident par SM/CU), la spécialisation de warps (producteurs TMA dédiés au chargement et consommateurs dédiés aux MMA), l’ordonnancement ping-pong (deux tampons d’accumulateurs qui alternent calcul et épilogue), et Split-K / Stream-K pour diviser la dimension de réduction K lorsque le lot M est petit.",
    steps: [
      { label: "Séparer producteurs et consommateurs", detail: "Dans CUTLASS 4.x et FlashAttention-3/4, des warps dédiés ne font que soumettre des copies TMA tandis que les warps consommateurs enchaînent `wgmma` ou `tcgen05.mma` sans calculer d’adresses globales.", lesson: "transferts-asynchrones-tma" },
      { label: "Alterner en ping-pong", detail: "Pendant que le groupe A vide ses accumulateurs (TMEM ou RF) pour appliquer biais, activation et écriture HBM, le groupe B tient le Tensor Core occupé sur la tuile suivante." },
      { label: "Paralléliser sur K en décodage", detail: "À M = 4 tokens, une projection N = 4 096 découpée en tuiles de 128 ne produit que 32 tuiles — insuffisant pour occuper 132+ SM ou 256 CU. Split-K ou Stream-K découpe K en tranches parallèles pour saturer les 8 To/s de HBM3e." },
    ],
    example: "Pour un GEMM de décodage `[M=4, K=8192, N=4096]` en FP8 (32 Mio de poids), un découpage 128 × 128 donne 32 tuiles (12,5 % des 256 CU d’une MI355X). Un Split-K × 8 porte le travail à 256 blocs, couvrant tous les CU et saturant la bande passante HBM3e.",
    caveat: "Split-K ajoute une écriture de sommes partielles FP32 et une petite réduction finale : il accélère les petits lots M, mais devient inutile voire pénalisant dès que M × N fournit déjà plusieurs vagues complètes.",
    aliases: ["warp specialization", "ping-pong", "persistent GEMM", "Split-K", "Stream-K", "épilogue fusionné"],
    related: ["gemm-quantifie", "transferts-asynchrones-tma", "bande-passante"],
    sources: [cutlass, fa3, cdna4],
  },
  {
    id: "attention-decode-splitkv-mla",
    chapter: "materiel",
    title: "Attention en décodage : Split-KV, PagedAttention et absorption MLA",
    question: "Comment saturer 8 To/s en décodage sur un seul utilisateur avec 64 000 tokens d’historique ?",
    definition: "En décodage, une requête ne possède qu’une ligne Q par tête mais doit lire tout le cache KV passé : l’intensité arithmétique tombe près de 1 FLOP/octet en BF16. Deux leviers complémentaires accélèrent ce régime : Split-KV (FlashDecoding / FlashInfer) qui découpe la longueur de contexte entre tous les SM/CU, et l’absorption matricielle MLA (DeepSeek-V2/V3/V4, Mistral Small 4) qui lit directement un vecteur latent compressé sans matérialiser K et V.",
    steps: [
      { label: "Découper le contexte (Split-KV)", detail: "Pour 1 utilisateur et 8 têtes KV, un noyau classique ne lance que 8 blocs. Split-KV divise les 64 000 positions en 32 segments par tête (256 blocs parallèles), puis un noyau de réduction fusionne les sorties partielles grâce au log-sum-exp exact.", lesson: "flashattention" },
      { label: "Équilibrer des longueurs inégales", detail: "Dans un lot réel, une requête longue peut ralentir tout le pas. Le planificateur dynamique de FlashInfer (`plan()` sur CPU, `run()` dans le graphe CUDA) découpe les séquences longues et regroupe les courtes pour égaliser le travail par SM." },
      { label: "Absorber les projections (MLA)", detail: "En MLA, le cache conserve seulement le latent `c_KV` + la clé RoPE découplée (576 éléments par couche dans DeepSeek-V2 contre 32 768 en MHA-128, soit −98,2 % par couche et −93,3 % au total face à DeepSeek 67B). En décodage, le noyau absorbe `W_UK` dans Q." },
    ],
    example: "Sur une séquence de 65 536 tokens (60 couches, FP8), le cache GQA-8 occupe 7,50 Gio (8,05 Go · 1,01 ms plancher à 8 To/s), tandis que le cache MLA (576 dim) occupe 2,11 Gio (2,26 Go · 0,28 ms plancher) — à condition de disposer d’un noyau MLA absorbé (`FLASHINFER_MLA`, `FlashMLA`, `ROCM_AITER_MLA`).",
    caveat: "L’absorption MLA est optimale en décodage (limité par la mémoire) mais contre-productive en prefill long (limité par le calcul), où les moteurs matérialisent K et V par morceaux pour exploiter FlashAttention standard.",
    aliases: ["Split-KV", "FlashDecoding", "absorption MLA", "FlashMLA", "FlashInfer", "log-sum-exp"],
    related: ["mla", "flashinfer", "cache-pagine", "backend-attention", "flashattention", "attention-eparse-materielle"],
    figures: [
      {
        file: "figures/kv-architecture-systeme.svg",
        alt: "Paysage en quatre étages des architectures KV : compression algébrique (MHA, GQA, MLA, Mamba-2), virtualisation mémoire (PagedAttention, vAttention, RadixAttention, FlashInfer BSR) et transfert désagrégé (llm-d, NIXL, Mooncake).",
        caption: "Relier compression algébrique (MHA → GQA → MLA → SSM), virtualisation locale du cache KV (PagedAttention, vAttention, RadixAttention, FlashInfer BSR) et transfert RDMA en grappe.",
        credit: "Schéma original de l’Académie, d’après DeepSeek-V2, Mamba-2, FlashInfer, vAttention, Mooncake et llm-d.",
      },
    ],
    sources: [flashinfer, mlaPaper, rocmVllm],
  },
  {
    id: "attention-eparse-materielle",
    chapter: "materiel",
    title: "Attention éparse alignée matériel (NSA, groupement GQA)",
    question: "Pourquoi ignorer 90 % des tokens au hasard échoue-t-il souvent à accélérer un GPU, et comment NSA y parvient-il ?",
    definition: "Une sparsité éparpillée par tokens isolés brise la coalescence mémoire de 128 octets et sous-utilise les tuiles des Tensor Cores. Native Sparse Attention (`NSA`, arXiv:2502.11089v2) aligne l’algorithme directement sur le matériel en combinant trois branches parallèles à portes (blocs comprimés grossiers, blocs contigus top-k de 64 tokens et fenêtre glissante locale) et en chargeant en SRAM toutes les têtes de requête d’un groupe GQA partageant les mêmes blocs sélectionnés.",
    steps: [
      { label: "Combiner trois échelles", detail: "Pour chaque requête, NSA pondère par des portes apprises trois vues : des blocs comprimés de taille l = 32 (pas d = 16) pour le contexte global, n = 16 blocs contigus de l’ = 64 tokens sélectionnés par importance, et une fenêtre locale w = 512 tokens (figure 2, p. 3).", lesson: "fenetre-glissante" },
      { label: "Partager la sélection par groupe GQA", detail: "Au lieu de choisir des blocs différents pour chaque tête Q, toutes les têtes Q d’un groupe GQA partagent les mêmes indices de blocs KV sélectionnés. Le noyau Triton charge alors le groupe entier en SRAM et lit chaque bloc de 64 tokens une seule fois de façon coalescée (figure 3, p. 9).", lesson: "gqa" },
      { label: "Réduire les lectures HBM au décodage", detail: "À longueur T, le volume équivalent lu vaut T/16 (blocs comprimés) + 1 024 (16 × 64 sélectionnés) + 512 (fenêtre locale). À 64k tokens (65 536), NSA ne lit que 5 632 tokens équivalents, soit 11,6× moins de trafic HBM (tableau 4, p. 14).", lesson: "dsa" },
    ],
    example: "Pour T = 65 536 tokens (l = 32, d = 16, n = 16, l’ = 64, w = 512) : branche comprimée = 65 536 / 16 = 4 096 ; branche sélectionnée = 16 × 64 = 1 024 ; fenêtre locale = 512. Total = 5 632 tokens équivalents lus contre 65 536 en attention dense (facteur 11,6×).",
    caveat: "Le facteur 11,6× du tableau 4 (p. 14) est une réduction analytique du volume mémoire en décodage pour le jeu d’hyperparamètres de l’article (modèle 27B) ; les modèles de production de l’atlas (DSA dans DeepSeek V4.1 / Kimi K3.1 Pro, QSA dans Qwen 3.8/4) utilisent leurs propres indexeurs et budgets top-k.",
    aliases: ["NSA", "Native Sparse Attention", "sparsité alignée matériel", "blocs 64 tokens", "GQA-group loading", "block-sparse"],
    related: ["dsa", "qsa", "gqa", "attention-decode-splitkv-mla", "flashinfer"],
    sources: [nsaPaper],
  },
  {
    id: "noyaux-moe-groupes",
    chapter: "materiel",
    title: "Noyaux MoE : permutation, GEMM groupé et quantification dynamique",
    question: "Pourquoi boucler en Python sur 256 experts détruit-il la latence et comment un GEMM groupé l’évite-t-il ?",
    definition: "Dans une couche MoE (Mixture-of-Experts), chaque jeton active seulement k experts parmi E (par exemple 8 parmi 256). Un noyau MoE fusionné remplace E lancements séparés par une chaîne compacte : routage Top-K, tri et alignement des jetons par expert, GEMM groupé persistant (Gate+Up), activation SwiGLU/SiTU fusionnée avec quantification dynamique FP8/FP4, second GEMM groupé (Down) et réassemblage pondéré.",
    steps: [
      { label: "Trier et aligner les jetons", detail: "Les jetons routés vers le même expert sont regroupés de façon contiguë et complétés (padding) à un multiple de la tuile MMA (ex. 64 ou 128), ou placés dans un tampon masqué à forme fixe compatible avec les graphes CUDA/HIP." },
      { label: "Calculer en un seul lancement", detail: "Un GEMM groupé persistant lit en mémoire GPU le tableau des bornes de chaque expert (`expert_offsets`) et distribue les tuiles non vides sur tous les SM ou CU sans retour CPU." },
      { label: "Fusionner activation et quantification", detail: "Entre Gate+Up et Down, calculer SwiGLU/SiTU et ré-émettre directement des codes FP8/NVFP4/MXFP4 avec leurs échelles locales évite une écriture/relecture BF16 intermédiaire complète en HBM." },
    ],
    example: "Avec 64 requêtes en décodage, E = 256 experts et k = 8, chaque expert ne reçoit en moyenne que (64 × 8) / 256 = 2 jetons. Même si l’attention voit un lot de 64, chaque GEMM d’expert reste à M ≈ 2 (purement limité par la bande passante des poids).",
    caveat: "Les règles d’activation, d’écrêtage (clamping) et de normalisation des poids du routeur varient selon les modèles (ex. SiTU sur Kimi K3, `relu2` sur Nemotron 3 Super/Ultra, SwiGLU écrêté + biais sur gpt-oss-120b). Un noyau MoE générique inadapté corrompt silencieusement la qualité.",
    aliases: ["Fused MoE", "Grouped GEMM", "Masked Grouped GEMM", "moe_sorting", "AITER MoE", "SwiGLU"],
    related: ["moe", "gemm-specialisation-warps", "ep", "noyaux-collectifs-chevauchement"],
    sources: [moeSel, aiter, cdna4],
  },
  {
    id: "megakernels-noyaux-persistants",
    chapter: "materiel",
    title: "Noyaux persistants et megakernels de décodage",
    question: "Que reste-t-il à éliminer une fois que CUDA Graph ou HIP Graph est déjà activé ?",
    definition: "Même rejoué dans un graphe CUDA ou HIP, un pas de décodage enchaîne encore 200 à 500 lancements de noyaux distincts. À chaque frontière, la grille entière se vide, les activations intermédiaires sont écrites vers L2/HBM et une barrière globale retarde le noyau suivant. Un megakernel persistant fusionne plusieurs couches — voire tout un pas de décodage — dans un unique noyau résident piloté par une file de tâches sur le GPU.",
    steps: [
      { label: "Supprimer les vidages de grille", detail: "Les SM ou CU restent occupés en continu et consomment de petites tâches (RMSNorm, tuile GEMM, Split-KV, réduction) synchronisées par des compteurs atomiques fins entre tuiles dépendantes plutôt que par une barrière globale." },
      { label: "Garder les activations dans L2 / MALL", detail: "À très faible concurrence (C = 1..4), les vecteurs d’activation tiennent dans quelques dizaines de kilo-octets et restent chauds dans le cache L2 ou l’Infinity Cache (MALL) entre opérateurs successifs." },
      { label: "Délimiter le domaine d’efficacité", detail: "Le gain est maximal en décodage interactif mono-utilisateur (latence pure). À forte concurrence, les GEMM saturent déjà le calcul et les noyaux spécialisés classiques restent plus flexibles et faciles à maintenir." },
    ],
    example: "Si 300 frontières de noyaux coûtent chacune 2 µs de barrière et de vidage de pipeline, elles ajoutent 0,60 ms par token — soit plus de la moitié d’un budget de 1,1 ms pour atteindre 900 tok/s.",
    caveat: "Le blog ROCm d’AMD documente 913 tok/s après TTFT sur **HumanEval** pour Qwen3.8 27B en génération gloutonne avec DFlash2 (7 propositions), avec des précisions LM-head et brouillon distinctes relevées dans la fiche MI355X. Un megakernel n’est pas un réglage générique universel pour tout modèle KServe.",
    aliases: ["megakernel", "persistent kernel", "ATOM", "barrière globale", "latence mono-utilisateur"],
    related: ["cuda-graph", "fusion-noyaux", "pile-rocm-hip-aiter-ck"],
    sources: [mega, aiter],
  },
  {
    id: "noyaux-ssm-etat-recurrent",
    chapter: "materiel",
    title: "Noyaux Mamba-2 (SSD), GDN/KDA et état récurrent FP32",
    question: "Comment un modèle hybride sans cache KV dans 75 % de ses couches exploite-t-il les Tensor Cores ?",
    definition: "Les couches d’espace d’états et d’attention linéaire (Mamba-2 SSD dans Nemotron 3, Gated DeltaNet GDN dans Qwen 3.8/4, KDA dans Kimi K3 / GLM 5.3 Flash) remplacent le cache KV croissant par une matrice d’état récurrent de taille fixe par requête. L’algorithme SSD par blocs (chunkwise) transforme le prefill en produits matriciels sur Tensor/Matrix Cores tout en conservant un décodage en temps et mémoire constants O(1).",
    steps: [
      { label: "Découper le prefill en blocs (SSD)", detail: "Mamba-2 divise la séquence T en morceaux de longueur Q (ex. 64). La contribution intra-bloc et les projections d’entrée/sortie d’état deviennent des multiplications matricielles (BMM), 2 à 8× plus rapides que le balayage associatif de Mamba-1.", lesson: "etat-recurrent" },
      { label: "Mettre à jour en O(1) au décodage", detail: "À chaque nouveau token, le noyau lit la matrice d’état S (H × N × P) et le petit tampon Conv1D causal, applique la décroissance (et la règle delta pour GDN) puis réécrit S en place." },
      { label: "Protéger la précision et les snapshots", detail: "Contrairement aux poids FP8/FP4, l’état S reste généralement en FP32 pour éviter la dérive numérique sur long contexte. Comme S est écrasé en place, le cache de préfixes ou un retour arrière spéculatif exige de sauvegarder des instantanés (snapshots) de S." },
    ],
    example: "À 128 000 tokens de contexte, un état Mamba-2/GDN conserve exactement la même empreinte HBM qu’à 100 tokens. En revanche, conserver 4 instantanés supplémentaires de retour arrière spéculatif (soit 1 état actif + 4 sauvegardes) multiplie l’espace d’état de cette requête par 5 (2 → 10 Mio/couche).",
    caveat: "En désagrégation prefill/decode (`llm-d` / Dynamo), transférer uniquement les pages KV d’attention ne suffit pas pour un modèle hybride : il faut aussi transférer l’état SSM FP32 et l’état Conv1D.",
    aliases: ["Mamba-2", "SSD", "Structured State Space Duality", "GDN", "Gated DeltaNet", "Conv1D", "état FP32"],
    related: ["etat-recurrent", "gdn", "kda", "taille-cache-kv"],
    sources: [mamba2, gdn],
  },
]

export const purposes: Record<string, Purpose> = {
  "pile-rocm-hip-aiter-ck": {
    why: "Sur AMD Instinct, la performance réelle dépend moins du nom du moteur que de la couche noyau effectivement appelée (AITER ASM, Composable Kernel, hipBLASLt ou repli Triton).",
    use: "Pour vérifier qu’une MI355X n’exécute pas un repli lent après activation d’un connecteur KV, tracer le choix de backend dans `rocm.py` et contrôler que `VLLM_ROCM_USE_AITER` est actif.",
    source: "KRN-VLLM-ROCM-DISPATCH",
  },
  flashinfer: {
    why: "Un serveur LLM mélange dans le même lot des prompts courts, des historiques de 64k tokens, des préfixes système partagés et des pages KV non contiguës — tout en voulant rejouer le pas dans un CUDA Graph fixe. FlashInfer résout ces quatre contraintes ensemble via BSR, la cascade et la séparation `plan()` / `run()`.",
    use: "Sur NVIDIA Blackwell sous vLLM v0.35.0 ou SGLang v1.0.0, confirmer la sélection de FlashInfer (`FLASHINFER` / `FLASHINFER_MLA`), dimensionner le workspace de `plan()` et monter un volume persistant `FLASHINFER_WORKSPACE_BASE` sous KServe.",
    source: "KRN-FLASHINFER-PAPER",
  },
  "attention-eparse-materielle": {
    why: "Écarter des tokens épars sur un GPU ne fait gagner du temps que si les lectures HBM restent contiguës par blocs et si les têtes GQA amortissent chaque lecture sur les Tensor Cores. NSA montre la géométrie matérielle qui rend l’attention éparse réellement plus rapide.",
    use: "Pour évaluer le gain théorique d’un schéma bloc-sparse (NSA, DSA ou QSA) sur long contexte, calculer la somme des trois branches lues (`T/d + n·l’ + w`) et vérifier que la taille de bloc `l’` reste un multiple aligné de la tuile GPU.",
    source: "KRN-NSA-PAPER",
  },
  "gemm-specialisation-warps": {
    why: "Le même produit matriciel change radicalement de régime entre un prompt de 4 096 tokens et un décodage de 4 tokens. Comprendre la spécialisation de warps et Split-K/Stream-K explique pourquoi les bibliothèques sélectionnent des noyaux différents selon M.",
    use: "Si un GEMM de décodage sous-utilise le GPU sur `ncu` ou `rocprof-compute`, vérifier le nombre de tuiles de grille lancées face au nombre de SM ou de CU.",
    source: "KRN-CUTLASS-REL",
  },
  "attention-decode-splitkv-mla": {
    why: "En décodage long contexte, un seul utilisateur ne produit qu’une requête par tête mais impose de lire des gigaoctets de KV. Split-KV restaure le parallélisme matériel et MLA réduit les octets à lire d’un ordre de grandeur.",
    use: "Pour arbitrer entre GQA-8 et MLA sur un agent de code à 128k tokens, comparer les octets KV lus par pas et vérifier la disponibilité d’un noyau MLA absorbé pour la largeur de tête exacte.",
    source: "ACA-ARCH-MLA",
  },
  "noyaux-moe-groupes": {
    why: "Un modèle MoE active peu de paramètres par token mais fragmente le lot entre des centaines d’experts. Le GEMM groupé et la quantification dynamique évitent d’exploser les lancements et les accès HBM.",
    use: "Pour estimer si un lot MoE atteint le régime calculatoire, calculer d’abord la taille de lot moyenne par expert `M_batch × k / E` plutôt que le lot global.",
    source: "R20-V-MOE",
  },
  "megakernels-noyaux-persistants": {
    why: "Pour un utilisateur unique demandant une interactivité extrême, les barrières entre centaines de petits noyaux finissent par peser presque autant que la lecture des poids.",
    use: "Avant de retenir un megakernel, vérifier s’il correspond à la concurrence visée (C = 1..4) et contrôler séparément la qualité, le TTFT et la compatibilité avec le déploiement KServe.",
    source: "KRN-AMD-MEGAKERNEL",
  },
  "noyaux-ssm-etat-recurrent": {
    why: "Les modèles hybrides Mamba-2 et GDN cassent la croissance linéaire du cache KV, mais déplacent la contrainte vers la précision FP32 de l’état et le coût mémoire de ses instantanés.",
    use: "Pour dimensionner un modèle hybride comme Nemotron 3 ou Qwen4 sous KServe, budgéter l’état FP32 + Conv1D séparément du cache KV des couches d’attention restantes.",
    source: "KRN-MAMBA2-PAPER",
  },
}

export const cases: Record<string, CaseStudy> = {
  "pile-rocm-hip-aiter-ck": {
    title: "Activer un connecteur KV change le backend d’attention sur ROCm",
    simple: "Dans vLLM v0.35.0, activer la désagrégation P/D modifie la liste de priorité des noyaux d’attention sur AMD.",
    real: { title: "vllm/platforms/rocm.py (v0.35.0 `4cc0dd4cb9`), lignes 531–548", detail: "Le code exclut explicitement `ROCM_ATTN` (lignes 532–535) lorsque `use_kv_connector` est vrai, car ses vues K/V natives asymétriques ne sont pas validées pour le transfert. Sans AITER, la sélection tombe alors sur `TRITON_ATTN`.", source: rocmVllm },
    setup: "Modèle GQA standard servi sur MI355X (`gfx950`) avec vLLM v0.35.0 et un connecteur KV (NIXL ou MoriIO) activé. On compare l’environnement avec et sans AITER disponible.",
    states: [
      { label: "Sans AITER (repli Triton)", visual: matrix("Priorité effective avec KV Connector actif", ["Statut"], ["ROCM_ATTN", cell("Exclu (use_kv_connector)", "red")], ["ROCM_AITER_FA / UNIFIED", cell("Indisponible", "amber")], ["TRITON_ATTN", cell("Sélectionné (repli)", "amber")]), operation: "`ROCM_ATTN` étant retiré et AITER absent, le sélecteur descend jusqu’à `TRITON_ATTN`.", result: "Le service démarre, mais exécute un backend différent du mode autonome sans connecteur KV." },
      { label: "Avec AITER v0.1.32 actif", visual: matrix("Priorité effective avec AITER et KV Connector", ["Statut"], ["ROCM_ATTN", cell("Exclu (use_kv_connector)", "muted")], ["ROCM_AITER_FA", cell("Sélectionné (natif gfx950)", "green")], ["TRITON_ATTN", "Secours"]), operation: "Avec `VLLM_ROCM_USE_AITER=1` et la roue `gfx950` chargée, `ROCM_AITER_FA` ou `ROCM_AITER_UNIFIED_ATTN` prend le relais.", result: "La sémantique de transfert KV reste valide tout en conservant un noyau optimisé CDNA4." },
    ],
    insight: "Comparer un mode unifié et un mode désagrégé P/D sur ROCm sans contrôler le backend d’attention journalisé mélange deux effets : le réseau ET un changement de noyau.",
    challenge: { question: "Quelle variable vLLM `rocm.py` positionne-t-il automatiquement lorsque AITER `hipBLASLt` linéaire est activé sur CDNA3+ ?", answer: "`HIP_ONLINE_TUNING=1`, avant l’initialisation de `hipBLASLt`, afin de régler la sélection de GEMM à chaud." },
    source: rocmVllm,
    code: python("Reproduire la priorité de rocm.py selon use_kv_connector et AITER", `def priorites_rocm(use_kv_connector, aiter_ok):
    b = []
    if not use_kv_connector:
        b.append("ROCM_ATTN")
    if aiter_ok:
        b.extend(["ROCM_AITER_FA", "ROCM_AITER_UNIFIED_ATTN"])
    b.append("TRITON_ATTN")
    return b

print("Sans KV conn, AITER=True :", priorites_rocm(False, True)[0])
print("Avec KV conn, AITER=False:", priorites_rocm(True, False)[0])
print("Avec KV conn, AITER=True :", priorites_rocm(True, True)[0])`, "Sans KV conn, AITER=True : ROCM_ATTN\nAvec KV conn, AITER=False: TRITON_ATTN\nAvec KV conn, AITER=True : ROCM_AITER_FA", "Cette règle reflète directement les lignes 531–548 (exclusion lignes 532–535) de `vllm/platforms/rocm.py` (v0.35.0 `4cc0dd4cb9`)."),
  },
  flashinfer: {
    title: "Factoriser un préfixe partagé par attention en cascade (BSR)",
    simple: "Lorsque seize utilisateurs partagent le même prompt système de 8k tokens, lire ce préfixe séparément pour chaque requête multiplie par seize le trafic HBM. FlashInfer le lit une seule fois en tuile dense.",
    real: { title: "Représentation BSR et cascade de préfixes (FlashInfer, Figs. 2–3, p. 4)", detail: "En séparant la partie partagée (dense pour les B requêtes) de la partie propre à chaque requête (creuse par blocs), FlashInfer transforme une lecture mémoire répétée en un calcul dense sur Tensor Cores suivi d’une fusion log-sum-exp.", source: flashinfer },
    setup: "Lot de B = 16 requêtes partageant un préfixe système P = 8 192 tokens, chacune avec un suffixe unique S = 512 tokens. Modèle 60 couches, GQA-8 FP8 (2 048 o/couche/token = 122 880 o/token sur 60 couches). On compare lecture naïve et cascade BSR.",
    states: [
      { label: "Lecture naïve (16× le préfixe)", visual: bars("Trafic HBM KV lu en un pas de décodage (B = 16)", "Go", 17.5, ["Préfixe relu 16 fois (16 × 1,01 Go)", 16.11, "red"], ["Suffixes uniques (16 × 63 Mo)", 1.01, "amber"], ["Total HBM lu", 17.11, "red"]), operation: "Chaque requête lit ses 8 192 + 512 = 8 704 tokens : 16 × 8 704 × 122 880 o = 17,11 Go (soit 2,14 ms plancher à 8 To/s).", result: "94,1 % de la bande passante HBM est gaspillée à relire 15 fois exactement les mêmes blocs du prompt système." },
      { label: "Cascade BSR FlashInfer", visual: bars("Trafic HBM KV lu avec attention en cascade (B = 16)", "Go", 17.5, ["Préfixe lu 1 fois (tuile dense B=16)", 1.01, "green"], ["Suffixes uniques (16 × 63 Mo)", 1.01, "accent"], ["Total HBM lu", 2.01, "green"]), operation: "Étage 1 : les 16 requêtes forment une tuile Q de 16 lignes contre les 8 192 tokens partagés (1,01 Go lus une seule fois). Étage 2 : chaque requête lit ses 512 tokens uniques (1,01 Go). Fusion exacte `merge_state` en quelques Ko.", result: "Volume HBM ramené de 17,11 Go à 2,01 Go (facteur 8,50×), tout en multipliant par 16 l’intensité arithmétique du préfixe !" },
    ],
    insight: "L’attention en cascade ne fait pas qu’économiser de la capacité (comme PagedAttention/RadixAttention) : elle divise le nombre d’octets lus en HBM pendant chaque pas de décodage.",
    challenge: { question: "Si les 16 requêtes n’ont aucun préfixe en commun (P = 0), quel gain apporte encore FlashInfer ?", answer: "L’attention en cascade ne s’applique plus, mais l’ordonnanceur `plan()` continue d’équilibrer les longueurs inégales entre SM (Split-KV) tout en gardant `run()` dans le graphe CUDA." },
    source: flashinfer,
    code: python("Calculer le facteur de réduction HBM de l’attention en cascade", `B, P, S = 16, 8192, 512
octets_par_tok = 60 * 2 * 8 * 128 * 1  # 60 couches, GQA-8 FP8 = 122 880 o
naif_go = B * (P + S) * octets_par_tok / 1e9
cascade_go = (P + B * S) * octets_par_tok / 1e9
print(f"Naif   : {naif_go:6.2f} Go ({naif_go/8:.2f} ms @ 8 TB/s)")
print(f"Cascade: {cascade_go:6.2f} Go ({cascade_go/8:.2f} ms @ 8 TB/s)")
print(f"Gain   : {naif_go/cascade_go:.2f}x")`, "Naif   :  17.11 Go (2.14 ms @ 8 TB/s)\nCascade:   2.01 Go (0.25 ms @ 8 TB/s)\nGain   : 8.50x", "Modèle analytique du volume KV lu en FP8 ; la fusion `merge_state` ajoute seulement la lecture de deux vecteurs O et deux scalaires LSE par requête et par tête."),
  },
  "attention-eparse-materielle": {
    title: "Mesurer la baisse du trafic HBM en décodage avec NSA (8k → 64k)",
    simple: "En attention dense, doubler le contexte double le temps de lecture KV. Avec NSA, seule la branche comprimée (1/16ᵉ) croît avec le contexte tandis que les blocs sélectionnés et la fenêtre restent constants.",
    real: { title: "Tableau 4 de Native Sparse Attention (arXiv:2502.11089v2, p. 14)", detail: "Avec l = 32, d = 16, n = 16 blocs de l’ = 64 tokens et fenêtre w = 512, les lectures équivalentes passent de 65 536 à 5 632 tokens à 64k contexte (11,6×).", source: nsaPaper },
    setup: "Modèle configuré selon les hyperparamètres du papier NSA (`d = 16`, `n = 16`, `l’ = 64`, `w = 512`). On compare le nombre de tokens KV équivalents lus par pas de décodage à 8k et à 64k contexte.",
    states: [
      { label: "Contexte 8k (4,0×)", visual: bars("Tokens KV équivalents lus par pas à T = 8 192", "tokens", 8500, ["Attention dense (8k)", 8192, "amber"], ["NSA : 512 cmp + 1 024 slc + 512 win", 2048, "green"]), operation: "8 192 / 16 = 512 tokens comprimés + 16 × 64 = 1 024 tokens sélectionnés + 512 tokens de fenêtre = 2 048 tokens équivalents.", result: "Réduction exacte de 8 192 / 2 048 = 4,0× sur le volume mémoire lu." },
      { label: "Contexte 64k (11,6×)", visual: bars("Tokens KV équivalents lus par pas à T = 65 536", "tokens", 66000, ["Attention dense (64k)", 65536, "red"], ["NSA : 4 096 cmp + 1 024 slc + 512 win", 5632, "green"]), operation: "65 536 / 16 = 4 096 tokens comprimés + 1 024 sélectionnés + 512 fenêtre = 5 632 tokens équivalents. Les deux branches fines restent constantes !", result: "Réduction analytique de 65 536 / 5 632 = 11,64× (arrondi à 11,6× au tableau 4, p. 14)." },
    ],
    insight: "Parce que les 16 blocs sélectionnés sont contigus (64 tokens chacun) et partagés au sein de chaque groupe GQA, cette baisse théorique de 11,6× se traduit en accès coalescés sur GPU.",
    challenge: { question: "Quelle est la limite asymptotique du facteur de réduction de NSA lorsque T tend vers l’infini avec un pas de compression d = 16 ?", answer: "T / (T/16 + 1 536) tend vers d = 16× : à très long contexte, c’est la branche comprimée grossière qui finit par dominer les lectures." },
    source: nsaPaper,
    code: python("Reproduire exactement le Tableau 4 de NSA (p. 14)", `d, n, l_prime, w = 16, 16, 64, 512
for label, T in [("8k", 8192), ("16k", 16384), ("32k", 32768), ("64k", 65536)]:
    nsa = T // d + n * l_prime + w
    print(f"{label:3s} | Dense={T:5d} | NSA={nsa:4d} (cmp={T//d:4d}+slc={n*l_prime}+win={w}) | gain={T/nsa:4.1f}x")`, "8k  | Dense= 8192 | NSA=2048 (cmp= 512+slc=1024+win=512) | gain= 4.0x\n16k | Dense=16384 | NSA=2560 (cmp=1024+slc=1024+win=512) | gain= 6.4x\n32k | Dense=32768 | NSA=3584 (cmp=2048+slc=1024+win=512) | gain= 9.1x\n64k | Dense=65536 | NSA=5632 (cmp=4096+slc=1024+win=512) | gain=11.6x", "Chaque ligne retrouve exactement les quatre colonnes du tableau 4 (p. 14) de arXiv:2502.11089v2."),
  },
  "gemm-specialisation-warps": {
    title: "Remplir 256 CU lors d’un GEMM mince (M = 4)",
    simple: "À très petit lot M, découper seulement selon M et N crée trop peu de blocs pour occuper tout le GPU. Split-K multiplie le parallélisme en partageant K.",
    real: { title: "GEMM de décodage sur MI355X (256 CU) ou B300", detail: "Lorsque M = 4 et N = 4 096 avec tuile 128 × 128, la grille 2D ne compte que 1 × 32 = 32 blocs. Diviser K = 8 192 en 8 tranches crée 256 blocs parallèles.", source: cutlass },
    setup: "Projection `[M=4, K=8192] × [K=8192, N=4096]` sur une puce de 256 unités (CU), tuile de sortie 128 × 128.",
    states: [
      { label: "Grille 2D (Split-K = 1)", visual: bars("Unités matérielles actives sur 256 CU", "CU", 256, ["Blocs lancés", 32, "red"], ["CU inactifs", 224, "muted"]), operation: "⌈4/128⌉ × ⌈4096/128⌉ = 1 × 32 = 32 blocs. 87,5 % de la puce reste inactive et ne maintient pas assez d’octets en vol pour saturer 8 To/s.", result: "Débit HBM effectif très inférieur au plafond de 8 To/s." },
      { label: "Split-K = 8", visual: bars("Unités matérielles actives avec Split-K = 8", "CU", 256, ["Blocs lancés", 256, "green"], ["CU inactifs", 0, "muted"]), operation: "Chaque colonne de sortie est calculée par 8 blocs traitant chacun 1 024 éléments de K, puis réduits en FP32 (coût de réduction : 4 × 4 096 × 4 o × 8 = 512 Kio, négligeable face aux 32 Mio de poids FP8).", result: "Les 256 CU lisent la HBM3e simultanément." },
    ],
    insight: "Split-K échange une écriture de sommes partielles minuscule contre un gain massif d’occupation mémoire aux petits lots M.",
    challenge: { question: "À partir de quel M (avec N = 4 096, tuile 128 × 128) la grille 2D seule atteint-elle 256 blocs ?", answer: "Il faut ⌈M/128⌉ × 32 ≥ 256, soit ⌈M/128⌉ ≥ 8, donc M > 896 (ou M = 1 024 pour 8 lignes pleines de tuiles)." },
    source: cutlass,
    code: python("Dimensionner Split-K pour couvrir 256 CU", `import math
M, N, cus = 4, 4096, 256
tuiles_2d = math.ceil(M / 128) * math.ceil(N / 128)
for split_k in (1, 4, 8):
    blocs = tuiles_2d * split_k
    print(f"split_k={split_k} blocs={blocs:3d} couverture={min(1.0, blocs/cus):.1%}")`, "split_k=1 blocs= 32 couverture=12.5%\nsplit_k=4 blocs=128 couverture=50.0%\nsplit_k=8 blocs=256 couverture=100.0%", "Un Split-K de 8 suffit ici à couvrir 100 % des 256 CU pour un lot de 4 tokens."),
  },
  "attention-decode-splitkv-mla": {
    title: "Réduire 64k tokens de cache KV avec Split-KV puis MLA",
    simple: "Split-KV accélère la lecture en parallélisant sur la puce ; MLA réduit directement la quantité d’octets à lire.",
    real: { title: "Table 1 de DeepSeek-V2 (p. 9) et équilibrage FlashInfer (p. 7)", detail: "DeepSeek-V2 ramène le cache à `(d_c + d_h^R) = 576` éléments par couche, équivalent à GQA-2,25. FlashInfer découpe et équilibre ensuite ces lectures entre SM.", source: mlaPaper },
    setup: "1 séquence de 65 536 tokens, 60 couches, précision FP8 (1 octet/élément), bande passante idéale 8 To/s. On compare GQA-8 (8 têtes KV × d=128 × 2 = 2 048 élém/couche) à MLA (576 élém/couche).",
    states: [
      { label: "GQA-8 FP8 (64k tok)", visual: bars("Volume KV lu par pas de décodage (60 couches)", "Gio", 10, ["GQA-8 FP8", 7.5, "amber"], ["MLA FP8 (absorbé)", 2.11, "green"]), operation: "GQA-8 : 65 536 × 60 × 2 048 × 1 B = 8,05 Go (7,50 Gio). Plancher à 8 To/s : 1,01 ms pour la seule lecture KV d’un utilisateur.", result: "Le débit d’attention est borné par ces 8,05 Go même avec un Split-KV parfait." },
      { label: "MLA FP8 absorbé (64k tok)", visual: matrix("Impact combiné de MLA et Split-KV", ["GQA-8 FP8", "MLA FP8 absorbé"], ["Éléments / couche / tok", "2 048", cell("576 (−71,9 %)", "green")], ["Volume lu (60 couches)", "8,05 Go", cell("2,26 Go", "green")], ["Plancher lecture à 8 To/s", "1,01 ms", cell("0,28 ms (3,56×)", "green")]), operation: "MLA : 65 536 × 60 × 576 × 1 B = 2,26 Go (2,11 Gio), divisant le trafic KV par 3,56 face à GQA-8 (et par 56,9 face à MHA-128).", result: "À 64k tokens, le plancher de lecture KV passe sous 0,3 ms et libère 3,5× plus de concurrence en HBM." },
    ],
    insight: "Split-KV ne réduit pas les octets lus : il évite de laisser des SM/CU inactifs pendant la lecture. MLA réduit physiquement les octets stockés et transférés.",
    challenge: { question: "Pourquoi l’absorption MLA ne réduit-elle pas la latence si le moteur exécute MLA en décompressant K et V avant l’attention ?", answer: "Si le moteur décompresse K et V à chaque pas de décodage pour appeler un noyau standard, il relit ou matérialise les 128 têtes complètes et perd le gain de bande passante mémoire." },
    source: mlaPaper,
    code: python("Comparer les octets KV et le plancher HBM (GQA-8 vs MLA)", `T, L = 65536, 60
for nom, elems in [("MHA-64", 2*64*128), ("GQA-8", 2*8*128), ("MLA-576", 576)]:
    gb = T * L * elems / 1e9  # FP8 = 1 octet
    ms = gb / 8000 * 1000     # 8 TB/s
    print(f"{nom:8s}: {gb:6.2f} Go -> plancher {ms:.2f} ms")`, "MHA-64  :  64.42 Go -> plancher 8.05 ms\nGQA-8   :   8.05 Go -> plancher 1.01 ms\nMLA-576 :   2.26 Go -> plancher 0.28 ms", "Ces chiffres sont des planchers d’octets KV en FP8 à 8 To/s, avant tables de pages, échelles et autres opérateurs."),
  },
  "noyaux-moe-groupes": {
    title: "Lot global vs lot effectif par expert dans un MoE",
    simple: "Diviser un lot entre 256 experts réduit drastiquement le nombre de jetons vus par chaque GEMM d’expert.",
    real: { title: "Routage 256 experts, top-8 en décodage et en prefill", detail: "Avec E = 256 et k = 8, chaque expert ne reçoit que 8/256 = 1/32ᵉ du lot global en moyenne (et encore moins ou plus selon le déséquilibre de routage).", source: moeSel },
    setup: "Modèle MoE à E = 256 experts, top-8, poids MXFP4 sur MI355X (point de crête Roofline M* ≈ 335 jetons par expert ; sur B300 NVFP4 13,5–15 PF, M* atteint ≈ 475–527 jetons). On compare un décodage de 64 requêtes à un prefill de 16 384 jetons.",
    states: [
      { label: "Décodage (M = 64)", visual: bars("Jetons moyens par expert (seuil MI355X MXFP4 ≈ 335)", "jetons", 520, ["Décodage M=64 (k=8, E=256)", 2, "red"], ["Prefill M=16 384", 512, "green"]), operation: "M_expert = (64 × 8) / 256 = 2 jetons. Même avec un GEMM groupé parfait, chaque expert lit toute sa matrice de poids pour seulement 2 vecteurs.", result: "Régime purement limité par la bande passante HBM des poids d’experts." },
      { label: "Prefill (M = 16 384)", visual: matrix("Passage du régime mémoire au régime calcul", ["Décodage M=64", "Prefill M=16 384"], ["Jetons totaux routés (M×k)", "512", "131 072"], ["Moyenne par expert", cell("2 (HBM-bound)", "amber"), cell("512 (Compute-bound)", "green")], ["Noyau optimal", "Masked Grouped GEMM + Graph", "Contiguous Grouped GEMM"]), operation: "M_expert = (16 384 × 8) / 256 = 512 jetons > 335 (et même au-dessus du seuil HGX B300 NVFP4 de 475). Les experts dépassent le point de crête et saturent les Tensor/Matrix Cores.", result: "Le même modèle demande deux familles de noyaux MoE (latence vs débit) selon la phase." },
    ],
    insight: "Un lot de 64 requêtes peut sembler « grand » pour l’attention dense mais reste minuscule (M_expert = 2) pour les experts routés d’un grand MoE.",
    challenge: { question: "Si un expert « chaud » reçoit 4× plus de jetons que la moyenne lors d’un prefill EP8, quel effet observe-t-on sur la trace GPU ?", answer: "Le rang hébergeant cet expert chaud termine son GEMM groupé beaucoup plus tard que les sept autres rangs, qui restent bloqués à attendre dans l’All-to-All de retour (`combine`)." },
    source: moeSel,
    code: python("Calculer M_expert pour plusieurs tailles de lot", `E, k = 256, 8
for M in (1, 16, 64, 1024, 16384):
    print(f"M={M:5d} -> M_expert={M*k/E:6.2f} ({'Compute' if M*k/E >= 335 else 'HBM-bound'})")`, "M=    1 -> M_expert=  0.03 (HBM-bound)\nM=   16 -> M_expert=  0.50 (HBM-bound)\nM=   64 -> M_expert=  2.00 (HBM-bound)\nM= 1024 -> M_expert= 32.00 (HBM-bound)\nM=16384 -> M_expert=512.00 (Compute)", "Ce calcul suppose un routage uniforme face au seuil MI355X MXFP4 (M* ≈ 335) ; un déséquilibre réel crée à la fois des experts vides et des experts surchargés."),
  },
  "megakernels-noyaux-persistants": {
    title: "Quantifier la taxe de frontières sur un décodage rapide",
    simple: "Lorsque le calcul d’un token approche la milliseconde, quelques microsecondes perdues entre chaque noyau représentent une part majeure du temps total.",
    real: { title: "Blog ROCm AMD sur le megakernel de décodage", detail: "En supprimant les vidages de grille entre opérateurs successifs et en gardant les petites activations dans les caches L2/MALL, un megakernel réduit fortement la latence mono-utilisateur.", source: mega },
    setup: "Décodage mono-utilisateur d’un modèle 60 couches : 5 noyaux par couche = 300 lancements/token. Travail GPU utile = 1,00 ms. On compare : mode eager (10 µs de trou CPU/lancement), graphe CUDA/HIP (2 µs de barrière de grille/noyau) et megakernel (1 lancement, 0,10 ms de synchro interne).",
    states: [
      { label: "Eager vs Graphe", visual: bars("Durée par token (1,00 ms de travail utile)", "ms", 4.2, ["Eager (300 × 10 µs)", 4.0, "red"], ["Graphe (300 × 2 µs)", 1.6, "amber"], ["Megakernel (1 grille)", 1.1, "green"]), operation: "Eager : 1,0 + 3,0 = 4,0 ms (250 tok/s). Graphe : 1,0 + 0,6 = 1,6 ms (625 tok/s). Megakernel : 1,0 + 0,1 = 1,1 ms (909 tok/s).", result: "Le graphe supprime la majeure partie de l’attente CPU ; le megakernel récupère ensuite les 0,5 ms de barrières de grille restantes." },
      { label: "Effet à fort lot (M = 64)", visual: bars("Même taxe sur un pas de 12 ms (lot M = 64)", "ms", 16, ["Graphe (12 + 0,6 ms)", 12.6, "green"], ["Megakernel (12 + 0,1 ms)", 12.1, "green"]), operation: "À M = 64, le travail utile passe à 12 ms : les 0,5 ms économisées ne représentent plus que 4 % du pas.", result: "Plus le lot augmente, moins le megakernel apporte de gain face à des noyaux spécialisés modulaires." },
    ],
    insight: "Le megakernel est une optimisation chirurgicale de latence à très faible concurrence, pas un remplaçant universel pour le débit de masse.",
    challenge: { question: "Pourquoi un megakernel est-il beaucoup plus difficile à combiner avec des adaptateurs Multi-LoRA dynamiques ?", answer: "Chaque requête d’un lot pouvant appeler un adaptateur de rang différent, le graphe d’exécution n’est plus fixe et la pression registres/LDS explose si on tente d’incorporer tous les chemins dans une seule grille." },
    source: mega,
    code: python("Comparer le débit théorique Eager vs Graphe vs Megakernel", `utile_ms, noyaux = 1.0, 300
for nom, taxe_ms in [("Eager", noyaux*0.010), ("Graphe", noyaux*0.002), ("Megakernel", 0.10)]:
    total = utile_ms + taxe_ms
    print(f"{nom:10s}: {total:.2f} ms -> {1000/total:6.1f} tok/s")`, "Eager     : 4.00 ms ->  250.0 tok/s\nGraphe    : 1.60 ms ->  625.0 tok/s\nMegakernel: 1.10 ms ->  909.1 tok/s", "Exemple pédagogique montrant pourquoi le même GPU triple de vitesse apparente sans changer la bande passante HBM."),
  },
  "noyaux-ssm-etat-recurrent": {
    title: "Comparer croissance du cache KV et état SSM constant avec snapshots",
    simple: "Une couche Mamba-2 garde une taille constante avec la longueur du contexte, mais chaque instantané de préfixe ou de spéculation duplique son état FP32.",
    real: { title: "Modèles hybrides de l’atlas (Nemotron 3, Qwen 3.8/4)", detail: "Les couches Mamba-2 / GDN maintiennent un état récurrent en FP32 et un petit tampon Conv1D. Leurs noyaux SSD exploitent les Tensor Cores au prefill et travaillent en O(1) au décodage.", source: mamba2 },
    setup: "Une couche Mamba-2 (H = 64 têtes, N = 128 état, P = 64 dim tête, FP32 = 4 octets) face à une couche GQA-8 (d = 128, FP8 = 1 octet). On compare à 4 096 puis 131 072 tokens.",
    states: [
      { label: "Contexte 4k tokens", visual: bars("Empreinte mémoire d’une couche par requête", "Mio", 260, ["Mamba-2 (1 état FP32)", 2.0, "accent"], ["Mamba-2 (+ 4 snapshots)", 10.0, "amber"], ["GQA-8 FP8 (4k tok)", 8.0, "green"]), operation: "État SSM : 64 × 128 × 64 × 4 B = 2,0 Mio (constant). GQA-8 FP8 à 4k : 4 096 × 2 × 8 × 128 × 1 B = 8,0 Mio.", result: "À court contexte, sauvegarder de nombreux snapshots SSM peut coûter autant que le cache KV d’une couche GQA." },
      { label: "Contexte 128k tokens", visual: bars("Empreinte mémoire d’une couche à 128k tokens", "Mio", 260, ["Mamba-2 (1 état FP32)", 2.0, "green"], ["Mamba-2 (+ 4 snapshots)", 10.0, "green"], ["GQA-8 FP8 (128k tok)", 256.0, "red"]), operation: "À 131 072 tokens, GQA-8 FP8 atteint 256 Mio par couche, tandis que Mamba-2 reste à 2 Mio (ou 10 Mio avec 4 snapshots).", result: "À long contexte, l’état constant O(1) divise la mémoire de cette couche par 25 à 128×." },
    ],
    insight: "L’avantage mémoire des couches SSM/GDN devient massif aux longs contextes, à condition de borner le nombre de snapshots FP32 conservés pour le cache de préfixes.",
    challenge: { question: "Pourquoi l’état SSM est-il stocké en FP32 plutôt qu’en FP8 comme les poids ?", answer: "L’état récurrent accumule de façon multiplicative des milliers de pas successifs ; une erreur d’arrondi FP8 s’amplifie au fil de la séquence et dégrade la mémoire longue." },
    source: mamba2,
    code: python("Calculer l’empreinte Mamba-2 FP32 vs GQA-8 FP8 par couche", `ssm_mib = 64 * 128 * 64 * 4 / (1024**2)
for T in (4096, 32768, 131072):
    gqa_mib = T * 2 * 8 * 128 * 1 / (1024**2)
    print(f"T={T:6d} -> SSM={ssm_mib:.1f} Mio | GQA-8 FP8={gqa_mib:5.1f} Mio | ratio={gqa_mib/ssm_mib:5.1f}x")`, "T=  4096 -> SSM=2.0 Mio | GQA-8 FP8=  8.0 Mio | ratio=  4.0x\nT= 32768 -> SSM=2.0 Mio | GQA-8 FP8= 64.0 Mio | ratio= 32.0x\nT=131072 -> SSM=2.0 Mio | GQA-8 FP8=256.0 Mio | ratio=128.0x", "Le calcul porte sur une seule couche et exclut le petit tampon Conv1D et les éventuels snapshots de préfixe."),
  },
}

export const guides: Record<string, VisualGuide> = {
  "pile-rocm-hip-aiter-ck": {
    title: "Empilement logiciel d’un appel vLLM sur MI355X",
    source: rocmVllm,
    steps: [
      { label: "Quatre couches ROCm", visual: lanes("Du modèle Python au silicium gfx950", ["Moteur", "vLLM / SGLang", "rocm.py"], ["Opérateurs", "AITER v0.1.32", "ASM .co / CK / hipBLASLt"], ["Runtime", "HIP + ROCr", cell("CDNA4 MFMA", "green")]), explanation: "AITER joue sur AMD le rôle combiné de FlashInfer et CUTLASS en choisissant l’implémentation la plus rapide pour `gfx942`/`gfx950`." },
      { label: "Effet du connecteur KV", visual: matrix("Sélection d’attention GQA sur MI355X", ["Backend retenu"], ["Sans KV Connector", "ROCM_ATTN"], ["Avec NIXL / MoriIO + AITER", cell("ROCM_AITER_FA", "green")], ["Avec NIXL sans AITER", cell("TRITON_ATTN", "amber")]), explanation: "Activer la désagrégation P/D désactive `ROCM_ATTN` ; la présence d’AITER devient alors déterminante." },
    ],
  },
  flashinfer: {
    title: "Suivre un lot irrégulier dans FlashInfer (BSR → cascade → plan/run)",
    source: flashinfer,
    steps: [
      { label: "1 · Unifier en BSR", visual: matrix("Même représentation creuse par blocs pour trois caches", ["Structure logique", "Encodage BSR FlashInfer"], ["Prefill ragged", "Séquences contiguës de longueurs variables", "Blocs denses par segment"], ["PagedAttention (vLLM)", "Pages physiques disjointes", "Indices de colonnes = table de pages"], ["RadixAttention (SGLang)", "Arbre de préfixes partagés", cell("Préfixe dense + suffixes creux", "green")]), explanation: "Exprimer tous les formats KV comme une matrice BSR permet d’utiliser un seul générateur de noyaux JIT." },
      { label: "2 · Factoriser le préfixe", visual: lanes("Attention en cascade · B = 16 requêtes", ["Étage 1 (préfixe 8k)", "Q[16, d] × KV_partagé[8k]", cell("1 seule lecture HBM", "green")], ["Étage 2 (suffixes 512)", "16 suffixes propres", "merge_state (LSE exact)"]), explanation: "Le préfixe partagé est traité comme une tuile GEMM dense puis combiné aux suffixes sans perte numérique." },
      { label: "3 · Planifier hors graphe", visual: lanes("Patron Inspector-Executor (Listing 1, p. 8)", ["CPU (par itération)", "attn.plan(seqlens)", "Écrit tampon workspace fixe"], ["GPU (CUDA Graph)", cell("g.replay() → L × attn.run()", "green"), "0 recapture de graphe"]), explanation: "Les longueurs de séquences changent à chaque token tout en rejouant le même graphe CUDA pour les L couches." },
      { label: "4 · Situer CUDA vs ROCm", visual: matrix("Choix de bibliothèque selon l’accélérateur", ["NVIDIA Blackwell (B300)", "AMD MI355X (gfx950)"], ["Attention & MLA", cell("FlashInfer v0.7.7 / FA4", "green"), "AITER (ASM .co / CK)"], ["Cache JIT KServe", "FLASHINFER_WORKSPACE_BASE", "AITER_JIT_DIR"]), explanation: "FlashInfer cible uniquement CUDA ; sur AMD CDNA4, la même fonction d’exécution est portée par AITER." },
    ],
  },
  "attention-eparse-materielle": {
    title: "Décomposer les trois branches et le groupement GQA de NSA",
    source: nsaPaper,
    steps: [
      { label: "Trois branches à portes", visual: lanes("Sortie o_t* = Σ g_c · Attn(q_t, K_c, V_c)", ["Branche cmp", "Blocs l=32, pas d=16", "Contexte global"], ["Branche slc", cell("Top-16 blocs × 64 tok", "green"), "Détails saillants"], ["Branche win", "512 derniers tokens", "Syntaxe locale"]), explanation: "Les trois vues se complètent et sont pondérées par des portes apprises par tête et par position." },
      { label: "Aligner sur le GPU", visual: matrix("Pourquoi le noyau Triton NSA sature les Tensor Cores", ["Sparsité par token isolé", "NSA (groupes GQA + blocs 64)"], ["Accès HBM", cell("Éparpillés (non coalescés)", "red"), cell("Blocs contigus de 64 tokens", "green")], ["Têtes Q chargées", "1 tête isolée (faible intensité)", cell("Tout le groupe GQA en SRAM", "green")]), explanation: "Partager les blocs sélectionnés au sein d’un groupe GQA amortit chaque lecture HBM sur toutes les têtes du groupe (Fig. 3, p. 9)." },
    ],
  },
  "gemm-specialisation-warps": {
    title: "De la tuile statique au GEMM persistant spécialisé",
    source: cutlass,
    steps: [
      { label: "Spécialiser les warps", visual: lanes("Rôles au sein d’un bloc Blackwell", ["Warp Producteur", "TMA GMEM → SMEM", "mbarrier"], ["Warp Consommateur", cell("tcgen05.mma → TMEM", "green"), "Épilogue fusionné"]), explanation: "Chaque warp garde un rôle dédié sans interrompre l’unité matricielle pour calculer des adresses." },
      { label: "Adapter au petit lot", visual: matrix("Choix d’ordonnancement selon M", ["Stratégie"], ["M grand (prefill)", "Persistant + Ping-Pong"], ["M petit (décodage)", cell("Split-K / Stream-K", "green")]), explanation: "Découper K évite de laisser 80 % des SM ou CU inactifs sur un petit lot." },
    ],
  },
  "attention-decode-splitkv-mla": {
    title: "Paralléliser et comprimer le décodage d’attention",
    source: flashinfer,
    steps: [
      { label: "Deux étages Split-KV", visual: lanes("Une tête · 64k tokens en 4 segments", ["Stage 1 (parallèle)", "Seg 0 → (O₀, LSE₀)", "Seg 1 → (O₁, LSE₁)", "Seg 2 → (O₂, LSE₂)", "Seg 3 → (O₃, LSE₃)"], ["Stage 2 (combine)", cell("Fusion log-sum-exp exacte → O", "green")]), explanation: "Découper la longueur de contexte multiplie le nombre de blocs et sature les 8 To/s de HBM3e." },
      { label: "Comprimer par MLA", visual: bars("Éléments cachés par couche et par token (DeepSeek-V2)", "éléments", 4096, ["GQA-8 (d=128)", 2048, "amber"], ["MLA (d_c=512 + d_R=64)", 576, "green"]), explanation: "L’absorption matricielle lit directement le vecteur latent de 576 éléments au lieu de 2 048." },
    ],
  },
  "noyaux-moe-groupes": {
    title: "Chaîne d’exécution d’un noyau MoE fusionné",
    source: moeSel,
    steps: [
      { label: "Router puis regrouper", visual: lanes("Du jeton à l’expert", ["Jetons [T, H]", "Top-K", "Tri par expert", cell("Padding / Masque", "accent")]), explanation: "Regrouper les jetons contigus par expert permet d’exécuter tous les experts dans un seul GEMM groupé." },
      { label: "Fusionner entre deux GEMM", visual: lanes("Cœur MoE", ["Grouped GEMM 1 (Gate+Up)", cell("SwiGLU + Quant FP8/FP4", "green"), "Grouped GEMM 2 (Down)", "Unpermute pondéré"]), explanation: "Quantifier dynamiquement en sortie d’activation évite un aller-retour BF16 complet en HBM." },
    ],
  },
  "megakernels-noyaux-persistants": {
    title: "Remplacer 300 barrières de grille par une grille persistante",
    source: mega,
    steps: [
      { label: "Identifier la taxe", visual: bars("Décomposition d’un pas à 1,6 ms (graphe)", "ms", 2.0, ["Travail HBM/calcul utile", 1.0, "accent"], ["300 frontières de noyaux", 0.6, "amber"]), explanation: "À très faible concurrence, les frontières entre noyaux pèsent presque autant que le calcul." },
      { label: "Fusionner la grille", visual: lanes("Megakernel persistant", ["1 lancement", "File de tâches GPU", cell("Synchro fine par tuile", "green"), "Activations chaudes en L2/MALL"]), explanation: "Les unités de calcul restent actives en continu sur l’ensemble des couches du pas." },
    ],
  },
  "noyaux-ssm-etat-recurrent": {
    title: "Dualité SSD : matrices en prefill, état O(1) en décodage",
    source: mamba2,
    steps: [
      { label: "Prefill par blocs (SSD)", visual: lanes("Séquence T découpée en blocs Q", ["Intra-bloc (BMM)", "État de fin de bloc", "Scan court T/Q", cell("Hors-diagonale (BMM)", "green")]), explanation: "La quasi-totalité des opérations de prefill passe sur les Tensor/Matrix Cores en O(TN²)." },
      { label: "Décodage en état fixe", visual: matrix("Mémoire requise par couche", ["Attention GQA", "Mamba-2 / GDN"], ["Croissance en T", "Linéaire O(T)", cell("Constante O(1)", "green")], ["Précision de l’état", "BF16 / FP8 / NVFP4", "FP32 (+ snapshots si préfixe)"]), explanation: "L’état récurrent n’allonge pas avec T mais impose une gestion explicite des instantanés." },
    ],
  },
}
