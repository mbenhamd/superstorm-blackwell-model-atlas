import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"
import type { Lesson, Purpose } from "../types"
import { bars, cell, lanes, matrix, python, ref, time } from "../ateliers/hardware-visuals"

const deepep = ref("KRN-DEEPEP-REPO", "DeepSeek DeepEP, noyaux All-to-All haut débit (NVLink/RDMA) et basse latence (NVSHMEM/IBGDA).")
const nccl = ref("TOPR-NCCL-ENV", "NVIDIA NCCL, NVLS SHARP (NCCL_NVLS_ENABLE) et allocation virtuelle.")
const rccl = ref("AAC-RCCL", "AMD ROCm rccl-tests, all_reduce_perf et alltoall_perf sur xGMI/RDMA.")
const nsys = ref("ACA-EXEC-NSIGHT-SYSTEMS", "NVIDIA Nsight Systems, traces chronologiques CPU/GPU et CorrID.")
const ncu = ref("ACA-EXEC-NSIGHT-COMPUTE", "NVIDIA Nsight Compute, Roofline, Memory Chart et raisons d’attente.")
const rocprof = ref("KRN-AMD-ROCPROF-SDK", "AMD ROCprofiler-SDK, rocprofv3 (HIP/RCCL/Perfetto/ATT et --attach).")
const roccomp = ref("KRN-AMD-ROCPROF-COMPUTE", "AMD rocprof-compute (Omniperf), compteurs matériels et Roofline MI300/MI355X.")
const llmdRel = ref("KRN-LLMD-REL", "llm-d v1.1.0, inférence distribuée Kubernetes/OpenShift (EPP, vLLM et NIXL).")
const llmdDocs = ref("KRN-LLMD-DOCS", "Documentation d’architecture llm-d, InferencePool, EPP et désagrégation P/D.")
const nixl = ref("KRN-NIXL-REL", "NVIDIA NIXL v1.6.0, transferts KV point-à-point asynchrones sur UCX/RDMA/NVLink.")
const kserve = ref("KSLLM", "KServe LLMInferenceService, intégration contrôle/routage sur Kubernetes et OpenShift.")
const ocpScc = ref("KRN-OCP-SCC-API", "OpenShift API security/v1, SecurityContextConstraints (capacités, IPC, volumes et périphériques).")
const amdOp = ref("KRN-AMD-GPU-OP", "AMD GPU Operator pour Kubernetes et OpenShift (pilotes, device plugin, métriques).")
const nvOp = ref("KRN-NVIDIA-GPU-OP-REPO", "NVIDIA GPU Operator pour Kubernetes et OpenShift.")
const rocmVllm = ref("KRN-VLLM-ROCM-DISPATCH", "vLLM v0.35.0, rocm.py, exclusion de ROCM_ATTN avec connecteur KV.")
const vattnPaper = { id: "KRN-VATTENTION-PAPER", at: "vAttention, arXiv:2405.04437v3, §3 p. 4, §5.2 p. 6, tableau 6 p. 10 et tableau 8 p. 13.", page: 6 }

