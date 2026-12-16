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
    related: ["architecture-sm-cu", "chaine-compilation-ptx-amdgcn", "backend-attention", "openshift-noyaux-gpu"],
    sources: [aiter, ck, cdna4, rocmVllm],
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
    related: ["mla", "cache-pagine", "backend-attention", "flashattention"],
    sources: [flashinfer, mlaPaper, rocmVllm],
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