export const lessons: Lesson[] = [
  {
    id: "noyaux-collectifs-chevauchement",
    chapter: "materiel",
    title: "Collectives GPU et chevauchement calcul/communication",
    question: "Comment cacher le coût d’un AllReduce TP8 ou d’un All-to-All MoE derrière le calcul utile ?",
    definition: "À l’intérieur d’un nœud 8×B300 (NVLink 5 / NVSwitch) ou 8×MI355X (maillage 7× xGMI), les petits messages de décodage contournent les algorithmes en anneau pour utiliser des noyaux P2P directs en 1 ou 2 sauts, la réduction dans le commutateur (NVLS SHARP) ou la fusion `AllReduce + RMSNorm`. Pour le parallélisme d’experts (EP), des bibliothèques spécialisées (DeepEP sur CUDA, RCCL/MORI sur ROCm) combinent transferts directs et chevauchement par double micro-lot (Two-Batch Overlap).",
    steps: [
      { label: "Distinguer latence et bande passante", detail: "Un anneau (Ring AllReduce) sur 8 GPU traverse 2 × (8 − 1) = 14 sauts : idéal pour 64 Mio en prefill, trop lent pour 32 Kio en décodage. Un noyau P2P 1-shot ou NVLS SHARP réduit la latence à 1 saut matériel.", lesson: "collectives" },
      { label: "Fusionner AllReduce et RMSNorm", detail: "Le noyau qui termine la somme des contributions distantes garde le vecteur en registres, ajoute le résidu et calcule la normalisation avant d’écrire en HBM, économisant deux trajets HBM par couche." },
      { label: "Chevaucher en double micro-lot (TBO)", detail: "En EP, couper un grand lot en deux micro-lots A et B permet d’exécuter le dispatch All-to-All de A sur le flux réseau pendant que le flux calcul traite l’attention de B." },
    ],
    example: "Sur un modèle 60 couches en TP8, deux AllReduce par couche représentent 120 collectives par token. Passer de 25 µs à 10 µs par collective (P2P / NVLS + fusion RMSNorm) libère 1,80 ms par token généré.",
    caveat: "Le double micro-lot (TBO) améliore le débit à forte concurrence mais nuit au décodage mono-utilisateur, où couper un lot minuscule dégrade l’efficacité des GEMM et double les lancements.",
    aliases: ["NVLS", "SHARP", "DeepEP", "NVSHMEM", "IBGDA", "MORI", "QuickReduce", "Two-Batch Overlap", "xGMI", "AllReduce fusionné"],
    related: ["collectives", "nvlink", "ep", "noyaux-moe-groupes", "rdma-gpudirect"],
    sources: [deepep, nccl, rccl],
  },
  {
    id: "profilage-nsight-rocprof",
    chapter: "materiel",
    title: "Diagnostiquer un noyau : Nsight Compute vs rocprofv3 / rocprof-compute",
    question: "Comment passer d’une latence décevante au compteur matériel exact sur NVIDIA et sur AMD ?",
    definition: "Le profilage GPU suit toujours deux étages distincts. L’étage chronologique (Nsight Systems `nsys` sur CUDA ; `rocprofv3` + Perfetto sur ROCm) révèle les trous CPU, les graphes et les attentes réseau. L’étage noyau (Nsight Compute `ncu` sur CUDA ; `rocprof-compute` / Omniperf sur ROCm) rejoue un noyau ciblé pour mesurer son taux Speed-of-Light (calcul vs HBM), ses conflits de banques, son occupation et son éventuel register spilling.",
    steps: [
      { label: "1 · Capturer la chronologie en régime établi", detail: "Toujours exclure le chargement des poids et le warmup. Sur NVIDIA, utiliser `--capture-range=cudaProfilerApi` ; sur AMD, `rocprofv3 --attach <PID>` permet d’observer un worker déjà chaud pendant 2 secondes à condition que le processus cible ait été lancé avec `ROCP_TOOL_ATTACH=1` (et permission `ptrace`).", lesson: "profilage-gpu" },
      { label: "2 · Isoler 1 à 3 noyaux dominants", detail: "Ne jamais lancer `ncu --set full` ni `rocprof-compute` sur une boucle de 10 000 noyaux : filtrer par nom (`--kernel-name` ou `-k`) et limiter à quelques lancements." },
      { label: "3 · Lire le triptyque SOL / Mémoire / Attentes", detail: "Si Calcul SOL ≥ 65 % : limité calcul. Si HBM SOL ≥ 70 % : limité bande passante. Si les deux sont bas (< 50 %) : inspecter `local_op`/`SCRATCH` (spill), banques SMEM/LDS, taille de grille et raisons d’attente de warp/wavefront." },
    ],
    example: "Un noyau GEMM annoncé en NVFP4/MXFP4 mais affichant 80 % de HBM SOL et 15 % de Calcul SOL à M = 1024 révèle souvent un repli W4A16/BF16, un mauvais alignement d’échelles ou un spill de registres : inspecter immédiatement le nom de symbole exact.",
    caveat: "Sur OpenShift, les compteurs matériels (`ncu`, `rocprof-compute`) sont bloqués par le SCC `restricted-v2` par défaut. Réserver ce profilage à un espace de qualification dédié muni d’un SCC contrôlé.",
    aliases: ["Nsight Compute", "ncu", "rocprofv3", "rocprof-compute", "Omniperf", "Perfetto", "SOL", "ATT", "triage"],
    related: ["profilage-gpu", "registres-occupation-spill", "bande-passante", "openshift-noyaux-gpu"],
    sources: [nsys, ncu, rocprof, roccomp, ocpScc],
  },
  {
    id: "llm-d",
    chapter: "plateforme",
    title: "llm-d : inférence distribuée sur Kubernetes et OpenShift",
    question: "Comment router une requête vers le pod qui détient déjà son cache KV ou séparer prefill et decode sur OpenShift ?",
    definition: "`llm-d` (v1.1.0, projet CNCF Sandbox soutenu notamment par Red Hat, Google, IBM et NVIDIA) est une pile d’inférence distribuée native Kubernetes/OpenShift. Elle assemble l’extension Gateway API Inference Extension (Endpoint Picker `EPP`), des moteurs `vLLM` (extensible à SGLang), et la bibliothèque `NIXL` pour le routage conscient du cache de préfixes et la désagrégation prefill/decode (P/D), en intégration directe avec `KServe` (`LLMInferenceService`).",
    steps: [
      { label: "Scorer les pods avec l’EPP", detail: "Un proxy L7 (Envoy / kgateway) interroge l’Endpoint Picker (`EPP`) en gRPC `ext-proc`. L’EPP lit les métriques temps réel de vLLM (file d’attente, taux KV, localisation des préfixes) pour choisir la réplique optimale dans un `InferencePool`.", lesson: "cache-prefixe" },
      { label: "Désagréger Prefill et Decode via NIXL", detail: "Lorsque la charge le justifie, l’EPP envoie d’abord le prompt vers un pod Prefill (P), puis le pod Decode (D) tire directement les blocs KV depuis la HBM de P en RDMA asynchrone via `NixlConnector` (NIXL v1.6.0).", lesson: "desagregation-pd" },
      { label: "Articuler avec KServe obligatoire", detail: "Dans l’infrastructure cible, **KServe reste obligatoire** : `LLMInferenceService` orchestre le cycle de vie, les sondes et le routage des pools P et D sur OpenShift, tandis que les versions installées sur le cluster réel restent à confirmer.", lesson: "kserve" },
    ],
    example: "Sur 4 répliques vLLM, un équilibrage aléatoire disperse les tours d’un agent de code (25 % de chance de retrouver le préfixe système de 16k tokens). Le routage EPP conscient du préfixe concentre les tours de la même session sur la réplique chaude, évitant de recalculer les 16k tokens à chaque appel d’outil.",
    caveat: "Activer un connecteur KV (`NixlConnector` / `MooncakeConnector`) impose la compatibilité de disposition mémoire KV entre P et D, des interfaces RDMA rapides (SR-IOV/Multus sur OpenShift), et exclut `ROCM_ATTN` sur AMD vLLM v0.35.0 (lignes 532–535 de `rocm.py`), imposant AITER pour éviter un repli sur `TRITON_ATTN`.",
    aliases: ["llm-d", "EPP", "Endpoint Picker", "InferencePool", "Gateway API Inference Extension", "NIXL", "NixlConnector"],
    related: ["kserve", "desagregation-pd", "nvidia-dynamo", "openshift-noyaux-gpu", "vllm", "flashinfer"],
    figures: [
      {
        file: "figures/kv-architecture-systeme.svg",
        alt: "Paysage complet du cache KV : compression de modèle, virtualisation sur nœud et transfert désagrégé llm-d / NIXL / Mooncake sous KServe.",
        caption: "Articulation entre compression KV (MLA/SSM), gestion sur nœud (PagedAttention, vAttention, RadixAttention, FlashInfer BSR) et routage/transfert distribué llm-d EPP + NIXL.",
        credit: "Schéma original de l’Académie, d’après la documentation llm-d v1.1.0, NIXL v1.6.0, Mooncake et vLLM v0.35.0.",
      },
    ],
    sources: [llmdRel, llmdDocs, nixl, kserve, rocmVllm],
  },
  {
    id: "vattention-memoire-virtuelle",
    chapter: "materiel",
    title: "vAttention : cache KV virtuellement contigu par CUDA VMM",
    question: "Comment éliminer la fragmentation du cache KV sans réécrire les noyaux d’attention pour lire une table de pages ?",
    definition: "PagedAttention élimine la fragmentation en gérant des tables de blocs en espace utilisateur, ce qui oblige chaque noyau d’attention à traduire les indices de pages à la volée. vAttention (ASPLOS 2025, arXiv:2405.04437v3) délègue cette indirection au matériel MMU du GPU via les API CUDA Virtual Memory Management (`cuMemAddressReserve`, `cuMemCreate`, `cuMemMap`) : chaque requête voit un tenseur KV virtuellement contigu tandis que des pages physiques ne sont mappées qu’à la demande.",
    steps: [
      { label: "Réserver l’adresse virtuelle", detail: "Au démarrage, `cuMemAddressReserve` réserve de grandes plages d’adresses virtuelles contiguës par requête et par couche — sans consommer un seul octet de HBM physique (§5.2, p. 6).", lesson: "cache-pagine" },
      { label: "Mapper la HBM à la demande", detail: "À mesure que la séquence grandit, un fil d’arrière-plan hors chemin critique alloue des pages physiques (`cuMemCreate`) et les relie à la plage virtuelle (`cuMemMap`), masquant la latence de mappage derrière le calcul GPU." },
      { label: "Exécuter des noyaux denses natifs", detail: "Les noyaux FlashAttention ou FlashInfer denses lisent directement des tenseurs contigus sans indirection logicielle de table de blocs, améliorant le débit de prefill 192k de 1,24 à 1,26× face à FA2 paginé (§7.1 / Fig. 7 et tableau 6, p. 10).", lesson: "flashinfer" },
      { label: "Arbitrer la taille de page", detail: "CUDA VMM standard (`cuMem*`) impose un minimum de 2 Mio par allocation physique (soit 1 024 à 4 096 tokens/bloc selon le modèle et le TP, tableau 8 p. 13). vAttention introduit des API dans le pilote open source NVIDIA (`vMem*`, §6.2 p. 9) à 64–256 Kio (32–256 tokens/bloc) pour éviter la fragmentation interne." },
    ],
    example: "Pour Llama-3-8B en TP1 (2 Kio par token pour K ou V d’une couche en FP16), une page CUDA VMM standard de 2 Mio représente 1 024 tokens par bloc, alors qu’une page de 64 Kio ramène le bloc à 32 tokens (tableau 8, p. 13), au niveau des petits blocs de vLLM.",
    caveat: "vAttention repose sur la sémantique CUDA VMM (et des extensions pilote pour descendre sous 2 Mio), ce qui limite sa portabilité directe sur AMD ROCm et complique le partage arborescent fin de préfixes façon RadixAttention face au format BSR de FlashInfer.",
    aliases: ["vAttention", "CUDA VMM", "cuMemAddressReserve", "cuMemCreate", "cuMemMap", "mémoire virtuelle GPU", "demand paging"],
    related: ["cache-pagine", "flashinfer", "arbre-radix", "hbm", "backend-attention"],
    sources: [vattnPaper],
  },
  {
    id: "openshift-noyaux-gpu",
    chapter: "plateforme",
    title: "Noyaux GPU sur OpenShift : KServe, opérateurs GPU, SCC et caches JIT",
    question: "Quels réglages OpenShift peuvent faire échouer ou ralentir un noyau GPU pourtant valide en laboratoire ?",
    definition: "Sur Red Hat OpenShift, l’exécution optimale des noyaux CUDA ou ROCm dans un pod KServe dépend directement de cinq couches d’infrastructure : les opérateurs GPU NVIDIA/AMD (pilotes et device plugins), les SecurityContextConstraints (`SCC`), la taille de `/dev/shm`, le réseau secondaire SR-IOV/Multus pour RDMA, et la persistance des caches de compilation JIT (Triton, TorchInductor, FlashInfer, AITER).",
    steps: [
      { label: "Exposer le matériel proprement", detail: "Les opérateurs GPU NVIDIA et AMD gèrent le pilote hôte et les device plugins (`nvidia.com/gpu`, `amd.com/gpu`). Sur ROCm, le pod doit voir `/dev/kfd`, les périphériques `/dev/dri/renderD*` attribués et les groupes `video`/`render` autorisés par le SCC.", lesson: "openshift" },
      { label: "Éviter le piège /dev/shm à 64 Mio", detail: "Par défaut, Kubernetes/OpenShift monte `/dev/shm` à 64 Mio. En TP8/EP8, NCCL, RCCL et PyTorch dépassent vite cette limite et plantent (`SIGBUS`) ou basculent sur un transport lent : monter un `emptyDir` en mémoire (`16Gi+`)." },
      { label: "Activer SR-IOV/RDMA et les caches JIT", detail: "Pour `llm-d`/NIXL ou DeepEP multi-nœuds, une interface secondaire SR-IOV + `IPC_LOCK` évite le passage par le réseau SDN TCP. Enfin, monter un PVC d’architecture pour `TRITON_CACHE_DIR`, `FLASHINFER_WORKSPACE_BASE` et `AITER_JIT_DIR` empêche les recompilations de faire expirer la `startupProbe` KServe.", lesson: "sonde-demarrage" },
    ],
    example: "Si la compilation JIT + capture de 40 graphes CUDA/HIP prend 240 s à froid et que la sonde `startupProbe` KServe expire à 180 s, OpenShift tue le pod en boucle (`CrashLoopBackOff`) avant la première requête — alors que le même modèle démarre en 45 s avec un cache JIT persistant.",
    caveat: "Ne jamais attribuer un SCC `privileged` large en production : créer un SCC minimal limité aux périphériques, groupes supplémentaires et capacités (`IPC_LOCK`) strictement requis. L’inventaire exact du cluster OpenShift et de KServe reste à relever localement.",
    aliases: ["OpenShift GPU", "SCC", "SecurityContextConstraints", "GPU Operator", "/dev/shm", "SR-IOV", "Multus", "TRITON_CACHE_DIR", "AITER_JIT_DIR"],
    related: ["openshift", "kserve", "llm-d", "chaine-compilation-ptx-amdgcn", "profilage-nsight-rocprof"],
    sources: [ocpScc, amdOp, nvOp, kserve, llmdDocs],
  },
]

export const purposes: Record<string, Purpose> = {
  "noyaux-collectifs-chevauchement": {
    why: "Sur huit GPU, la communication inter-cartes peut dépasser le temps de calcul pur en décodage TP8 ou EP8. Choisir le bon noyau collectif et le bon niveau de chevauchement évite d’acheter des PFLOPS bloqués sur une barrière.",
    use: "Si `nsys` ou `rocprofv3` montre 30 % du pas dans `AllReduce` ou `AlltoAll`, vérifier si la taille du message déclenche un noyau P2P/NVLS/QuickReduce et si le lot justifie un chevauchement TBO.",
    source: "KRN-DEEPEP-REPO",
  },
  "profilage-nsight-rocprof": {
    why: "Sans chronologie ni compteurs matériels, il est impossible de distinguer un manque de bande passante HBM d’un trou CPU, d’un conflit de banques ou d’un repli de noyau silencieux.",
    use: "Toujours commencer par une capture `nsys` ou `rocprofv3` en régime établi, puis cibler uniquement les deux noyaux les plus longs dans `ncu` ou `rocprof-compute`.",
    source: "KRN-AMD-ROCPROF-SDK",
  },
  "llm-d": {
    why: "L’équilibrage HTTP classique détruit le taux de réutilisation du cache KV entre plusieurs répliques. `llm-d` porte l’intelligence de routage préfixe et le transfert P/D NIXL directement dans l’écosystème Kubernetes/OpenShift et KServe.",
    use: "Sur un agent de code multi-tours servi sur plusieurs répliques KServe, évaluer le gain de taux de hit préfixe avec l’EPP avant même d’envisager une désagrégation P/D complète.",
    source: "KRN-LLMD-DOCS",
  },
  "vattention-memoire-virtuelle": {
    why: "Réécrire chaque nouveau noyau d’attention (FA3, FA4, MLA, sparse) pour supporter une table de blocs paginée ralentit l’adoption des noyaux les plus rapides et ajoute un surcoût d’indexation. La mémoire virtuelle GPU permet de garder des tenseurs logiquement contigus tout en allouant la HBM à la demande.",
    use: "Pour comparer la fragmentation interne d’une allocation CUDA VMM à 2 Mio face à des pages de 64 Kio, diviser la taille de page par le volume K ou V par token et par couche du modèle servi.",
    source: "KRN-VATTENTION-PAPER",
  },
  "openshift-noyaux-gpu": {
    why: "Entre un test Docker local et un service KServe sur OpenShift, les politiques SCC, `/dev/shm`, le SDN et les sondes peuvent casser des noyaux GPU ou tripler le temps de démarrage à froid.",
    use: "Avant de lancer un benchmark sur OpenShift, contrôler dans le manifeste du pod : le SCC appliqué, la taille de `/dev/shm`, l’interface RDMA secondaire et le volume monté pour les caches JIT.",
    source: "KRN-OCP-SCC-API",
  },
}

export const cases: Record<string, CaseStudy> = {
  "noyaux-collectifs-chevauchement": {
    title: "Cacher un All-to-All EP par double micro-lot (TBO)",
    simple: "En séquentiel, les GPU attendent la fin du réseau avant de calculer les experts. En coupant un grand lot en deux micro-lots A et B, le réseau de A avance pendant le calcul de B.",
    real: { title: "DeepEP (CUDA) et chevauchement EP sur grands MoE", detail: "DeepEP sépare les flux de calcul et de communication (NVLink/IBGDA) afin de superposer l’attention et les experts d’un micro-lot avec le dispatch/combine de l’autre.", source: deepep },
    setup: "Un grand lot de prefill/décodage prend 100 µs d’attention + 80 µs d’All-to-All + 100 µs d’experts sur une couche. En coupant en deux micro-lots égaux A et B, chaque demi-étape dure la moitié (50 / 40 / 50 µs).",
    states: [
      { label: "Sans chevauchement (1 lot)", visual: time("Chronologie d’une couche sans chevauchement", "µs", 300, ["Flux Calcul", [0, 100, "Attention"], [180, 280, "Experts MoE", "green"]], ["Flux Comm EP", [100, 180, "All-to-All", "amber"]]), operation: "100 + 80 + 100 = 280 µs. Le flux calcul reste inactif pendant les 80 µs d’All-to-All.", result: "Durée de couche : 280 µs (28,6 % de temps réseau exposé)." },
      { label: "Double micro-lot (TBO)", visual: time("Chronologie avec micro-lots A et B chevauchés", "µs", 300, ["Flux Calcul", [0, 50, "Attn A"], [50, 100, "Attn B"], [100, 150, "MoE A", "green"], [150, 200, "MoE B", "green"]], ["Flux Comm EP", [50, 90, "A2A A", "amber"], [100, 140, "A2A B", "amber"]]), operation: "A2A A (40 µs) se déroule entièrement pendant Attn B (50 µs), et A2A B (40 µs) pendant MoE A (50 µs). Le flux calcul ne s’arrête jamais.", result: "Durée ramenée à 200 µs (−28,6 %), toute la latence réseau est masquée — à condition que chaque demi-lot reste efficace en GEMM." },
    ],
    insight: "Le chevauchement ne réduit pas le volume d’octets échangés sur NVLink ou xGMI : il élimine le temps où les Tensor/Matrix Cores attendaient le réseau.",
    challenge: { question: "Que se passe-t-il si A2A A dure 70 µs alors que Attn B ne dure que 50 µs ?", answer: "MoE A ne peut démarrer qu’à 50 + 70 = 120 µs au lieu de 100 µs : seuls 50 µs de communication sont masqués et 20 µs redeviennent visibles." },
    source: deepep,
    code: python("Calculer le gain du double micro-lot selon le poids réseau", `attn, moe = 100, 100
for comm in (40, 80, 140):
    seq = attn + comm + moe
    tbo = attn/2 + max(attn/2, comm/2) + max(moe/2, comm/2) + moe/2
    print(f"comm={comm:3d} µs -> seq={seq:3d} µs | TBO={tbo:5.1f} µs | gain={1-tbo/seq:.1%}")`, "comm= 40 µs -> seq=240 µs | TBO=200.0 µs | gain=16.7%\ncomm= 80 µs -> seq=280 µs | TBO=200.0 µs | gain=28.6%\ncomm=140 µs -> seq=340 µs | TBO=240.0 µs | gain=29.4%", "Tant que `comm/2 <= attn/2`, 100 % du réseau disparaît derrière le calcul."),
  },
  "profilage-nsight-rocprof": {
    title: "Interpréter trois profils de compteurs pour un même GEMM lent",
    simple: "La même durée de 200 µs peut cacher trois causes racines opposées. Les compteurs SOL et mémoire départagent immédiatement le diagnostic.",
    real: { title: "Nsight Compute (ncu) et rocprof-compute (Omniperf)", detail: "Les deux outils mesurent le pourcentage d’utilisation calcul (Compute SOL), bande passante HBM (Memory SOL), débordement local/scratch et conflits de banques.", source: roccomp },
    setup: "Un noyau GEMM de 200 µs est profilé dans trois situations distinctes (A, B, C) sur un accélérateur à 8 To/s.",
    states: [
      { label: "Cas A · Saturé HBM", visual: bars("Compteurs matériels · Cas A (sain, limité mémoire)", "%", 100, ["Compute SOL %", 12, "amber"], ["HBM Bandwidth SOL %", 84, "green"], ["Local/Scratch Spill %", 0, "green"]), operation: "HBM à 84 % et calcul à 12 % : le noyau lit les poids presque au plafond de 8 To/s (typique d’un décodage M = 4).", result: "Inutile de réécrire le calcul : seule une réduction d’octets (FP8 → FP4) ou un plus grand lot / spéculation améliorera le temps." },
      { label: "Cas B · Spill + Conflits", visual: bars("Compteurs matériels · Cas B (pathologie noyau)", "%", 100, ["Compute SOL %", 18, "red"], ["HBM Bandwidth SOL %", 22, "red"], ["Stall Local/LDS %", 68, "red"]), operation: "Calcul et HBM sont tous deux sous 25 %, avec trafic `local_op`/`SCRATCH` > 0 et conflits LDS/SMEM.", result: "Goulot d’efficacité interne : corriger le débordement de registres et le swizzling XOR peut doubler ou tripler la vitesse." },
    ],
    insight: "Ne jamais confondre un plafond physique (Cas A, HBM à 84 %) avec un noyau mal compilé (Cas B, les deux SOL bas).",
    challenge: { question: "Si un GEMM de décodage affiche Compute SOL = 5 % et HBM SOL = 15 % avec zéro spill, quelle grandeur vérifier en premier ?", answer: "La taille de la grille (nombre de blocs lancés face aux SM/CU) : un petit lot sans Split-K laisse la majorité de la puce inactive." },
    source: roccomp,
    terminal: {
      navTitle: "Commandes ncu / rocprof",
      title: "Profiler un seul noyau sur CUDA (ncu) et sur ROCm (rocprofv3 / rocprof-compute)",
      language: "Shell · NVIDIA & AMD",
      snippet: "# NVIDIA · timeline puis noyau isolé\nnsys profile --trace=cuda,nvtx --capture-range=cudaProfilerApi -o trace_b300 <cmd>\nncu --set full --kernel-name 'regex:nvfp4|flash_fwd' --launch-skip 10 --launch-count 2 <cmd>\n\n# AMD ROCm · timeline Perfetto puis Roofline/SOL sur un noyau\nrocprofv3 --hip-trace --kernel-trace --rccl-trace --output-format pftrace -o trace_mi355x -- <cmd>\nrocprof-compute profile -n check_moe -k 'aiter_moe' -- <cmd>\nrocprof-compute analyze -p workloads/check_moe/MI355X/",
      expected: "Export chronologique `.nsys-rep` / `.pftrace` puis tableau SOL%, trafic HBM/L2/LDS/SCRATCH pour le noyau filtré.",
      why: "Exécuter ces commandes uniquement dans un environnement autorisé (SCC profilage dédié sur OpenShift) et sur une fenêtre courte après warmup.",
      source: rocprof,
    },
  },
  "llm-d": {
    title: "Routage aléatoire vs Endpoint Picker (EPP) conscient du préfixe",
    simple: "Sur quatre répliques vLLM servant un agent de code multi-tours, diriger chaque tour vers la réplique qui détient déjà le préfixe évite de recalculer des milliers de tokens.",
    real: { title: "Endpoint Picker (EPP) de llm-d v1.1.0 sur Kubernetes/OpenShift", detail: "L’EPP interroge la télémétrie vLLM et privilégie la réplique contenant déjà les blocs KV du préfixe tout en protégeant contre la surcharge de file.", source: llmdDocs },
    setup: "4 répliques vLLM identiques sous KServe. Une session d’agent de code envoie 8 tours successifs partageant un préfixe de 16 000 tokens + 1 000 nouveaux tokens par tour (soit 17 000 tokens soumis par tour après le tour 1).",
    states: [
      { label: "Round-robin (sans EPP)", visual: bars("Tokens de prompt recalculés sur 8 tours", "k tokens", 136, ["Tour 1 (froid)", 16, "accent"], ["Tours 2–8 (recalculés)", 119, "red"], ["Total calculé", 135, "red"]), operation: "En tourniquet strict sur 4 répliques, les tours 1 à 4 arrivent chacun sur une réplique froide et seuls certains tours suivants retombent sur le préfixe s’il n’a pas été évincé ; dans le pire cas avec éviction, 16k + 7 × 17k = 135k tokens sont préremplis.", result: "TTFT élevé et GPU prefill saturé à recalculer 4 fois le même contexte." },
      { label: "llm-d EPP (affinité préfixe)", visual: bars("Tokens de prompt recalculés avec affinité EPP", "k tokens", 136, ["Tour 1 (froid)", 16, "accent"], ["Tours 2–8 (suffixes seuls)", 7, "green"], ["Total calculé", 23, "green"]), operation: "L’EPP dirige les tours 2 à 8 vers la réplique qui garde les 16k tokens en cache KV : seuls 7 × 1k = 7k nouveaux tokens sont préremplis (total 23k).", result: "Calcul de prefill divisé par 5,87× (23k vs 135k tokens), libérant les GPU pour d’autres utilisateurs." },
    ],
    insight: "Le routage conscient du cache KV multiplie la capacité effective avant même d’ajouter un seul GPU — à condition d’équilibrer affinité préfixe et longueur de file pour ne pas surcharger une réplique chaude.",
    challenge: { question: "Quand la désagrégation P/D via NIXL devient-elle préférable à un simple pool unifié avec EPP ?", answer: "Lorsque de longs prefills provoquent des pics de latence inter-tokens (ITL/TBT) sur les utilisateurs en décodage, ou lorsque Prefill et Decode exigent des topologies TP/EP différentes." },
    source: llmdDocs,
    code: python("Comparer les tokens préremplis avec et sans affinité préfixe", `prefixe, suffixe, tours = 16000, 1000, 8
sans_affinite = prefixe + (tours - 1) * (prefixe + suffixe)
avec_epp = prefixe + (tours - 1) * suffixe
print(f"Sans affinite: {sans_affinite:,} tok | Avec EPP: {avec_epp:,} tok | Ratio: {sans_affinite/avec_epp:.2f}x")`, "Sans affinite: 135,000 tok | Avec EPP: 23,000 tok | Ratio: 5.87x", "Ce calcul illustre le gain théorique de taux de hit à 100 % sur les tours 2 à 8 ; le gain réel dépend des évictions et de la charge concurrente."),
  },
  "vattention-memoire-virtuelle": {
    title: "Mesurer la fragmentation interne selon la taille de page CUDA VMM",
    simple: "Une allocation physique de 2 Mio simplifie le pilote CUDA standard mais bloque des milliers de tokens par bloc partiel. Réduire la taille de page physique ramène le gaspillage au niveau de PagedAttention.",
    real: { title: "Tableau 8 de vAttention (arXiv:2405.04437v3, p. 13)", detail: "Pour Yi-6B (1 Kio/tok/tenseur) et Llama-3-8B (2 Kio/tok/tenseur) en TP1/TP2, passer de 2 Mio à 64 Kio divise par 32 la taille logique de bloc (2 048 → 64 ou 1 024 → 32 tokens).", source: vattnPaper },
    setup: "Llama-3-8B en TP1 (8 têtes KV, d = 128, FP16 = 2 o → 2 Kio par token pour le tenseur K d’une couche). Une requête de 1 100 tokens occupe un nombre entier de pages physiques.",
    states: [
      { label: "Page CUDA VMM standard (2 Mio)", visual: bars("Tokens alloués vs utiles pour une requête de 1 100 tokens", "tokens", 2200, ["Tokens utiles", 1100, "accent"], ["Alloués (2 pages × 1 024)", 2048, "red"], ["Gaspi interne", 948, "red"]), operation: "Une page de 2 Mio contient 2 048 Kio / 2 Kio = 1 024 tokens. 1 100 tokens exigent 2 pages (2 048 emplacements), laissant 948 emplacements vides (46,3 % de fragmentation interne).", result: "Zéro indirection dans le noyau d’attention, mais presque la moitié de la seconde page reste inutilisée." },
      { label: "Page fine vAttention (64 Kio)", visual: bars("Tokens alloués vs utiles avec pages physiques de 64 Kio", "tokens", 2200, ["Tokens utiles", 1100, "accent"], ["Alloués (35 pages × 32)", 1120, "green"], ["Gaspi interne", 20, "green"]), operation: "Une page de 64 Kio contient 64 / 2 = 32 tokens. ⌈1 100 / 32⌉ = 35 pages = 1 120 emplacements : seulement 20 emplacements vides (1,8 %).", result: "Le tenseur reste virtuellement contigu tout en réduisant le gaspillage interne de 948 à 20 tokens." },
    ],
    insight: "Le compromis entre PagedAttention, vAttention et FlashInfer BSR porte sur le lieu de la traduction d’adresses : logiciel dans le noyau (très portable, partage fin) contre matériel MMU GPU (noyaux denses intacts, granularité pilote).",
    challenge: { question: "Pourquoi doubler le parallélisme tensoriel (TP1 → TP2) double-t-il le nombre de tokens contenus dans une page physique de 2 Mio ?", answer: "Parce que chaque GPU ne stocke plus que la moitié des têtes KV : chaque token consomme deux fois moins d’octets par couche sur un rang donné, donc deux fois plus de tokens tiennent dans la même page de 2 Mio." },
    source: vattnPaper,
    code: python("Reproduire le Tableau 8 de vAttention (tokens par bloc selon la page)", `modeles = [("Yi-6B TP1", 1), ("Yi-6B TP2", 0.5), ("Llama-3-8B TP1", 2), ("Llama-3-8B TP2", 1)]
for nom, kio_tok in modeles:
    blocs = [int(p / kio_tok) for p in (64, 128, 256, 2048)]
    print(f"{nom:15s}: 64K={blocs[0]:3d} | 128K={blocs[1]:3d} | 256K={blocs[2]:3d} | 2M={blocs[3]:4d}")`, "Yi-6B TP1      : 64K= 64 | 128K=128 | 256K=256 | 2M=2048\nYi-6B TP2      : 64K=128 | 128K=256 | 256K=512 | 2M=4096\nLlama-3-8B TP1 : 64K= 32 | 128K= 64 | 256K=128 | 2M=1024\nLlama-3-8B TP2 : 64K= 64 | 128K=128 | 256K=256 | 2M=2048", "Ces nombres correspondent exactement au tableau 8 (p. 13) de arXiv:2405.04437v3."),
  },
  "openshift-noyaux-gpu": {
    title: "Diagnostiquer un pod KServe bloqué au démarrage sur OpenShift",
    simple: "Un pod GPU peut échouer avant même la première requête à cause de trois réglages OpenShift indépendants du modèle : `/dev/shm`, cache JIT et `startupProbe`.",
    real: { title: "Démarrage à froid d’un grand MoE sous KServe / OpenShift", detail: "Le chargement de centaines de Go de poids, la compilation JIT Triton/FlashInfer/AITER et la capture de graphes CUDA/HIP peuvent dépasser 3 à 5 minutes sans cache persistant.", source: ocpScc },
    setup: "Pod vLLM TP8 sur OpenShift avec `startupProbe` réglée à 180 s (18 × 10 s). Chargement des poids : 70 s. Compilation JIT à froid : 130 s (vs 5 s avec cache PVC). Capture de graphes : 40 s.",
    states: [
      { label: "Sans cache JIT (CrashLoop)", visual: bars("Durée de démarrage face au plafond startupProbe (180 s)", "s", 260, ["Poids (70 s)", 70, "accent"], ["JIT à froid (130 s)", 130, "red"], ["Graphes (40 s)", 40, "amber"], ["Total = 240 s > 180 s !", 240, "red"]), operation: "70 + 130 + 40 = 240 s. À t = 180 s, OpenShift tue le conteneur avant la fin de la capture et efface le cache compilé dans le système de fichiers éphémère.", result: "Boucle infinie `CrashLoopBackOff` même si le modèle et les GPU fonctionnent parfaitement." },
      { label: "Avec PVC JIT + sonde ajustée", visual: bars("Démarrage avec cache JIT persistant", "s", 260, ["Poids (70 s)", 70, "accent"], ["Cache JIT chaud (5 s)", 5, "green"], ["Graphes (40 s)", 40, "accent"], ["Total = 115 s < 180 s", 115, "green"]), operation: "70 + 5 + 40 = 115 s. Le PVC d’architecture conserve les noyaux compilés entre redémarrages, et `/dev/shm` monté à 16 GiB sécurise NCCL/RCCL.", result: "Le pod passe `Ready` en 115 s de manière reproductible." },
    ],
    insight: "Sur OpenShift, la fiabilité des noyaux GPU dépend autant du manifeste Kubernetes (SCC, `/dev/shm`, PVC JIT, SR-IOV, sondes) que du code CUDA/HIP.",
    challenge: { question: "Pourquoi une erreur `SIGBUS` soudaine lors d’un `AllReduce` TP8 sur OpenShift vient-elle souvent de `/dev/shm` ?", answer: "Parce que la taille par défaut de `/dev/shm` dans un pod est de 64 Mio ; les tampons de mémoire partagée NCCL/RCCL et PyTorch dépassent ce plafond si aucun `emptyDir` `medium: Memory` n’est monté." },
    source: ocpScc,
    terminal: {
      navTitle: "Vérifier un pod OpenShift",
      title: "Auditer SCC, /dev/shm, GPU et variables de cache d’un pod KServe",
      language: "Shell · OpenShift oc",
      snippet: "oc get pod \"${POD}\" -o jsonpath='{.metadata.annotations.openshift\\.io/scc}{\"\\n\"}'\noc exec \"${POD}\" -- df -h /dev/shm\noc exec \"${POD}\" -- env | grep -E 'TRITON_CACHE|TORCHINDUCTOR|FLASHINFER|AITER_JIT|NCCL|ROCM'",
      expected: "Affiche le SCC effectivement attribué au pod, la capacité réelle de `/dev/shm` (attendu ≥ 16 Gio en TP8) et les chemins de cache JIT actifs.",
      why: "Commandes en lecture seule permettant de confirmer l’environnement d’exécution réel d’un pod KServe avant toute mesure de latence.",
      source: ocpScc,
    },
  },
}

export const guides: Record<string, VisualGuide> = {
  "noyaux-collectifs-chevauchement": {
    title: "Superposer calculs et All-to-All sur deux flux",
    source: deepep,
    steps: [
      { label: "Choisir le transport", visual: matrix("Collectives selon la taille du message", ["Petit (< 256 Kio · Décodage)", "Grand (> 4 Mio · Prefill)"], ["NVIDIA B300", cell("1-shot P2P / NVLS SHARP", "green"), "Ring / Tree NCCL"], ["AMD MI355X", cell("QuickReduce / P2P xGMI", "green"), "Ring / Tree RCCL"]), explanation: "Un petit message de décodage est dominé par le nombre de sauts, pas par la bande passante maximale." },
      { label: "Masquer par TBO", visual: time("Deux micro-lots sur 200 µs", "µs", 220, ["Calcul", [0, 50, "Attn A"], [50, 100, "Attn B"], [100, 150, "MoE A", "green"], [150, 200, "MoE B", "green"]], ["Comm EP", [50, 90, "A2A A", "amber"], [100, 140, "A2A B", "amber"]]), explanation: "Le calcul du micro-lot B cache intégralement le transfert du micro-lot A." },
    ],
  },
  "profilage-nsight-rocprof": {
    title: "Arbre de triage en deux niveaux (CUDA & ROCm)",
    source: rocprof,
    steps: [
      { label: "Niveau 1 · Chronologie", visual: matrix("Identifier la famille de goulot", ["Outil & action"], ["Trous entre noyaux", "Graphes CUDA/HIP, syncs CPU (.item)"], ["Temps dans NCCL/RCCL/NIXL", "Transport P2P/RDMA, équilibrage de rangs"], ["GPU plein sur 1–2 noyaux", cell("Passer au niveau 2 (ncu / rocprof-compute)", "green")]), explanation: "La chronologie évite de micro-optimiser un noyau qui ne pèse que 3 % du temps total." },
      { label: "Niveau 2 · Compteurs SOL", visual: matrix("Lire Compute SOL vs HBM SOL", ["HBM SOL", "Diagnostic"], ["Compute ≥ 65 %", "< 60 %", cell("Limité calcul (vérifier précision)", "accent")], ["Compute < 50 %", "≥ 70 %", cell("Limité HBM (réduire octets / lot)", "green")], ["Compute < 50 %", "< 50 %", cell("Spill, banques LDS/SMEM ou grille faible", "red")]), explanation: "Ce quadrant distingue immédiatement un plafond physique d’un défaut d’implémentation." },
    ],
  },
  "llm-d": {
    title: "Trajet d’une requête à travers KServe, llm-d EPP et NIXL",
    source: llmdDocs,
    steps: [
      { label: "Sélection par l’EPP", visual: lanes("Routage conscient du préfixe", ["Client", "Envoy / Gateway", cell("EPP (ext-proc)", "accent"), "Réplique vLLM chaude"]), explanation: "L’EPP lit les métriques vLLM et choisit la réplique maximisant le taux de hit KV sans saturer la file." },
      { label: "Désagrégation P/D", visual: lanes("Transfert asynchrone", ["Pod Prefill (vLLM)", cell("NIXL v1.6.0 (RDMA)", "green"), "Pod Decode (vLLM)", "Tokens streamés"]), explanation: "Les blocs KV quittent la HBM de Prefill vers Decode en RDMA sans bloquer la génération d’autres utilisateurs." },
    ],
  },
  "vattention-memoire-virtuelle": {
    title: "Séparer adresse virtuelle contiguë et pages physiques HBM",
    source: vattnPaper,
    steps: [
      { label: "PagedAttention vs vAttention", visual: matrix("Où se fait la traduction d’adresses KV ?", ["PagedAttention (vLLM)", "vAttention (CUDA VMM)"], ["Vue du noyau", "Table de blocs non contiguë", cell("Tenseur virtuel contigu", "green")], ["Traduction", "Logicielle dans le noyau", "Matérielle via MMU GPU"], ["Portabilité & partage", cell("CUDA + ROCm · CoW fin", "green"), "CUDA VMM · 64 Kio–2 Mio"]), explanation: "vAttention supprime la réécriture des noyaux d’attention au prix d’une dépendance à l’API de mémoire virtuelle CUDA." },
      { label: "Cycle CUDA VMM", visual: lanes("Allocation hors chemin critique (§5.2, p. 6)", ["Init", "cuMemAddressReserve", "0 octet HBM"], ["Croissance", "cuMemCreate + cuMemMap", cell("Pages mappées en fond", "green")]), explanation: "Les pages physiques ne sont allouées qu’au fur et à mesure de la génération, pendant que le GPU calcule le pas courant." },
    ],
  },
  "openshift-noyaux-gpu": {
    title: "Cinq vérifications OpenShift avant de servir un modèle",
    source: ocpScc,
    steps: [
      { label: "Sécurité et périphériques", visual: matrix("Contrat plateforme OpenShift", ["Contrôle critique"], ["GPU Operator", "Pilote hôte + nvidia.com/gpu ou amd.com/gpu"], ["SCC", "Accès /dev/kfd + /dev/dri + IPC_LOCK (RDMA)"], ["/dev/shm", cell("emptyDir Memory ≥ 16 GiB (pas 64 Mio)", "amber")]), explanation: "Un oubli sur l’une de ces trois lignes provoque des erreurs silencieuses ou des plantages `SIGBUS`." },
      { label: "Réseau et démarrage", visual: matrix("Stabilité opérationnelle KServe", ["Contrôle critique"], ["Réseau P/D & EP", "SR-IOV + Multus (GPUDirect RDMA)"], ["Caches JIT", cell("PVC arch-scoped (Triton/FlashInfer/AITER)", "green")], ["startupProbe", "Fenêtre > chargement + capture graphes"]), explanation: "Stabiliser le cache JIT garantit des redémarrages rapides et prévisibles sous KServe." },
    ],
  },
}
