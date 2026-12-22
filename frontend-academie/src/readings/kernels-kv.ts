import type { CaseStudy } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"
import type { Citation, Paper, Purpose } from "../types"
import type { PaperStudy } from "./types"
import { bars, cell, lanes, matrix, python } from "../ateliers/hardware-visuals"

const p = (id: string, page: number, at: string): Citation => ({ id, page, at })

// 1. FlashAttention-3 (2407.08608v2, 22 pages)
const fa3Id = "KRN-FA3-PAPER"
const fa3 = (page: number, at: string) => p(fa3Id, page, "Shah et al., arXiv:2407.08608v2, " + at)

// 2. FlashAttention-4 (2603.05451v1, 20 pages)
const fa4Id = "ATTF-FA4-PAPER"
const fa4 = (page: number, at: string) => p(fa4Id, page, "arXiv:2603.05451v1, " + at)

// 3. DeepSeek-V2 MLA (2405.04434v5, 52 pages)
const mlaId = "ACA-ARCH-MLA"
const mla = (page: number, at: string) => p(mlaId, page, "DeepSeek-AI, arXiv:2405.04434v5, " + at)

// 4. Mamba-2 SSD (2405.21060v1, 52 pages)
const m2Id = "KRN-MAMBA2-PAPER"
const m2 = (page: number, at: string) => p(m2Id, page, "Dao & Gu, arXiv:2405.21060v1, " + at)

// 5. Mooncake (2407.00079v5, 23 pages)
const mcId = "KRN-MOONCAKE-PAPER"
const mc = (page: number, at: string) => p(mcId, page, "Qin et al., arXiv:2407.00079v5, " + at)

// 6. FlashInfer (2501.01005v2, 21 pages)
const fiId = "KRN-FLASHINFER-PAPER"
const fi = (page: number, at: string) => p(fiId, page, "Ye et al., arXiv:2501.01005v2, " + at)

// 7. Native Sparse Attention — NSA (2502.11089v2, 25 pages)
const nsaId = "KRN-NSA-PAPER"
const nsa = (page: number, at: string) => p(nsaId, page, "Yuan et al., arXiv:2502.11089v2, " + at)

// 8. vAttention (2405.04437v3, 18 pages)
const vaId = "KRN-VATTENTION-PAPER"
const va = (page: number, at: string) => p(vaId, page, "Prabhu et al., arXiv:2405.04437v3, " + at)

export const papers: Paper[] = [
  {
    id: "article-flashattention-3",
    title: "FlashAttention-3: Fast and Accurate Attention with Asynchrony and Low-precision",
    year: "2024",
    question: "Comment dépasser 50 % du pic Tensor Core sur Hopper et réduire l’erreur numérique de l’attention en FP8 ?",
    method: "Shah et al. spécialisent des warpgroups producteurs (TMA) et consommateurs (WGMMA), entrelacent en ping-pong les multiplications matricielles et le softmax, et appliquent une quantification par blocs avec rotation orthogonale (incoherent processing) en FP8 E4M3.",
    result: "Sur H100 SXM5, FlashAttention-3 atteint jusqu’à 740 TFLOPs/s en FP16 (75 % du pic). Les ablations indépendantes du tableau 2 passent de 570 (sans spécialisation) et 582 (sans pipelining GEMM–Softmax) à 661 TFLOPs/s, et le tableau 3 (§4.3) divise le RMSE FP8 par 2,6× (2,4e−2 → 9,1e−3).",
    limit: "Les mesures portent sur H100 (Hopper SM90) ; Blackwell (SM100/SM103) change l’instruction matricielle (`tcgen05`), ajoute TMEM et modifie l’équilibre avec l’unité exponentielle (traité dans FlashAttention-4).",
    source: fa3(9, "§3–4, figures 1–2 p. 6, 740 TFLOPs/s FP16 p. 9, tableau 2 p. 11 et §4.3 tableau 3 p. 12."),
    related: ["flashattention", "transferts-asynchrones-tma", "gemm-specialisation-warps", "fp8"],
  },
  {
    id: "article-flashattention-4",
    title: "FlashAttention-4: Algorithm and Kernel Pipelining Co-Design for Asymmetric Hardware Scaling",
    year: "2026",
    question: "Pourquoi doubler les Tensor Cores sur Blackwell ne suffit-il pas à doubler la vitesse de l’attention ?",
    method: "L’article modélise le plafond par cycle des ressources sur SM Blackwell (MMA, mémoire partagée et unité exponentielle MUFU.EX2), place les accumulateurs dans les 256 Kio de TMEM via `tcgen05.mma`, émule une partie de 2ˣ en FMA sur B200 et réécrit le noyau en CuTe-DSL Python.",
    result: "Sur une tuile 128³, MMA et EXP2 coûtent chacun 1 024 cycles sur B200 (tableau 1, p. 6), tandis que B300 double EXP2 à 32 ops/cycle/SM (§2.2, p. 4). CuTe-DSL accélère la compilation d’un noyau de 22× en passe avant (55 s → 2,5 s) et 32× en passe arrière (45 s → 1,4 s, §4 tableau 4, p. 14).",
    limit: "Les courbes principales (figures 4–6, pp. 15–16) évaluent B200 (SM100) en BF16/FP16 ; la sélection effective dans vLLM ou SGLang sur B300 (SM103) sous KServe dépend de l’image et du cache JIT.",
    source: fa4(6, "§2.2 p. 4 B200 vs B300, tableau 1 pp. 5–6, tableau 2 p. 8, §4 tableau 4 p. 14 et figures 4–6 pp. 15–16."),
    related: ["architecture-sm-cu", "flashattention", "chaine-compilation-ptx-amdgcn", "backend-attention"],
  },
  {
    id: "article-deepseek-v2-mla",
    title: "DeepSeek-V2: A Strong, Economical, and Efficient Mixture-of-Experts Language Model",
    year: "2024",
    question: "Comment diviser la taille du cache KV par plus de dix tout en dépassant la qualité d’une attention MHA complète ?",
    method: "DeepSeek-AI projette conjointement clés et valeurs dans un vecteur latent compact `c_t^KV` de dimension `d_c = 512`, découple la composante positionnelle RoPE dans une petite clé partagée `k_t^R` (`d_h^R = 64`), puis absorbe `W^UK` dans Q et `W^UV` dans `W^O` au décodage.",
    result: "Au tableau 1 (p. 9), MLA stocke `(d_c + d_h^R)l ≈ (9/2) d_h l` éléments par token (équivalent GQA-2,25 : −98,2 % / 56,9× par couche face à MHA-128, et −93,3 % sur le modèle complet face à DeepSeek 67B, fig. 1b p. 1), tout en obtenant 78,5 sur MMLU et 79,2 sur GSM8K avec 21B paramètres activés sur 236B (tableau 2, p. 15).",
    limit: "Les résultats portent sur DeepSeek-V2 (236B/21B). En inférence, le gain de débit exige des noyaux dédiés gérant les largeurs asymétriques (FlashMLA, FlashInfer MLA ou AITER MLA) et un choix différent entre prefill (matérialisé) et décodage (absorbé).",
    source: mla(9, "§2.1 pp. 7–9, figure 3 p. 7, tableau 1 p. 9 et tableau 2 p. 15."),
    related: ["mla", "attention-decode-splitkv-mla", "taille-cache-kv", "rope"],
  },
  {
    id: "article-mamba-2-ssd",
    title: "Transformers are SSMs: Generalized Models and Efficient Algorithms Through Structured State Space Duality",
    year: "2024",
    question: "Comment un modèle à espace d’états (SSM) peut-il exploiter les Tensor Cores comme un Transformer tout en gardant un état O(1) au décodage ?",
    method: "Dao et Gu montrent qu’un SSM sélectif à décroissance scalaire est dual d’une attention linéaire masquée (matrice 1-semi-séparable). Leur algorithme SSD découpe la séquence en blocs Q et transforme le prefill en produits matriciels par blocs (BMM) complétés par un court scan sur T/Q états.",
    result: "Avec N = P = Q, SSD coûte O(TN²) FLOPs et O(TN) mémoire par tête (p. 22), tourne 2 à 8× plus vite que le scan Mamba-1 et dépasse FlashAttention-2 dès 2K tokens (§9.3, p. 31). Au tableau 3 (p. 31, 2,7B, Pile), l’hybride Mamba-2-Attention atteint 5,95 de perplexité contre 6,13 pour Transformer++.",
    limit: "Les évaluations portent jusqu’à 2,7B paramètres sur The Pile. Sur les grands hybrides de l’atlas (Nemotron 3, Qwen 3.8/4), la précision FP32 de l’état et le coût des instantanés de préfixe restent des paramètres système critiques.",
    source: m2(22, "Figure 1 p. 2, complexité SSD p. 22, motifs multi-têtes p. 24 et tableau 3 / §9.3 p. 31."),
    related: ["noyaux-ssm-etat-recurrent", "etat-recurrent", "gdn", "taille-cache-kv"],
  },
  {
    id: "article-mooncake",
    title: "Mooncake: A KVCache-centric Disaggregated Architecture for LLM Serving",
    year: "2025",
    question: "Comment servir des contextes très longs sous SLO stricts lorsque le cache KV devient la ressource la plus rare du cluster ?",
    method: "Mooncake sépare les pools Prefill et Decode, fédère la DRAM CPU, les SSD et les cartes RDMA du cluster en un pool KVCache distribué adressé par hachage (transmis par `Messenger`, ouvert ensuite comme Mooncake Transfer Engine), et confie le routage à Conductor (minimisation du TTFT estimé + rejet précoce prédictif sous surcharge).",
    result: "Sur les traces Kimi (tableau 1, p. 8), le taux de hit LRU passe de 0,34 (1k blocs) à 0,55 (50k+ blocs) en répliquant les blocs chauds. Sur grappe 8×A800-80 Go (RDMA 800 Gbit/s, tableau 2 p. 15, fig. 11 p. 16 et tableau 3 p. 17), la désagrégation augmente fortement la cadence soutenable sous SLO TTFT/TBT face à un vLLM colocalisé.",
    limit: "Les expériences publiées utilisent une architecture factice type LLaMA2-70B sur A800 et supposent un réseau RDMA 800 Gbit/s. Sur OpenShift avec KServe et `llm-d`, le débit réel dépend des interfaces SR-IOV/RDMA disponibles.",
    source: mc(10, "Figure 1 p. 2, §3.2 p. 5 Messenger, tableau 1 p. 8, algorithme 1 p. 10, §7.2–7.4 pp. 12–14 et tableaux 2–3 pp. 15–17."),
    related: ["desagregation-pd", "llm-d", "rdma-gpudirect", "cache-prefixe"],
  },
  {
    id: "article-flashinfer",
    title: "FlashInfer: Efficient and Customizable Attention Engine for LLM Inference Serving",
    year: "2025",
    question: "Comment unifier pages KV, préfixes partagés et longueurs irrégulières dans un seul moteur compatible avec CUDA Graph ?",
    method: "FlashInfer exprime tous les formats de cache KV (paginé, contigu, arbre radix) sous une représentation creuse par blocs (BSR), découpe l’exécution en `plan()` (équilibrage dynamique sur CPU) et `run()` (noyau GPU capturé dans CUDA Graph) et génère des noyaux JIT.",
    result: "Intégré à SGLang v0.3.4 sur H100 (figure 7, p. 8), les quatre médianes tracées réduisent l’ITL de 26,7 à 50,3 % contre Triton (le résumé annonce 29–69 % sur l’ensemble des cas ; ex. Llama 3.1 70B 4×H100 ShareGPT : 48,3 → 24,0 ms). Sur Streaming-LLM (Vicuna-13B, MT-Bench), la fusion RoPE à la volée dans l’attention réduit l’ITL de 28–30 % (figure 9, p. 9).",
    limit: "L’article évalue FlashInfer v0.2 sur A100/H100 (CUDA uniquement). Les versions actuelles (v0.7.7) ajoutent Blackwell NVFP4/MLA mais ne couvrent pas AMD ROCm (qui s’appuie sur AITER/CK).",
    source: fi(8, "Figures 2–3 p. 4, algorithme 1 p. 7, listing 1 et figure 7 p. 8, figure 9 p. 9."),
    related: ["flashinfer", "attention-decode-splitkv-mla", "backend-attention", "cuda-graph", "cache-pagine"],
  },
  {
    id: "article-nsa",
    title: "Native Sparse Attention: Hardware-Aligned and Natively Trainable Sparse Attention",
    year: "2025",
    question: "Comment concevoir une attention éparse entraînable de bout en bout qui accélère réellement les Tensor Cores en prefill et en décodage ?",
    method: "Yuan et al. combinent trois branches parallèles à portes (blocs comprimés l = 32 / pas d = 16, top-16 blocs contigus de l’ = 64 tokens, et fenêtre locale w = 512) et chargent tout un groupe de têtes GQA dans la SRAM d’un noyau Triton partageant les mêmes blocs KV.",
    result: "Au tableau 4 (p. 14), le volume mémoire de décodage passe de 65 536 à 5 632 tokens équivalents à 64k contexte (réduction analytique 11,6× ; 4,0× à 8k, 6,4× à 16k, 9,1× à 32k), tout en égalant ou dépassant l’attention complète sur un modèle 27B préentraîné (tableaux 1–2, pp. 10–11).",
    limit: "Les résultats portent sur l’architecture et le modèle 27B de l’article ; les modèles de production de l’atlas (DSA sur DeepSeek V4.1 / Kimi K3.1 Pro, QSA sur Qwen 3.8/4) emploient des indexeurs et noyaux propres.",
    source: nsa(14, "Figure 2 p. 3, noyau Triton GQA figure 3 p. 9, tableaux 1–2 pp. 10–11 et tableau 4 p. 14."),
    related: ["attention-eparse-materielle", "dsa", "qsa", "gqa", "attention-decode-splitkv-mla"],
  },
  {
    id: "article-vattention",
    title: "vAttention: Dynamic Memory Management for Serving LLMs without PagedAttention",
    year: "2025",
    question: "Peut-on éviter la fragmentation du cache KV sans réécrire les noyaux d’attention autour d’une table de pages logicielle ?",
    method: "Prabhu et al. utilisent les API CUDA Virtual Memory Management (`cuMemAddressReserve`, `cuMemCreate`, `cuMemMap`) pour exposer des tenseurs KV virtuellement contigus tout en mappant des pages physiques en arrière-plan à la demande.",
    result: "Sans modifier les noyaux denses, `FA2_vAttention` accélère le prefill 192k de 1,24 à 1,26× face à `FA2_Paged` (tableau 6 p. 10, fig. 7 p. 14). Des extensions de pages fines (64–256 Kio vs 2 Mio standard) ramènent les blocs de Llama-3-8B TP1 de 1 024 à 32 tokens (tableau 8, p. 13).",
    limit: "L’approche dépend de CUDA VMM (et de pages fines au niveau pilote sous 2 Mio), ce qui la rend spécifique à NVIDIA et moins directe pour le partage arborescent de préfixes que PagedAttention ou FlashInfer BSR.",
    source: va(10, "§3 p. 4 surcoût PagedAttention, §5.2 p. 6 CUDA VMM, tableau 6 p. 10, tableau 8 p. 13 et tableau 10 / fig. 7 p. 14."),
    related: ["vattention-memoire-virtuelle", "cache-pagine", "flashinfer", "arbre-radix"],
  },
]

export const purposes: Record<string, Purpose> = {
  "article-flashattention-3": {
    why: "Comprendre comment l’asynchronie matérielle (TMA + WGMMA + ping-pong) et la rotation Hadamard permettent de saturer les Tensor Cores en FP16 et FP8 sans exploser l’erreur numérique.",
    use: "Pour analyser un profil `ncu` d’attention sur Hopper ou comparer une stratégie de pipelining GPU face aux mesures d’ablation publiées au tableau 2.",
    source: fa3Id,
  },
  "article-flashattention-4": {
    why: "Blackwell fait croître les FLOPs matriciels plus vite que l’unité exponentielle sur B200. FlashAttention-4 montre comment le noyau s’adapte à cette asymétrie (TMEM, `tcgen05`, émulation `2^x`, CuTe-DSL) et pourquoi B300 change encore l’équilibre.",
    use: "Pour interpréter pourquoi un benchmark FA4 publié sur B200 (16 EXP2/clk) ne suffit pas à prédire le comportement sur B300 (32 EXP2/clk) et planifier le cache JIT CuTe-DSL.",
    source: fa4Id,
  },
  "article-deepseek-v2-mla": {
    why: "MLA est le fondement de quatre familles majeures de l’atlas (DeepSeek V4/V4.1, Kimi K3/K3.1, GLM 5.3, Mistral Small 4). Savoir pourquoi RoPE est découplé explique l’architecture exacte de leurs noyaux absorbés.",
    use: "Pour vérifier le calcul du cache KV par token d’un modèle MLA et distinguer le chemin prefill (K/V matérialisés) du chemin décodage (matrice absorbée).",
    source: mlaId,
  },
  "article-mamba-2-ssd": {
    why: "Mamba-2 prouve que les modèles à état constant peuvent calculer en produits matriciels sur Tensor Cores, expliquant la généralisation des architectures hybrides SSM + attention dans l’atlas.",
    use: "Pour comprendre pourquoi les couches Mamba-2 de Nemotron 3 restent rapides en prefill long et constantes en mémoire au décodage, tout en exigeant un état FP32.",
    source: m2Id,
  },
  "article-mooncake": {
    why: "Mooncake formalise la conception moderne des grappes d’inférence long contexte : traiter le cache KV distribué comme la ressource centrale autour de laquelle s’organisent routage, réplication et désagrégation P/D.",
    use: "Pour concevoir le dimensionnement d’un pool KV ou évaluer l’architecture `llm-d` / NIXL / MooncakeConnector sur un cluster OpenShift multi-nœuds.",
    source: mcId,
  },
  "article-flashinfer": {
    why: "FlashInfer est le moteur d’attention prioritaire sur Blackwell dans vLLM et SGLang. Son patron `plan()` / `run()` résout la tension entre longueurs de séquences dynamiques et graphes CUDA statiques.",
    use: "Pour comprendre comment un lot irrégulier s’exécute dans un graphe CUDA sans perte d’équilibre entre SM et pourquoi le tampon workspace doit être dimensionné.",
    source: fiId,
  },
  "article-nsa": {
    why: "Native Sparse Attention montre comment co-concevoir l’algorithme épars et le noyau GPU (blocs de 64 tokens, groupement GQA en SRAM) pour transformer une réduction théorique de FLOPs en gain de vitesse mesurable.",
    use: "Pour relier les indexeurs DSA (DeepSeek V4.1, Kimi K3.1 Pro) et QSA (Qwen 3.8/4) aux contraintes matérielles de coalescence HBM et d’intensité arithmétique en décodage long contexte.",
    source: nsaId,
  },
  "article-vattention": {
    why: "vAttention éclaire un choix fondamental d’architecture système : faut-il virtualiser le cache KV dans chaque noyau d’attention (PagedAttention / FlashInfer BSR) ou dans la MMU du GPU via CUDA VMM ?",
    use: "Pour évaluer le surcoût d’indirection des noyaux paginés sur très longs prefills (192k) face aux contraintes de granularité de page physique (2 Mio vs 64 Kio) et de portabilité CUDA/ROCm.",
    source: vaId,
  },
}

export const studies: Record<string, PaperStudy> = {
  "article-flashattention-3": {
    vocabulary: [
      { term: "Spécialisation de warps", meaning: "Séparation au sein d’un bloc entre un groupe producteur chargé uniquement des copies TMA et des groupes consommateurs chargés des calculs WGMMA et softmax.", lesson: "gemm-specialisation-warps" },
      { term: "Ordonnancement ping-pong", meaning: "Alternance de deux warpgroups consommateurs afin que l’un exécute le softmax pendant que l’autre occupe les Tensor Cores." },
      { term: "Traitement incohérent (Hadamard)", meaning: "Multiplication de Q et K par une matrice orthogonale aléatoire afin d’étaler les valeurs aberrantes avant la quantification FP8." },
    ],
    mechanism: [
      { title: "Découpler chargement HBM et calcul Tensor Core", paragraphs: [
        "Sur Hopper (SM90), FlashAttention-2 n’atteignait qu’environ 35 % du pic Tensor Core parce que ses boucles synchrones laissaient les unités matricielles inactives pendant le chargement de K/V et le calcul du softmax. FlashAttention-3 dédie un warpgroup producteur aux transferts TMA asynchrones et réalloue ses registres inutilisés (`setmaxnreg`) aux warpgroups consommateurs.",
        "Deux warpgroups consommateurs alternent ensuite leurs phases : lorsque le premier lance `wgmma.mma_async` pour `QKᵀ` et `PV`, le second calcule les exponentielles et la normalisation du softmax. Les barrières matérielles assurent la progression continue du pipeline.",
      ], source: fa3(6, "§3.1–3.2, algorithme 1 p. 5, figures 1–2 p. 6 et algorithme 2 p. 7") },
      { title: "Maîtriser l’erreur numérique en FP8 E4M3", paragraphs: [
        "Quantifier directement Q, K et V par tenseur en FP8 E4M3 dégrade fortement l’attention dès qu’un canal contient des valeurs aberrantes (outliers). Les auteurs appliquent d’abord une quantification par blocs adaptée aux tuiles, puis multiplient Q et K par une matrice orthogonale de Hadamard aléatoire (`M Mᵀ = I`), ce qui laisse `QKᵀ` invariant tout en répartissant l’amplitude des outliers.",
        "L’accumulateur reste en FP32 et l’opération nécessite une transposition en mémoire pour satisfaire la disposition registre FP8 exigée par `wgmma` (figures 3–4, p. 8).",
      ], source: fa3(8, "§3.3 quantification par blocs et traitement incohérent, figures 3–4 p. 8 et §4.3 tableau 3 p. 12") },
    ],
    diagram: {
      file: "figures/articles/article-flashattention-3.svg",
      title: "Pipeline asynchrone TMA, ping-pong et FP8 incohérent de FlashAttention-3",
      alt: "Quatre panneaux illustrant le producteur TMA, les deux consommateurs ping-pong WGMMA et Softmax, la rotation Hadamard FP8 et les chiffres d’ablation FP16 sur H100.",
      caption: "Schéma synthétique des trois contributions de Shah et al. sur Hopper H100.",
      clickablePanels: true,
      regions: [
        { label: "Producteur TMA", box: [2.08, 16.09, 27.92, 53.04], explanation: "Un warpgroup dédié émet les copies TMA vers la mémoire partagée et libère ses registres pour les consommateurs." },
        { label: "Consommateurs ping-pong", box: [32.92, 16.09, 34.17, 53.04], explanation: "Deux warpgroups alternent WGMMA et Softmax (figures 1–2, p. 6) afin de masquer la latence non matricielle." },
        { label: "FP8 incohérent", box: [70, 16.09, 27.92, 53.04], explanation: "La rotation orthogonale Hadamard + quantification par blocs réduit le RMSE FP8 de 2,4e−2 à 9,1e−3 (2,6×, §4.3 tableau 3)." },
        { label: "Ablation FP16 H100", box: [2.08, 73.04, 95.83, 22.61], explanation: "Retirer séparément le pipelining (582) ou la spécialisation (570) réduit le débit FP16 face au noyau complet (661 TFLOPs/s)." },
      ],
      source: fa3(6, "Figures 1–2 p. 6, tableau 2 p. 11 et §4.3 tableau 3 p. 12"),
    },
    worked: {
      title: "Lire les ablations indépendantes FP16 sur H100",
      assumptions: "Valeurs d’ablation FP16 mesurées par les auteurs au tableau 2 (p. 11, un facteur retiré à la fois) et erreurs RMSE du tableau 3 (§4.3, p. 12) sur la distribution avec 0,1 % d’outliers.",
      steps: [
        { label: "Isoler la spécialisation", detail: "Passer d’un noyau sans spécialisation (4,105 ms · 570 TFLOPs/s) au noyau complet (3,538 ms · 661 TFLOPs/s) accélère le noyau de 16 %." },
        { label: "Isoler le pipeline GEMM–Softmax", detail: "Garder la spécialisation sans recouvrement GEMM–Softmax coûte 4,021 ms (582 TFLOPs/s) : le recouvrement apporte à lui seul 13,6 % de gain." },
        { label: "Vérifier le gain FP8", detail: "Le RMSE passe de 2,4e−2 (baseline FP8 par tenseur) à 9,1e−3 avec blocs + Hadamard, soit 2,4e−2 / 9,1e−3 ≈ 2,64× moins d’erreur." },
      ],
      conclusion: "C’est la combinaison de l’asynchronie TMA et du recouvrement softmax qui permet de franchir 660–740 TFLOPs/s sur H100.",
    },
    experiment: {
      title: "Ablation du pipelining FP16 sur H100 (Tableau 2, p. 11)",
      protocol: "Mesures sur NVIDIA H100 SXM5 (FP16). Tableau 2 : ablation indépendante (un facteur retiré à la fois). Au tableau 3 (§4.3, p. 12), la quantification par blocs + rotation Hadamard en FP8 réduit le RMSE de 2,4e−2 à 9,1e−3 (2,6×).",
      columns: ["Configuration H100 FP16 (Tab. 2)", "Temps (ms)", "Débit (TFLOPs/s)"],
      rows: [
        ["FA3 complet", "3,538", "661"],
        ["Sans pipeline GEMM–Softmax", "4,021", "582"],
        ["Sans spécialisation warps", "4,105", "570"],
      ],
      interpretation: "Chaque étage d’asynchronie contribue de façon mesurable (jusqu’à 740 TFLOPs/s FP16 sur le pic de la section 4, p. 9) ; en FP8 (tableau 3), retirer le traitement incohérent ramène le RMSE de 9,1e−3 à 2,4e−2.",
      boundary: "Ces résultats portent sur Hopper H100 (SM90) et ne constituent pas une mesure sur Blackwell B300 ou AMD MI355X.",
      source: fa3(11, "Tableau 2 p. 11 et tableau 3 p. 12"),
    },
    check: { question: "Pourquoi la multiplication orthogonale par Hadamard (Q·M, K·M) ne modifie-t-elle pas le résultat mathématique exact de l’attention ?", answer: "Parce que M étant orthogonale (M·Mᵀ = I), le produit scalaire (Q·M)(K·M)ᵀ = Q·(M·Mᵀ)·Kᵀ = Q·Kᵀ est algébriquement identique." },
  },

  "article-flashattention-4": {
    vocabulary: [
      { term: "TMEM (Tensor Memory)", meaning: "Mémoire dédiée de 256 Kio par SM sur Blackwell qui héberge les accumulateurs de `tcgen05.mma` hors du banc de registres général.", lesson: "architecture-sm-cu" },
      { term: "MUFU.EX2", meaning: "Unité matérielle spéciale calculant l’exponentielle en base 2 (16 ops/cycle/SM sur B200, 32 sur B300, §2.2 p. 4)." },
      { term: "CuTe-DSL", meaning: "Langage embarqué en Python décrivant les dispositions et tuiles CUTLASS avec compilation JIT 22–32× plus rapide que C++.", lesson: "chaine-compilation-ptx-amdgcn" },
    ],
    mechanism: [
      { title: "Quand l’unité exponentielle rattrape les Tensor Cores", paragraphs: [
        "Entre Hopper et Blackwell, les FLOPs des Tensor Cores doublent tandis que l’unité `MUFU.EX2` reste à 16 opérations par cycle et par SM sur B200 (SM100). L’analyse de plafond par cycle (tableau 1, p. 6) montre que pour une tuile 128³, le calcul MMA et l’exponentielle exigent tous deux exactement 1 024 cycles, contre 768 pour la mémoire partagée.",
        "Sur B200, FlashAttention-4 déporte donc une fraction des `2^x` sur les unités FMA FP32 via un polynôme de Horner sur la partie fractionnaire. Le tableau 2 (p. 8) prouve qu’au degré 3, l’erreur polynomiale FP32 (`max 8,77e−5`, `moyenne 5,43e−5`) est largement dominée par l’arrondi BF16 (`max 3,90e−3`, `moyenne 1,41e−3`, soit un rapport de `≈ 44,5×` sur le max et `≈ 26×` sur la moyenne). Sur B300 (SM103, §2.2 p. 4), `MUFU.EX2` passe à 32 ops/cycle/SM, et le code amont FA4 (`FP8A-FA4-SM100`) y désactive l’émulation par défaut.",
      ], source: fa4(6, "§2.2 p. 4, §3.1, tableau 1 pp. 5–6 et tableau 2 p. 8") },
      { title: "Pipeline tcgen05 + TMEM et compilation CuTe-DSL", paragraphs: [
        "Contrairement à Hopper `wgmma`, `tcgen05.mma` est soumise par un seul fil et écrit ses accumulateurs dans TMEM (256 Kio/SM), ce qui supprime la pression registres des warps softmax. Le noyau alterne deux tuiles de requêtes (Haute et Basse) en ping-pong.",
        "Écrit en CuTe-DSL Python, le noyau compile en 2,5 s (avant) et 1,4 s (arrière) contre 55 s et 45 s en gabarits C++ FA3 (§4 tableau 4, p. 14), facilitant l’ajout de masques FlexAttention ou bloc-sparse.",
      ], source: fa4(14, "§3.1.2 figure 1 p. 6 et §4 tableau 4 p. 14") },
    ],
    diagram: {
      file: "figures/articles/article-flashattention-4.svg",
      title: "Co-conception Blackwell de FlashAttention-4",
      alt: "Quatre zones : roofline en cycles sur B200 avec B300 à 32 EXP2/clk, pipeline TMEM et tuiles High/Low Q, temps de compilation CuTe-DSL et portée B300.",
      caption: "Synthèse des goulots matériels Blackwell et des solutions logicielles de FlashAttention-4.",
      clickablePanels: true,
      regions: [
        { label: "Asymétrie cycles B200/B300", box: [2.08, 16.09, 30, 53.04], explanation: "Sur B200, EXP2 (1 024 cycles) égale MMA (1 024 cycles). B300 double EXP2 à 32 ops/cycle/SM (§2.2, p. 4)." },
        { label: "Pipeline TMEM", box: [33.96, 16.09, 32.08, 53.04], explanation: "Un seul fil soumet tcgen05 vers 256 Kio TMEM pendant que les warps softmax traitent la tuile opposée." },
        { label: "CuTe-DSL Python", box: [67.92, 16.09, 30, 53.04], explanation: "Accélère la compilation de 22× (avant) et 32× (arrière) face aux gabarits C++ de FA3 (§4, tableau 4)." },
        { label: "Spécificité SM103", box: [2.08, 73.04, 95.83, 22.61], explanation: "Les figures 4–6 mesurent B200 (SM100) ; B300 (SM103) double EXP2 et le code amont FA4 [FP8A-FA4-SM100] y désactive l’émulation." },
      ],
      source: fa4(6, "Tableau 1 p. 6, tableau 2 p. 8, §4 tableau 4 p. 14 et figures 4–6 pp. 15–16"),
    },
    worked: {
      title: "Comparer le plafond EXP2 entre B200 (SM100) et B300 (SM103)",
      assumptions: "Tuile avant `M = 256, N = 128, d = 128` (32 768 exponentielles par tuile de scores `M × N`), d’après l’équation (3) p. 5 et le tableau 1 p. 6.",
      steps: [
        { label: "Sur B200 (16 EXP2/cycle)", detail: "T_exp = (256 × 128) / 16 = 2 048 cycles, exactement égal au temps MMA (2 048 cycles). Tout retard softmax bloque le Tensor Core." },
        { label: "Sur B300 (32 EXP2/cycle)", detail: "T_exp = (256 × 128) / 32 = 1 024 cycles — moitié moins que MMA (2 048 cycles) et inférieur au trafic SMEM (1 536 cycles)." },
      ],
      conclusion: "Sur B300, le doublement matériel de l’unité exponentielle élimine le besoin d’émulation polynomiale FMA qui économisait des cycles sur B200.",
    },
    experiment: {
      title: "Cycles sur puce (Tableau 1) et temps de compilation (Tableau 4)",
      protocol: "Analyse analytique de cycle par SM sur Blackwell B200 (tableau 1) et mesure de compilation d’un noyau unique FA3 C++ vs FA4 CuTe-DSL (tableau 4).",
      columns: ["Métrique publiée", "Tuile 128³ / FA3", "Tuile 256×128² / FA4"],
      rows: [
        ["MMA compute (Tab. 1)", "1 024 cycles", "2 048 cycles"],
        ["Shared memory (Tab. 1)", "768 cycles", "1 536 cycles"],
        ["EXP2 B200 16/clk (Tab. 1)", "1 024 cycles", "2 048 cycles"],
        ["Compilation avant / arrière (Tab. 4)", "55 s / 45 s (FA3)", "2,5 s (22×) / 1,4 s (32×)"],
      ],
      interpretation: "Le co-design réduit à la fois le goulot d’exécution sur puce et la barrière de compilation pour de nouvelles variantes d’attention.",
      boundary: "Les temps de compilation concernent un noyau unique ; l’empreinte complète de démarrage d’un pod KServe dépend du nombre de variantes compilées et du cache monté.",
      source: fa4(14, "Tableau 1 p. 6 et tableau 4 p. 14"),
    },
    check: { question: "Pourquoi une erreur polynomiale de degré 3 (max 8,77e−5 · moyenne 5,43e−5 en FP32 sur 2ˣ) n’altère-t-elle pas la sortie BF16 du tableau 2 ?", answer: "Parce que le format BF16 ne dispose que de 7 bits de mantisse, dont l’erreur d’arrondi maximale (3,90e−3) et moyenne (1,41e−3) est respectivement ~44,5× et ~26× supérieure à l’erreur correspondante du polynôme de degré 3." },
  },

  "article-deepseek-v2-mla": {
    vocabulary: [
      { term: "Vecteur latent KV (c_t^KV)", meaning: "Projection bas-rang partagée de dimension d_c (512 dans DeepSeek-V2) stockée à la place des clés et valeurs multi-têtes.", lesson: "mla" },
      { term: "RoPE découplé", meaning: "Sous-vecteur dédié de dimension d_h^R (64) portant l’encodage de position rotatif afin de ne pas bloquer l’absorption matricielle.", lesson: "rope" },
      { term: "Absorption matricielle", meaning: "Fusion algébrique de W^UK dans Q et de W^UV dans W^O permettant de calculer l’attention de décodage directement dans l’espace latent.", lesson: "attention-decode-splitkv-mla" },
    ],
    mechanism: [
      { title: "Compression conjointe et incompatibilité avec RoPE naïf", paragraphs: [
        "En MHA, chaque token stocke `2 · n_h · d_h` valeurs par couche. MLA projette l’état caché `h_t` vers un unique vecteur compressé `c_t^KV = W^DKV h_t` de dimension `d_c = 512`, puis reconstruit théoriquement `k^C = W^UK c^KV` et `v^C = W^UV c^KV` (équations 9–11, p. 7). En décodage, l’associativité du produit matriciel permet d’absorber `W^UK` dans la requête et d’éviter totalement le stockage de K et V.",
        "Cependant, appliquer RoPE directement sur `k^C` insérerait une matrice de rotation dépendant de la position entre `W^Q` et `W^UK`, qui ne commutent pas ! DeepSeek-V2 résout ce blocage en concaténant une petite composante positionnelle découplée `k_t^R = RoPE(W^KR h_t)` de dimension 64 partagée entre têtes (équations 14–17, p. 8).",
      ], source: mla(8, "§2.1.2–2.1.3, équations 9–17 pp. 7–8") },
      { title: "Deux régimes de noyaux selon la phase", paragraphs: [
        "En décodage (limité par la bande passante HBM), le cache stocke seulement `512 + 64 = 576` éléments par couche, soit l’équivalent d’un GQA à 2,25 groupes (tableau 1, p. 9), tout en conservant l’expressivité multi-têtes de 128 têtes. Les noyaux absorbés (`FlashMLA`, `FLASHINFER_MLA`, `ROCM_AITER_MLA`) lisent ce latent compact directement.",
        "En prefill (limité par le calcul), les moteurs matérialisent plutôt `k^C` et `v^C` bloc par bloc pour bénéficier des noyaux FlashAttention standards.",
      ], source: mla(9, "Tableau 1 p. 9 et §2.1.2 p. 7") },
    ],
    diagram: {
      file: "figures/articles/article-deepseek-v2-mla.svg",
      title: "Architecture MLA : compression bas-rang, RoPE découplé et absorption",
      alt: "Quatre zones montrant la projection vers c_t^KV (512), la clé RoPE partagée (64), l’absorption de W^UK et W^UV en décodage et la comparaison du tableau 1.",
      caption: "Mécanisme algébrique qui relie la compression du cache KV de DeepSeek-V2 aux noyaux d’attention absorbés.",
      clickablePanels: true,
      regions: [
        { label: "Compression latente", box: [2.08, 16.09, 30, 53.04], explanation: "Un seul vecteur c_t^KV de dimension 512 remplace l’ensemble des clés et valeurs de contenu." },
        { label: "RoPE découplé", box: [33.96, 16.09, 30, 53.04], explanation: "Séparer 64 dimensions pour RoPE préserve la commutativité nécessaire à l’absorption de W^UK." },
        { label: "Absorption décodage", box: [65.83, 16.09, 32.08, 53.04], explanation: "W^UK fusionne dans Q ((q^C)ᵀ W^UK) et W^UV dans W^O : le noyau lit uniquement 576 éléments par couche en HBM (−98,2 % vs MHA-128)." },
        { label: "Bilan Tableau 1", box: [2.08, 73.04, 95.83, 22.61], explanation: "MLA consomme (9/2)·d_h par couche (équivalent GQA-2,25 ; −93,3 % au total vs DeepSeek 67B, fig. 1b) tout en surpassant MHA (Annexe D)." },
      ],
      source: mla(9, "Figure 3 p. 7, équations 9–17 pp. 7–8 et tableau 1 p. 9"),
    },
    worked: {
      title: "Comparer l’empreinte KV de MHA-128, GQA-8 et MLA-576",
      assumptions: "Une couche, dimension de tête `d_h = 128`, `n_h = 128` têtes Q, `d_c = 512`, `d_h^R = 64` (DeepSeek-V2, tableau 1 p. 9).",
      steps: [
        { label: "MHA complet", detail: "2 × 128 × 128 = 32 768 éléments stockés par token et par couche." },
        { label: "GQA à 8 groupes", detail: "2 × 8 × 128 = 2 048 éléments (16× plus compact que MHA)." },
        { label: "MLA (512 + 64)", detail: "576 éléments par token et par couche : 56,9× plus compact que MHA-128 et 3,56× plus compact que GQA-8 !" },
      ],
      conclusion: "Cette réduction de 3,56× face à GQA-8 multiplie directement la taille de lot soutenable en HBM et réduit d’autant le volume à transférer entre pods P et D via NIXL.",
    },
    experiment: {
      title: "Qualité de DeepSeek-V2 (21B activés) face aux modèles denses 70B (Tableau 2)",
      protocol: "Évaluation interne DeepSeek-AI (tableau 2, p. 15) dans un cadre unifié comparant DeepSeek-V2 (236B total / 21B activés, MLA + MoE) à LLaMA 3 70B (dense) et Mixtral 8×22B (39B activés).",
      columns: ["Modèle (paramètres activés)", "MMLU (5-shot)", "GSM8K (8-shot)", "HumanEval (0-shot)"],
      rows: [
        ["DeepSeek 67B (67B dense)", "71,3", "63,4", "45,1"],
        ["Mixtral 8×22B (39B MoE)", "77,6", "80,3", "53,1"],
        ["LLaMA 3 70B (70B dense)", "78,9", "83,0", "48,2"],
        ["DeepSeek-V2 (21B MLA+MoE)", "78,5", "79,2", "48,8"],
      ],
      interpretation: "Avec 3,3× moins de paramètres activés que LLaMA 3 70B et un cache KV réduit à 576 éléments/couche, DeepSeek-V2 reste au même niveau sur MMLU et HumanEval.",
      boundary: "Ces scores mesurent l’ensemble de l’architecture DeepSeek-V2 (données, MoE et MLA réunis), pas l’ablation isolée de MLA (présentée en annexe D, p. 31).",
      source: mla(15, "Tableau 2 p. 15 et tableau 1 p. 9"),
    },
    check: { question: "Pourquoi la dimension de requête absorbée dans un noyau MLA vaut-elle 576 alors que la sortie de valeur latente vaut 512 ?", answer: "Parce que le produit scalaire QK inclut les 512 composantes latentes plus les 64 composantes RoPE découplées (576), tandis que la somme pondérée sur les valeurs porte uniquement sur le vecteur latent de contenu (512)." },
  },

  "article-mamba-2-ssd": {
    vocabulary: [
      { term: "Matrice 1-semi-séparable (1-SS)", meaning: "Matrice triangulaire inférieure structurée dont chaque sous-bloc hors diagonale est de rang 1, unifiant SSM sélectifs et attention linéaire masquée." },
      { term: "Algorithme SSD par blocs", meaning: "Décomposition d’une séquence en morceaux de longueur Q exécutée par multiplications matricielles (Tensor Cores) + court scan inter-blocs.", lesson: "noyaux-ssm-etat-recurrent" },
      { term: "État récurrent O(1)", meaning: "Matrice fixe de taille (N × P) par tête résumant tout le passé sans grandir avec la longueur de la séquence.", lesson: "etat-recurrent" },
    ],
    mechanism: [
      { title: "Relier récurrence linéaire et produits matriciels", paragraphs: [
        "Les SSM comme Mamba-1 évitaient la complexité quadratique de l’attention, mais leur balayage sélectif ne pouvait pas utiliser les Tensor Cores, limitant la vitesse d’entraînement et de prefill. Dao et Gu démontrent que restreindre la matrice de transition `A_t` à un multiple scalaire de l’identité (`a_t I`) rend la transformation équivalente à une attention linéaire masquée par une matrice de décroissance 1-semi-séparable.",
        "L’algorithme SSD (p. 22) coupe la séquence T en T/Q blocs : les interactions à l’intérieur de chaque bloc et les projections d’état deviennent quatre multiplications matricielles par lots (`BMM`) réparties sur trois étapes saturant les Tensor Cores, reliées par un minuscule scan scalaire de longueur T/Q.",
      ], source: m2(22, "§6–7, figure 1 p. 2 et analyse de complexité p. 22") },
      { title: "Complémentarité avec quelques couches d’attention", paragraphs: [
        "L’article montre aussi que les motifs multi-têtes d’attention (MHA, MQA, GQA) se transposent directement aux couches SSD (p. 24). Au tableau 3 (p. 31, échelle 2,7B), intercaler seulement 6 couches d’attention parmi 58 couches SSD (Mamba-2-Attention) surpasse à la fois Mamba-2 pur et Transformer++ sur The Pile et en zéro-shot.",
        "C’est exactement ce principe hybride qui fonde aujourd’hui Nemotron 3 Super/Ultra (Mamba-2 + attention) et Qwen 3.8/4 (GDN + attention).",
      ], source: m2(31, "§7.2 p. 24 et §9.2–9.3 tableau 3 p. 31") },
    ],
    diagram: {
      file: "figures/articles/article-mamba-2-ssd.svg",
      title: "Dualité SSD de Mamba-2 : prefill matriciel, décodage O(1) et hybrides",
      alt: "Quatre panneaux illustrant la dualité forme récurrente vs matricielle, les BMM de l’algorithme SSD par blocs, le tableau 3 des hybrides 2,7B (p. 31) et le gain matériel.",
      caption: "Comment la contrainte scalaire sur A_t débloque les Tensor Cores tout en préservant l’état constant.",
      clickablePanels: true,
      regions: [
        { label: "Dualité SSM ↔ Attention", box: [2.08, 16.09, 30, 53.04], explanation: "Une même couche s’évalue comme récurrence O(1) en décodage ou comme matrice structurée en prefill." },
        { label: "SSD par blocs (BMM)", box: [33.96, 16.09, 32.08, 53.04], explanation: "Pour N = P = Q, le coût O(TN²) par tête s’exécute en 4 BMM sur 3 étapes Tensor Cores." },
        { label: "Hybrides Tableau 3", box: [67.92, 16.09, 30, 53.04], explanation: "Ajouter 6 couches d’attention à Mamba-2 fait descendre la perplexité Pile de 6,09 à 5,95 (p. 31)." },
        { label: "Bilan matériel", box: [2.08, 73.04, 95.83, 22.61], explanation: "2–8× plus rapide que Mamba-1 et plus rapide que FlashAttention-2 dès 2K tokens (§9.3, p. 31)." },
      ],
      source: m2(22, "Figure 1 p. 2, p. 22 et tableau 3 / §9.3 p. 31"),
    },
    worked: {
      title: "Comparer le nombre de pas de scan entre Mamba-1 et Mamba-2 SSD",
      assumptions: "Séquence de prefill `T = 16 384` tokens, longueur de bloc SSD `Q = 64` (d’après la décomposition p. 22).",
      steps: [
        { label: "Scan pur (Mamba-1)", detail: "Le scan séquentiel/associatif traverse l’intégralité des 16 384 positions sans utiliser les Tensor Cores." },
        { label: "SSD par blocs (Mamba-2)", detail: "La séquence est coupée en 16 384 / 64 = 256 blocs. Le travail intra-bloc (98 %+ des FLOPs) passe en BMM sur Tensor Cores et le scan inter-blocs ne porte plus que sur 256 étapes (64× moins long)." },
      ],
      conclusion: "Découper par blocs de 64 déplace l’essentiel du travail des unités vectorielles vers les unités matricielles (Tensor/Matrix Cores).",
    },
    experiment: {
      title: "Évaluations 2,7B sur The Pile (300B tokens · Tableau 3, p. 31)",
      protocol: "Modèles de 2,7B paramètres (64 couches), même tokenizer GPT-NeoX, entraînés sur 300B tokens de The Pile. Pile ppl (plus bas est meilleur), précision moyenne sur 7 tâches zéro-shot (plus haut est meilleur).",
      columns: ["Architecture (2,7B · 300B tok)", "Pile ppl ↓", "LAMBADA acc ↑", "Moyenne 7 tâches ↑"],
      rows: [
        ["Transformer++", "6,13", "70,3", "60,2"],
        ["Mamba-2 (64 SSD)", "6,09", "69,7", "60,2"],
        ["Mamba-2-MLP (32 SSD + 32 MLP)", "6,13", "69,3", "59,6"],
        ["Mamba-2-Attention (58 SSD + 6 Attn)", "5,95", "71,1", "61,0"],
      ],
      interpretation: "Mamba-2 pur égale Transformer++ (60,2 %), et l’hybride avec 6 couches d’attention obtient le meilleur score sur la perplexité (5,95) et la moyenne (61,0 %).",
      boundary: "Résultats publiés à l’échelle 2,7B ; les modèles hybrides de l’atlas à 120B–550B ajoutent MoE, quantification et gestion de snapshots en service.",
      source: m2(31, "Tableau 3 et §9.3 p. 31"),
    },
    check: { question: "Pourquoi Mamba-2 pur peut-il être moins rapide à entraîner qu’un Transformer à courte séquence (ex. 2K) malgré le gain de SSD ?", answer: "Comme le note le §9.3 (p. 31), à nombre de paramètres égal, un Transformer comporte L/2 couches MLP (très efficaces sur GPU) et L/2 couches d’attention, alors que Mamba-2 pur comporte L couches SSD." },
  },

  "article-mooncake": {
    vocabulary: [
      { term: "Pool KVCache distribué", meaning: "Stockage unifié regroupant la DRAM CPU, les SSD et les NIC RDMA de toute la grappe pour conserver les blocs KV par hachage.", lesson: "cache-prefixe" },
      { term: "Conductor", meaning: "Ordonnanceur global choisissant le couple Prefill/Decode selon la localité du préfixe, la charge et la faisabilité des SLO." },
      { term: "Rejet précoce prédictif", meaning: "Refus immédiat d’une requête sous surcharge lorsque le délai prédit violerait de toute façon les SLO, évitant de gaspiller du prefill." },
    ],
    mechanism: [
      { title: "Repenser la grappe autour du cache KV plutôt que du calcul", paragraphs: [
        "Dans les charges long contexte en production (Kimi), la HBM des GPU est saturée par le cache KV alors que la DRAM CPU, les SSD et les liens RDMA des serveurs restent largement sous-utilisés. Mooncake (figure 1 p. 2, figure 3 p. 5) transforme ces ressources en un pool KVCache hétérogène adressé par hachage de préfixe.",
        "Les pools Prefill et Decode sont strictement séparés afin que de longs prefills ne dégradent jamais le TBT des utilisateurs en décodage. Le composant `Messenger` (§3.2, p. 5 — ouvert par la suite sous le nom *Mooncake Transfer Engine*) transfère les blocs KV couche par couche en RDMA depuis le prefill vers la **DRAM CPU du nœud decode** avant chargement GPU.",
      ], source: mc(5, "§1–3, figure 1 p. 2 et §3.2 figure 3 p. 5") },
      { title: "Réplication des blocs chauds et ordonnancement Conductor", paragraphs: [
        "L’analyse de traces réelles (§4, p. 8) révèle un fort déséquilibre : plus de 50 % des blocs ne sont jamais relus alors que certains préfixes système sont sollicités des dizaines de milliers de fois. Mooncake réplique ces blocs chauds sur plusieurs nœuds pour éviter les goulots RDMA.",
        "L’algorithme Conductor (algorithme 1, p. 10) sélectionne le nœud prefill **minimisant le TTFT estimé** (temps de transfert du cache + file), tandis que la stratégie de rejet précoce prédictif (§7.2–7.4 pp. 12–14, tableau 3 p. 17) refuse les requêtes excédentaires en cas de pic afin de préserver le goodput des requêtes admises.",
      ], source: mc(10, "§4 tableau 1 p. 8, §6 algorithme 1 p. 10, §7.2–7.4 pp. 12–14 et tableau 3 p. 17") },
    ],
    diagram: {
      file: "figures/articles/article-mooncake.svg",
      title: "Architecture Mooncake : Conductor, pools P/D et cache KV hétérogène",
      alt: "Quatre panneaux illustrant Conductor avec rejet précoce, les pools Prefill et Decode reliés par Messenger en RDMA, le pool HBM/DRAM/SSD avec taux LRU du tableau 1 et le protocole A800.",
      caption: "Organisation d’une grappe centrée sur le KVCache distribué et son écho dans vLLM/llm-d.",
      clickablePanels: true,
      regions: [
        { label: "Conductor & rejet précoce", box: [2.08, 16.09, 30, 53.04], explanation: "Minimise le TTFT estimé (Alg. 1, p. 10) et protège les SLO sous surcharge (§7.2–7.4, Tab. 3)." },
        { label: "Pools P/D & Messenger", box: [33.96, 16.09, 32.08, 53.04], explanation: "Sépare prefill et décodage ; Messenger diffuse les blocs KV couche par couche vers la DRAM CPU du nœud decode (p. 5)." },
        { label: "Pool HBM/DRAM/SSD", box: [67.92, 16.09, 30, 53.04], explanation: "Les blocs sont indexés par hachage ; le taux LRU atteint 0,55 dès 50k blocs." },
        { label: "Évaluation & lien llm-d", box: [2.08, 73.04, 95.83, 22.61], explanation: "Évalué sur 8×A800 + RDMA 800 Gbit/s ; principes repris par NixlConnector et MooncakeConnector." },
      ],
      source: mc(8, "Figure 1 p. 2, §3.2 p. 5, tableau 1 p. 8, algorithme 1 p. 10 et tableaux 2–3 pp. 15–17"),
    },
    worked: {
      title: "Estimer le temps de transfert RDMA d’un préfixe dans Mooncake",
      assumptions: "Prompt moyen ArXiv Summarization du tableau 2 (`8 088` tokens), modèle type LLaMA2-70B en GQA-8 FP16 (`80 × 2 × 8 × 128 × 2 o = 327 680 o = 320 Kio/token`), lien RDMA utile `80 Go/s` (sur 800 Gbit/s).",
      steps: [
        { label: "Calculer le volume KV", detail: "8 088 × 327 680 o = 2,65 Go (2,47 Gio) de cache KV pour l’ensemble des 80 couches." },
        { label: "Calculer la durée de transfert", detail: "2,65 Go / 80 Go/s ≈ 33,1 ms sur un lien 800 Gbit/s (soit ~0,41 ms/couche en recouvrement, contre ~2,12 s sur un réseau Ethernet 10 Gbit/s sans RDMA !)." },
      ],
      conclusion: "La désagrégation P/D n’est viable sous SLO serrés que lorsque le lien réseau RDMA transfère les gigaoctets de KV en quelques dizaines de millisecondes.",
    },
    experiment: {
      title: "Taux de hit du pool KV selon la capacité (Tableau 1, p. 8) et traces (Tableau 2, p. 15)",
      protocol: "Tableau 1 : simulation de politiques de cache sur traces de production Kimi. Tableau 2 : charges d’évaluation end-to-end sur nœuds 8×A800-80 Go (RDMA 800 Gbit/s).",
      columns: ["Capacité (blocs) · Tab. 1", "LRUCache", "LFUCache", "LengthAwareCache"],
      rows: [
        ["1 000 blocs", "0,34", "0,34", "0,34"],
        ["10 000 blocs", "0,46", "0,40", "0,40"],
        ["30 000 blocs", "0,54", "0,50", "0,50"],
        ["50 000+ blocs", "0,55", "0,55", "0,53–0,55"],
      ],
      interpretation: "Dès 30 000 à 50 000 blocs en DRAM/SSD, LRU atteint presque son plafond asymptotique (0,54–0,55) et surpasse LFU aux capacités intermédiaires.",
      boundary: "Les taux de hit reflètent les traces Kimi mesurées ; une charge sans préfixes partagés (comme ArXiv ~0 % au tableau 2) ne profite pas de la mise en cache mais continue de bénéficier de la séparation P/D.",
      source: mc(8, "Tableau 1 p. 8 et tableau 2 p. 15"),
    },
    check: { question: "Pourquoi Mooncake rejette-t-il certaines requêtes avant même de lancer leur prefill lors d’un pic de charge ?", answer: "Parce qu’exécuter un long prefill pour une requête dont le délai en file dépassera de toute façon le SLO consomme du GPU et de la HBM qui feront aussi échouer les requêtes suivantes." },
  },

  "article-flashinfer": {
      vocabulary: [
      { term: "Format BSR (Block-Sparse Row)", meaning: "Représentation matricielle creuse par blocs unifiant cache paginé, lots irréguliers et arbres de préfixes.", lesson: "flashinfer" },
      { term: "Modèle Inspector-Executor (plan / run)", meaning: "Séparation entre la planification dynamique sur CPU (`plan()`) et l’exécution GPU (`run()`) capturable dans un graphe CUDA.", lesson: "cuda-graph" },
      { term: "Attention en cascade", meaning: "Séparation du préfixe partagé (calculé une fois pour tout le lot en tuile dense) et des suffixes propres à chaque requête.", lesson: "cache-prefixe" },
    ],
    mechanism: [
      { title: "Unifier tous les schémas de cache KV sous BSR", paragraphs: [
        "Les moteurs d’inférence manipulent des dispositions KV hétérogènes : tableaux contigus en prefill, tables de pages dans vLLM, arbres radix dans SGLang, masques de fenêtre glissante ou de décodage spéculatif. FlashInfer (figures 2–3, p. 4) les unifie tous comme des matrices creuses par blocs (BSR), permettant de décomposer un préfixe partagé par N requêtes en une attention dense commune suivie d’une fusion log-sum-exp avec les suffixes.",
      ], source: fi(4, "§3.1, figures 2–3 p. 4") },
      { title: "Équilibrer des lots irréguliers à l’intérieur d’un CUDA Graph", paragraphs: [
        "Si un lot mélange des contextes de 200 et 32 000 tokens, affecter naïvement un bloc par requête crée un retardataire qui bloque tout le pas. L’algorithme 1 (p. 7) découpe les séquences longues et regroupe les courtes dans `plan()` sur CPU, écrit le plan dans un tampon GPU de taille fixe, puis rejoue `g.replay()` qui appelle `attn.run()` à travers toutes les couches sans sortir du graphe CUDA (listing 1, p. 8).",
      ], source: fi(8, "§3.3, algorithme 1 p. 7 et listing 1 p. 8") },
    ],
    diagram: {
      file: "figures/articles/article-flashinfer.svg",
      title: "FlashInfer : BSR composable, plan/run compatible CUDA Graph et gains ITL",
      alt: "Quatre panneaux présentant le format BSR composable, la séparation CPU plan() / GPU CUDA Graph run(), les mesures ITL SGLang sur H100 et le rôle actuel dans vLLM/SGLang.",
      caption: "Architecture du moteur d’attention FlashInfer et son intégration dans les serveurs LLM.",
      clickablePanels: true,
      regions: [
        { label: "Format BSR composable", box: [2.08, 16.09, 30, 53.04], explanation: "Un seul modèle de noyau couvre pages KV, lots irréguliers et cascades de préfixes partagés." },
        { label: "plan() / run() + CUDA Graph", box: [33.96, 16.09, 32.08, 53.04], explanation: "plan() équilibre les longueurs sur CPU ; run() s’exécute à l’intérieur du graphe CUDA capturé (Listing 1, p. 8)." },
        { label: "Gains ITL sur H100", box: [67.92, 16.09, 30, 53.04], explanation: "Les 4 médianes tracées en Fig. 7 réduisent l’ITL de 26,7 à 50,3 % (résumé : 29–69 %) ; la Fig. 9 mesure −28 à −30 % sur Streaming-LLM." },
        { label: "Déploiement Blackwell", box: [2.08, 73.04, 95.83, 22.61], explanation: "Backend prioritaire sur SM100/SM103 dans vLLM v0.35.0 ; écosystème CUDA uniquement." },
      ],
      source: fi(8, "Figures 2–3 p. 4, algorithme 1 p. 7 et figure 7 p. 8"),
    },
    worked: {
      title: "Mesurer l’impact de FlashInfer sur l’ITL médian de SGLang (Figure 7)",
      assumptions: "Valeurs lues sur les barres de la figure 7 (p. 8), SGLang v0.3.4 sur H100 en FP16, cadence réglée pour maintenir P99 TTFT < 200 ms.",
      steps: [
        { label: "Llama 3.1 8B (1×H100)", detail: "ShareGPT : ITL médian passe de 29,6 ms (Triton) à 21,7 ms (FlashInfer), soit −26,7 %. Charge Variable (512–2 048) : 13,5 → 9,1 ms (−32,6 %)." },
        { label: "Llama 3.1 70B (4×H100)", detail: "ShareGPT : 48,3 → 24,0 ms (−50,3 %, facteur 2,01×). Variable : 30,7 → 21,8 ms (−29,0 %)." },
      ],
      conclusion: "L’équilibrage de charge entre SM et les tuiles spécialisées de décodage divisent jusqu’à deux fois la latence inter-tokens à qualité numérique équivalente.",
    },
    experiment: {
      title: "Latence inter-tokens (ITL) et TTFT médians : SGLang Triton vs FlashInfer v0.2 (Figure 7, p. 8)",
      protocol: "SGLang v0.3.4, CUDA 12.4, PyTorch 2.4.0, FP16 sur H100 SXM 80 Go, jeux ShareGPT et Variable (512–2 048 tokens), P99 TTFT < 200 ms. Le graphique ci-dessous compare directement les colonnes ITL médian (plus bas est meilleur).",
      columns: ["Modèle · Charge (H100)", "ITL Triton (ms)", "ITL FlashInfer (ms)", "TTFT Triton → FI (ms)"],
      rows: [
        ["Llama 3.1 8B · ShareGPT", "29,6", "21,7", "49,2 → 38,8"],
        ["Llama 3.1 8B · Variable", "13,5", "9,1", "61,8 → 53,2"],
        ["Llama 3.1 70B (4×) · ShareGPT", "48,3", "24,0", "141,2 → 115,6"],
        ["Llama 3.1 70B (4×) · Variable", "30,7", "21,8", "165,2 → 157,8"],
      ],
      interpretation: "FlashInfer réduit simultanément l’ITL médian (−26,7 % à −50,3 % sur ces quatre points) et le TTFT dans les quatre configurations évaluées.",
      boundary: "Comparaison réalisée contre le backend Triton de SGLang v0.3.4 sur H100 FP16 ; les résultats B300 (vLLM v0.35.0 / FlashInfer v0.7.7) nécessitent une mesure dédiée.",
      source: fi(8, "§4.1 et figure 7 p. 8"),
    },
    check: { question: "Pourquoi `attn.plan()` est-il exécuté hors du graphe CUDA alors que `attn.run()` est capturé dedans ?", answer: "Parce que `plan()` inspecte sur CPU les longueurs de séquences dynamiques de l’itération courante pour recalculer la répartition des tuiles et écrire les indices dans un tampon fixe ; une fois ce tampon mis à jour, le graphe GPU `run()` peut être rejoué sans recompilation." },
  },

  "article-nsa": {
    vocabulary: [
      { term: "Branche comprimée (cmp)", meaning: "Compression de blocs de l = 32 tokens (pas d = 16) en représentations grossières capturant le contexte global.", lesson: "attention-eparse-materielle" },
      { term: "Branche sélectionnée (slc)", meaning: "Sélection top-k de n = 16 blocs contigus de l’ = 64 tokens conservés en pleine résolution à partir des scores d’importance.", lesson: "dsa" },
      { term: "Chargement par groupe GQA", meaning: "Organisation du noyau Triton chargeant toutes les têtes Q d’un groupe GQA ensemble en SRAM afin qu’elles partagent les mêmes blocs KV contigus.", lesson: "gqa" },
    ],
    mechanism: [
      { title: "Trois branches complémentaires entraînées nativement", paragraphs: [
        "Contrairement aux méthodes d’élagage appliquées uniquement après entraînement, Native Sparse Attention (figure 2, p. 3 ; §3.2–3.3, pp. 6–8) entraîne le modèle directement avec une attention éparse structurée en trois voies parallèles : compression grossière par blocs (`l = 32`, pas `d = 16`), sélection fine par blocs contigus (`n = 16` blocs de `l’ = 64` tokens, incluant 1 bloc initial et 2 blocs locaux fixes, §4.1 p. 10), et fenêtre glissante locale (`w = 512`).",
        "La sortie finale combine les trois attentions par des portes apprises `g_t^c` (Éq. 5, p. 6) par position et par tête, évitant que la branche locale n’étouffe l’apprentissage des blocs distants.",
      ], source: nsa(3, "Figure 2 p. 3, §3.2–3.3 pp. 6–8 et §4.1 p. 10") },
      { title: "Co-conception du noyau Triton pour les groupes GQA", paragraphs: [
        "Sur GPU, sauter des tokens isolés détruit la coalescence mémoire et l’efficacité des tuiles Tensor Core. Dans la conception du noyau Triton NSA (§3.4 pp. 8–9 et figure 3 p. 9), toutes les têtes de requête d’un même groupe GQA partagent les mêmes indices de blocs KV sélectionnés.",
        "Le noyau charge donc tout le groupe de requêtes Q en mémoire sur puce puis parcourt les blocs contigus de 64 tokens de K et V : chaque lecture HBM est coalescée et réutilisée par tout le groupe, rendant la réduction du volume mémoire (tableau 4, p. 14) directement exploitable.",
      ], source: nsa(9, "§3.4 conception du noyau aligné matériel pp. 8–9, figure 3 p. 9 et tableau 4 p. 14") },
    ],
    diagram: {
      file: "figures/articles/article-nsa.svg",
      title: "Native Sparse Attention : trois branches à portes, noyau GQA et réduction 11,6×",
      alt: "Quatre panneaux présentant les trois branches parallèles de NSA, le chargement groupé GQA en SRAM du noyau Triton, le tableau 4 de réduction mémoire de 8k à 64k (11,6×) et le lien avec DSA et QSA.",
      caption: "Co-conception algorithme/noyau de Native Sparse Attention pour aligner la sparsité sur les Tensor Cores et la HBM.",
      clickablePanels: true,
      regions: [
        { label: "Trois branches à portes", box: [2.08, 16.09, 30, 53.04], explanation: "Compression grossière (l=32, d=16), top-16 blocs contigus de 64 tokens et fenêtre locale de 512 tokens pondérés par des portes apprises (Fig. 2, p. 3)." },
        { label: "Noyau Triton groupé GQA", box: [33.96, 16.09, 32.08, 53.04], explanation: "Toutes les têtes Q d’un groupe GQA partagent les mêmes blocs sélectionnés et sont chargées ensemble en SRAM pour des lectures HBM coalescées de 64 tokens (Fig. 3, p. 9)." },
        { label: "Volume mémoire Tableau 4", box: [67.92, 16.09, 30, 53.04], explanation: "De 8k à 64k contexte, les lectures KV passent de 8 192 à 2 048 (4,0×) puis de 65 536 à 5 632 tokens équivalents (11,6×, Tableau 4 p. 14)." },
        { label: "Lien avec l’atlas (DSA / QSA)", box: [2.08, 73.04, 95.83, 22.61], explanation: "Les mêmes contraintes de blocs contigus et d’indexation apparaissent dans DSA (DeepSeek V4.1, Kimi K3.1 Pro, GLM 5.3) et QSA (Qwen 3.8/4)." },
      ],
      source: nsa(9, "Figure 2 p. 3, figure 3 p. 9 et tableau 4 p. 14"),
    },
    worked: {
      title: "Décomposer les 5 632 tokens équivalents lus par NSA à 64k contexte",
      assumptions: "Hyperparamètres du tableau 4 (p. 14) : longueur `T = 65 536`, pas de compression `d = 16`, `n = 16` blocs sélectionnés de longueur `l’ = 64`, fenêtre locale `w = 512`.",
      steps: [
        { label: "Branche comprimée", detail: "65 536 / 16 = 4 096 vecteurs K/V comprimés lus pour couvrir tout le contexte global." },
        { label: "Branche sélectionnée + fenêtre", detail: "16 × 64 = 1 024 tokens contigus sélectionnés + 512 tokens de fenêtre glissante = 1 536 tokens haute résolution (constants quel que soit T)." },
        { label: "Ratio de réduction", detail: "4 096 + 1 536 = 5 632 tokens équivalents lus, contre 65 536 en attention complète : 65 536 / 5 632 = 11,64× (11,6× au tableau 4)." },
      ],
      conclusion: "Parce que les branches sélectionnée et locale restent constantes (1 536 tokens), le gain de bande passante croît avec la longueur du contexte jusqu’à la limite asymptotique d = 16×.",
    },
    experiment: {
      title: "Volume d’accès mémoire au décodage : attention complète vs NSA (Tableau 4, p. 14)",
      protocol: "Analyse du nombre équivalent de tokens KV lus par opération d’attention en décodage (d = 16, n = 16, l’ = 64, w = 512) et accélération théorique attendue en régime limité bande passante HBM.",
      columns: ["Contexte", "Attention dense (tok)", "NSA (tok)", "Gain attendu (×)"],
      rows: [
        ["8k (8 192)", "8192", "2048", "4,0"],
        ["16k (16 384)", "16384", "2560", "6,4"],
        ["32k (32 768)", "32768", "3584", "9,1"],
        ["64k (65 536)", "65536", "5632", "11,6"],
      ],
      interpretation: "Le facteur de réduction passe de 4,0× à 8k à 11,6× à 64k contexte, tout en préservant la qualité sur les benchmarks généraux et long contexte de l’article (tableaux 1–2, pp. 10–11).",
      boundary: "Le tableau 4 exprime une réduction analytique du volume mémoire en décodage ; l’accélération réelle en service dépend aussi des projections linéaires, du surcoût d’indexation et de la taille du lot.",
      source: nsa(14, "Tableau 4 p. 14, tableaux 1–2 pp. 10–11"),
    },
    check: { question: "Pourquoi NSA force-t-il toutes les têtes Q d’un groupe GQA à sélectionner les mêmes blocs KV plutôt que des blocs différents par tête ?", answer: "Si chaque tête Q choisissait des blocs KV différents, il faudrait lire autant d’ensembles distincts de blocs depuis la HBM ; partager la sélection permet de charger le groupe Q en SRAM et de lire chaque bloc KV contigu une seule fois pour toutes les têtes du groupe." },
  },

  "article-vattention": {
    vocabulary: [
      { term: "CUDA VMM (Virtual Memory Management)", meaning: "API bas niveau (`cuMemAddressReserve`, `cuMemCreate`, `cuMemMap`) séparant l’espace d’adresses virtuelles GPU de l’allocation de trames physiques HBM.", lesson: "vattention-memoire-virtuelle" },
      { term: "Indirection de table de blocs", meaning: "Traduction logicielle réalisée dans chaque noyau PagedAttention pour convertir une position logique en adresse de bloc physique.", lesson: "cache-pagine" },
      { term: "Fragmentation interne de page", meaning: "Espace physique alloué dans la dernière page d’une séquence mais encore vide — critique avec les pages CUDA standard de 2 Mio." },
    ],
    mechanism: [
      { title: "Éliminer la réécriture des noyaux d’attention", paragraphs: [
        "PagedAttention supprime la fragmentation externe en découpant le cache KV en petits blocs non contigus, mais impose à chaque nouveau noyau d’attention (FlashAttention, FlashInfer, variantes MLA ou masques) une logique de table de pages et de parcours non contigu (§3, p. 4).",
        "vAttention renverse le problème : il réserve un grand tampon virtuellement contigu pour chaque séquence (`cuMemAddressReserve`) et mappe des trames physiques HBM uniquement au fil de la croissance réelle (`cuMemCreate` + `cuMemMap`, §5.2 p. 6). Les noyaux denses standards s’exécutent alors sans modification.",
      ], source: va(6, "§3 p. 4 et §5.2 p. 6 API CUDA VMM") },
      { title: "Pages fines et mappage asynchrone hors chemin critique", paragraphs: [
        "L’API CUDA VMM standard (`cuMem*`, tableau 3 p. 6) impose un minimum de 2 Mio par page physique, ce qui équivaut à 1 024 tokens par bloc pour Llama-3-8B TP1 et jusqu’à 4 096 tokens pour Yi-6B TP2 (tableau 8, p. 13). vAttention introduit des extensions dans le pilote open source NVIDIA (`vMem*`, §6.2 p. 9) à 64–256 Kio (ou, sans modifier le pilote, le découpage par tranches multi-couches §8.2 / tableau 10 p. 14) afin de ramener la granularité à 32–256 tokens par bloc.",
        "Pour éviter que les appels de mappage ne ralentissent le décodage, un fil d’arrière-plan pré-alloue et mappe les pages pendant l’itération précédente avant qu’une séquence n’atteigne la frontière de sa page courante (§6.1, pp. 8–9).",
      ], source: va(13, "§6.1–6.2 pp. 8–9, tableau 8 p. 13 et §8.2 / tableau 10 p. 14") },
    ],
    diagram: {
      file: "figures/articles/article-vattention.svg",
      title: "vAttention : cache KV virtuellement contigu par CUDA VMM sans PagedAttention",
      alt: "Quatre panneaux comparant PagedAttention (table de blocs dans le noyau) et vAttention (adresses virtuelles contiguës mappées par CUDA VMM), le cycle cuMemAddressReserve/Create/Map, la granularité du tableau 8 (64 Kio vs 2 Mio) et les compromis face à FlashInfer.",
      caption: "Déplacer l’indirection du cache KV depuis le noyau d’attention vers la mémoire virtuelle CUDA VMM.",
      clickablePanels: true,
      regions: [
        { label: "Paged vs Virtuel contigu", box: [2.08, 16.09, 30, 53.04], explanation: "PagedAttention traduit chaque bloc dans le noyau ; vAttention expose un tenseur virtuellement contigu à des noyaux denses non modifiés (§3 p. 4)." },
        { label: "Cycle CUDA VMM à la demande", box: [33.96, 16.09, 32.08, 53.04], explanation: "cuMemAddressReserve réserve l’espace virtuel sans HBM ; cuMemCreate et cuMemMap allouent des pages physiques en arrière-plan (§5.2, p. 6)." },
        { label: "Granularité Tableau 8", box: [67.92, 16.09, 30, 53.04], explanation: "À 2 Mio standard, Llama-3-8B TP1 alloue par blocs de 1 024 tokens ; des pages fines de 64 Kio ramènent le bloc à 32 tokens (Tableau 8, p. 13)." },
        { label: "Gains 192k & compromis", box: [2.08, 73.04, 95.83, 22.61], explanation: "FA2_vAttention gagne 1,24–1,26× en débit prefill 192k (§7.1 / Fig. 7 et Tab. 6 p. 10), mais reste lié à CUDA VMM face à FlashInfer BSR et AITER sur ROCm." },
      ],
      source: va(13, "§3 p. 4, §5.2 p. 6, §7.1 / Fig. 7 et Tab. 6 p. 10, et tableau 8 p. 13"),
    },
    worked: {
      title: "Calculer la taille de bloc logique pour une page physique de 64 Kio vs 2 Mio",
      assumptions: "Llama-3-8B (8 têtes KV, `d_h = 128`, FP16 = 2 o) en TP1 : chaque tenseur K (ou V) d’une couche consomme `8 × 128 × 2 = 2 048 o = 2 Kio` par token (tableau 8, p. 13).",
      steps: [
        { label: "Avec page CUDA VMM standard (2 Mio)", detail: "2 048 Kio / 2 Kio = 1 024 tokens par bloc physique (et 2 048 tokens en TP2 où chaque GPU ne garde que 4 têtes KV)." },
        { label: "Avec page fine vAttention (64 Kio)", detail: "64 Kio / 2 Kio = 32 tokens par bloc physique (et 64 tokens en TP2), réduisant par 32 la fragmentation interne en fin de séquence." },
      ],
      conclusion: "La mémoire virtuelle supprime le coût noyau de la pagination, mais exige des pages physiques fines (64–256 Kio) pour éviter que le dernier bloc partiel ne gaspille des mégaoctets par requête.",
    },
    experiment: {
      title: "Tokens par bloc physique selon la taille de page CUDA VMM (Tableau 8, p. 13)",
      protocol: "Nombre de tokens contenus dans un groupe de pages physiques pour Yi-6B (1 Kio/tok/tenseur en TP1) et Llama-3-8B (2 Kio/tok/tenseur en TP1). En §7.1 / figure 7 et tableau 6 (p. 10), FA2_vAttention accélère le débit de prefill 192k de 1,24× (Yi-6B / Yi-34B) à 1,26× (Llama-3-8B) face à FA2_Paged.",
      columns: ["Modèle · Parallélisme (Tab. 8)", "Page 64 Kio (tok)", "Page 256 Kio (tok)", "Page 2 Mio (tok)"],
      rows: [
        ["Yi-6B · TP1", "64", "256", "2048"],
        ["Yi-6B · TP2", "128", "512", "4096"],
        ["Llama-3-8B · TP1", "32", "128", "1024"],
        ["Llama-3-8B · TP2", "64", "256", "2048"],
      ],
      interpretation: "Sans pages fines, une page de 2 Mio représente 1 024 à 4 096 tokens par bloc, ce qui multiplie la fragmentation sur des requêtes courtes. Les pages de 64–256 Kio rétablissent une granularité comparable à vLLM.",
      boundary: "Les résultats de vAttention portent sur des GPU NVIDIA avec CUDA VMM (et un module pilote pour les pages < 2 Mio) ; ils ne se transposent pas directement à AMD ROCm ni aux arbres de partage multi-requêtes fins.",
      source: va(13, "Tableau 8 p. 13 et tableau 6 p. 10"),
    },
    check: { question: "Pourquoi vAttention permet-il d’accélérer le prefill 192k sans modifier le code mathématique de FlashAttention-2 ?", answer: "Parce que le noyau dense non paginé lit des tenseurs virtuellement contigus sans calcul d’indirection dans une table de blocs ni branchements de pagination à chaque tuile KV." },
  },
}

export const cases: Record<string, CaseStudy> = {
  "article-flashattention-3": {
    title: "Tester l’invariance du produit scalaire sous rotation orthogonale",
    simple: "Une matrice orthogonale de Hadamard étale une valeur aberrante sur toutes les coordonnées tout en préservant exactement le produit scalaire Q·K.",
    real: { title: "Traitement incohérent FP8 de FlashAttention-3 (Tableau 3, p. 12)", detail: "Étalonner un seul pic géant en FP8 écrase toutes les autres coordonnées à zéro. La rotation de Hadamard réduit l’amplitude maximale avant quantification.", source: fa3(12, "Tableau 3 p. 12") },
    setup: "Vecteur de dimension 4 avec un outlier : `q = [8, 0, 0, 0]` et `k = [1, 1, 1, 1]`. Produit scalaire exact = 8. On applique la matrice de Hadamard normalisée `H₄ / 2`.",
    states: [
      { label: "Avant Hadamard (pic à 8)", visual: bars("Amplitudes de q avant rotation", "valeur", 8, ["q[0] (outlier)", 8, "red"], ["q[1]", 0, "muted"], ["q[2]", 0, "muted"], ["q[3]", 0, "muted"]), operation: "Toute l’énergie de q est concentrée dans `q[0] = 8`. Un facteur d’échelle calibré sur 8 impose un pas grossier aux petites composantes.", result: "Amplitude max = 8,0 · ratio max/moyenne élevé." },
      { label: "Après Hadamard (étalé à 4)", visual: bars("Amplitudes de q·H après rotation orthogonale", "valeur", 8, ["(qH)[0]", 4, "green"], ["(qH)[1]", 4, "green"], ["(qH)[2]", 4, "green"], ["(qH)[3]", 4, "green"]), operation: "`qH = [4, 4, 4, 4]` et `kH = [2, 0, 0, 0]`. Le produit scalaire vaut `4×2 + 0 + 0 + 0 = 8`, strictement identique !", result: "Amplitude max divisée par 2 (8 → 4, et par √d en grande dimension), réduisant fortement l’erreur de quantification FP8." },
    ],
    insight: "Plus la dimension de tête d est grande (ex. d = 128), plus une rotation Hadamard réduit le pic maximal (facteur jusqu’à √128 ≈ 11,3×).",
    challenge: { question: "La rotation orthogonale doit-elle aussi être inversée sur la sortie PV ?", answer: "Non pour Q et K car `(QM)(KM)ᵀ = QKᵀ` annule M dès le score. Si l’on appliquait aussi une rotation sur V, il faudrait alors appliquer sa transposée après `PV`." },
    source: fa3(12, "§3.3 et tableau 3 p. 12"),
    code: python("Vérifier l’invariance de Q·K et la baisse d’amplitude par Hadamard", `q = [8.0, 0.0, 0.0, 0.0]
k = [1.0, 1.0, 1.0, 1.0]
H = [[0.5, 0.5, 0.5, 0.5], [0.5, -0.5, 0.5, -0.5], [0.5, 0.5, -0.5, -0.5], [0.5, -0.5, -0.5, 0.5]]
rot = lambda v: [sum(v[j] * H[j][i] for j in range(4)) for i in range(4)]
qr, kr = rot(q), rot(k)
print("dot avant:", sum(a*b for a,b in zip(q, k)), "max|q|:", max(abs(x) for x in q))
print("dot apres:", sum(a*b for a,b in zip(qr, kr)), "max|qr|:", max(abs(x) for x in qr))`, "dot avant: 8.0 max|q|: 8.0\ndot apres: 8.0 max|qr|: 4.0", "Le produit scalaire est rigoureusement conservé alors que la valeur maximale à quantifier en FP8 est divisée par 2."),
  },
  "article-flashattention-4": {
    title: "Comparer le bilan de cycles MMA vs EXP2 sur B200 et B300",
    simple: "À tuile identique, doubler la cadence matérielle de l’unité exponentielle fait basculer le goulot sur puce.",
    real: { title: "Tableau 1 (p. 6) et §2.2 de FlashAttention-4", detail: "Sur B200 (16 EXP2/clk), EXP2 égalise MMA à 2 048 cycles pour la tuile 256×128². Sur B300 (32 EXP2/clk), EXP2 tombe à 1 024 cycles.", source: fa4(6, "Tableau 1 p. 6 et §2.2") },
    setup: "Tuile avant `M = 256, N = 128, d = 128` (`32 768` exponentielles par tuile). MMA = 2 048 cycles, SMEM = 1 536 cycles.",
    states: [
      { label: "B200 (SM100 · 16 EXP2/clk)", visual: bars("Cycles par ressource · Tuile 256×128² sur B200", "cycles", 2200, ["MMA tcgen05", 2048, "accent"], ["SMEM", 1536, "green"], ["EXP2 matériel (16/clk)", 2048, "red"]), operation: "32 768 / 16 = 2 048 cycles : EXP2 atteint le même plafond que MMA. Sans émulation FMA partielle, toute latence softmax ralentit le noyau.", result: "Équilibre tendu : l’émulation polynomiale FMA soulage l’unité MUFU.EX2." },
      { label: "B300 (SM103 · 32 EXP2/clk)", visual: bars("Cycles par ressource · Tuile 256×128² sur B300", "cycles", 2200, ["MMA tcgen05", 2048, "accent"], ["SMEM", 1536, "green"], ["EXP2 matériel (32/clk)", 1024, "green"]), operation: "32 768 / 32 = 1 024 cycles : l’unité exponentielle termine deux fois plus vite que MMA et plus vite que SMEM.", result: "Le code amont FA4 (`FP8A-FA4-SM100`) désactive l’émulation FMA par défaut sur SM103, économisant registres et bande passante RF." },
    ],
    insight: "Un même noyau peut activer deux chemins algorithmiques différents entre SM100 (B200) et SM103 (B300) — c’est pourquoi les mesures de B200 ne remplacent pas celles de B300.",
    challenge: { question: "Quelle ressource devient la deuxième plus sollicitée après MMA sur B300 pour la tuile 256×128² ?", answer: "La mémoire partagée (1 536 cycles), devant l’unité exponentielle tombée à 1 024 cycles." },
    source: fa4(6, "Tableau 1 p. 6"),
    code: python("Calculer les cycles EXP2 pour B200 vs B300", `for m, n in [(128, 128), (256, 128)]:
    print(f"Tuile {m}x{n}: B200={m*n//16} cyc | B300={m*n//32} cyc")`, "Tuile 128x128: B200=1024 cyc | B300=512 cyc\nTuile 256x128: B200=2048 cyc | B300=1024 cyc", "Application directe de l’équation (3) p. 5 de FlashAttention-4."),
  },
  "article-deepseek-v2-mla": {
    title: "Vérifier l’équivalence algébrique de l’absorption MLA",
    simple: "Calculer `q · (W_UK · c)` en reconstruisant `k` ou calculer `(q · W_UK) · c` en absorbant `W_UK` donne exactement le même score d’attention.",
    real: { title: "Équations (9)–(11) de DeepSeek-V2 (p. 7)", detail: "En absorbant `W_UK` côté requête, le noyau de décodage n’a plus besoin de stocker ni relire les clés expansées pour chaque position passée.", source: mla(7, "§2.1.2 p. 7") },
    setup: "Une requête `q` de dimension 2 (`[1, 2]`), une matrice d’expansion `W_UK` (`2 × 2`), et deux latents passés `c₀ = [1, 0]` et `c₁ = [0, 3]`.",
    states: [
      { label: "Chemin matérialisé (Prefill)", visual: matrix("Reconstruire k_j = W_UK · c_j puis faire q · k_j", ["Position j=0", "Position j=1"], ["Latent c_j", "[1, 0]", "[0, 3]"], ["Clé reconstruite k_j", "[2, 1]", "[3, 6]"], ["Score q · k_j", cell("4", "accent"), cell("15", "accent")]), operation: "Pour `W_UK = [[2, 1], [1, 2]]`, on reconstruit `k₀ = [2, 1]` et `k₁ = [3, 6]`, puis `q·k₀ = 1×2 + 2×1 = 4` et `q·k₁ = 1×3 + 2×6 = 15`.", result: "Exige de stocker ou reconstruire `k_j` (utile en prefill sur de nombreux tokens Q)." },
      { label: "Chemin absorbé (Décodage)", visual: matrix("Absorber q’ = qᵀ · W_UK = [4, 5] puis faire q’ · c_j", ["Position j=0", "Position j=1"], ["Requête absorbée q’", "[4, 5]", "[4, 5]"], ["Latent lu en HBM c_j", "[1, 0]", "[0, 3]"], ["Score q’ · c_j", cell("4", "green"), cell("15", "green")]), operation: "On calcule une seule fois `q’ = [1×2+2×1, 1×1+2×2] = [4, 5]`, puis on lit directement les latents compacts `c_j`.", result: "Mêmes scores exacts (4 et 15) sans jamais matérialiser les clés ni les valeurs !" },
    ],
    insight: "L’associativité du produit matriciel est la raison mathématique pour laquelle MLA divise le cache KV de DeepSeek et Mistral Small 4 sans perte d’expressivité.",
    challenge: { question: "Pourquoi cette astuce d’associativité échoue-t-elle si une matrice de rotation RoPE dépendante de la position j se glisse entre `q` et `W_UK · c_j` ?", answer: "Parce que `R_j` dépend de chaque position passée j : `qᵀ · R_j · W_UK` changerait pour chaque j et ne pourrait plus être précalculé une seule fois dans `q’`." },
    source: mla(7, "§2.1.2–2.1.3 pp. 7–8"),
    code: python("Vérifier l’identité (q @ W_UK) @ c == q @ (W_UK @ c)", `q = [1, 2]
W = [[2, 1], [1, 2]]
latents = [[1, 0], [0, 3]]
mat_scores = [sum(q[i] * sum(W[i][r]*c[r] for r in range(2)) for i in range(2)) for c in latents]
q_abs = [sum(q[i] * W[i][r] for i in range(2)) for r in range(2)]
abs_scores = [sum(q_abs[r] * c[r] for r in range(2)) for c in latents]
print("matérialisé:", mat_scores, "absorbé:", abs_scores, "q’:", q_abs)`, "matérialisé: [4, 15] absorbé: [4, 15] q’: [4, 5]", "En décodage, `q’` est calculé une seule fois pour toute la longueur du contexte."),
  },
  "article-mamba-2-ssd": {
    title: "Vérifier la dualité SSD entre récurrence et matrice masquée",
    simple: "Un SSM à décroissance scalaire donne exactement la même sortie par récurrence pas à pas ou par multiplication matricielle triangulaire.",
    real: { title: "Figure 1 (p. 2) et §6 (p. 22) de Mamba-2", detail: "C’est cette identité qui permet de calculer le prefill par BMM sur Tensor Cores tout en servant le décodage avec un état O(1).", source: m2(2, "Figure 1 p. 2") },
    setup: "Entrée `x = [2, 1, 4]`, décroissance constante `a = 0,5`, coefficients `B = [1, 1, 1]` et `C = [1, 1, 1]` (état initial 0).",
    states: [
      { label: "Forme récurrente (Décodage)", visual: matrix("Récurrence h_t = 0,5·h_(t−1) + x_t", ["t = 0", "t = 1", "t = 2"], ["Entrée x_t", "2", "1", "4"], ["État h_t (= y_t)", cell("2,0", "accent"), cell("2,0", "accent"), cell("5,0", "green")]), operation: "h₀ = 2 ; h₁ = 0,5×2 + 1 = 2 ; h₂ = 0,5×2 + 4 = 5. Mémoire constante : un seul nombre h conservé.", result: "Sortie y = [2,0 ; 2,0 ; 5,0] en O(1) mémoire par pas." },
      { label: "Forme matricielle (Prefill SSD)", visual: matrix("Matrice masquée L_decay × x", ["j = 0", "j = 1", "j = 2", "y_t"], ["t = 0", "1", "0", "0", cell("2,0", "green")], ["t = 1", "0,5", "1", "0", cell("2,0", "green")], ["t = 2", "0,25", "0,5", "1", cell("5,0", "green")]), operation: "Ligne t = 2 : 0,25×2 + 0,5×1 + 1×4 = 0,5 + 0,5 + 4 = 5,0. Toute la séquence est calculée en parallèle par produit matriciel !", result: "Sortie rigoureusement identique `[2,0 ; 2,0 ; 5,0]`, exécutable sur Tensor Cores." },
    ],
    insight: "L’attention softmax ne possède pas cette forme récurrente exacte de taille fixe ; Mamba-2 l’obtient en remplaçant le softmax par un masque 1-semi-séparable.",
    challenge: { question: "Pour un bloc de 64 tokens, quelle est la taille de la matrice intra-bloc `L` calculée en prefill ?", answer: "64 × 64 — petite, dense, triangulaire inférieure et parfaitement adaptée aux tuiles Tensor Core / Matrix Core." },
    source: m2(22, "p. 22"),
    code: python("Vérifier l’égalité récurrence vs matrice 1-SS", `x, a = [2.0, 1.0, 4.0], 0.5
# Forme récurrente
h, y_rec = 0.0, []
for v in x:
    h = a * h + v
    y_rec.append(h)
# Forme matricielle
y_mat = [sum((a ** (t - j)) * x[j] for j in range(t + 1)) for t in range(len(x))]
print("recurrent:", y_rec, "matriciel:", y_mat)`, "recurrent: [2.0, 2.0, 5.0] matriciel: [2.0, 2.0, 5.0]", "Les deux calculs coïncident exactement ; le premier sert le décodage O(1) et le second accélère le prefill."),
  },
  "article-mooncake": {
    title: "Comparer transfert RDMA 800 Gbit/s vs réseau Ethernet 25 Gbit/s",
    simple: "La désagrégation P/D déplace des gigaoctets de cache KV avant le deuxième token : le réseau fixe directement le surcoût de latence.",
    real: { title: "Protocole Mooncake sur 8×A800 avec RDMA 800 Gbit/s (p. 15)", detail: "Mooncake repose sur des liens RDMA haut débit pour transférer le cache KV entre pools Prefill, DRAM distante et Decode.", source: mc(15, "§8.1 p. 15") },
    setup: "Prompt de 8 088 tokens (moyenne ArXiv, tableau 2 p. 15) générant 2,65 Go (2,47 Gio) de cache KV en GQA-8 FP16 (320 Kio/token). On compare un lien Ethernet 25 Gbit/s (~3 Go/s utiles) à un fabric RDMA 800 Gbit/s (~80 Go/s utiles).",
    states: [
      { label: "Ethernet 25 Gbit/s (goulot)", visual: bars("Durée de transfert de 2,65 Go de cache KV", "ms", 920, ["Ethernet 25G (~3 Go/s)", 883, "red"], ["RDMA 800G (~80 Go/s)", 33, "green"]), operation: "2,65 Go / 3 Go/s ≈ 883,4 ms — près d’une seconde ajoutée au TTFT / premier intervalle de décodage !", result: "Sur réseau lent, la désagrégation P/D peut dégrader le TTFT par rapport à un nœud colocalisé." },
      { label: "RDMA 800 Gbit/s + chevauchement", visual: bars("Transfert RDMA 800G + recouvrement couche par couche", "ms", 100, ["Transfert RDMA brut (80 Go/s)", 33.1, "amber"], ["Dernière couche exposée (1/80)", 0.41, "green"]), operation: "Sur RDMA 800G, les 2,65 Go passent en 33,1 ms ; en transférant chaque couche dès qu’elle est calculée, seule la dernière tranche (0,41 ms) reste exposée.", result: "La désagrégation isole totalement le TBT sans sacrifier le TTFT." },
    ],
    insight: "Sur OpenShift, déployer Mooncake ou `llm-d` NIXL sans SR-IOV/RDMA revient à tomber dans le premier scénario (Ethernet SDN lent).",
    challenge: { question: "De quel facteur le format MLA (3,56× plus petit que GQA-8) réduit-il aussi la durée de transfert RDMA ?", answer: "Exactement du même facteur 3,56× : moins d’octets KV par token signifie à la fois moins de HBM et un transfert P/D 3,56× plus rapide." },
    source: mc(15, "Tableau 2 et §8.1 p. 15"),
    code: python("Calculer le temps de transfert KV selon la bande passante réseau", `kv_gb = 8088 * 320 * 1024 / 1e9  # 320 KiB/tok -> 2.650 Go
for nom, gbs in [("SDN 25G (~3 Go/s)", 3.0), ("RDMA 400G (~45 Go/s)", 45.0), ("RDMA 800G (~80 Go/s)", 80.0)]:
    print(f"{nom:22s}: {kv_gb/gbs*1000:6.1f} ms")`, "SDN 25G (~3 Go/s)     :  883.4 ms\nRDMA 400G (~45 Go/s)  :   58.9 ms\nRDMA 800G (~80 Go/s)  :   33.1 ms", "Durées idéales sans contention ; la congestion sur un bloc chaud motive la réplication décrite à la figure 6 de Mooncake."),
  },
  "article-flashinfer": {
    title: "Équilibrer un lot de longueurs très inégales sur 4 SM",
    simple: "Affecter un SM par requête fait attendre tout le GPU derrière la séquence la plus longue. L’ordonnanceur `plan()` de FlashInfer découpe la séquence longue entre plusieurs SM.",
    real: { title: "Algorithme 1 et Figure 6 de FlashInfer (p. 7)", detail: "FlashInfer partage le travail KV en tranches égales sur CPU (`plan()`) afin que tous les SM terminent ensemble lors du rejeu CUDA Graph (`run()`).", source: fi(7, "Algorithme 1 et figure 6 p. 7") },
    setup: "Lot de 4 requêtes de longueurs KV `[12 000, 1 000, 1 000, 2 000]` (total 16 000 positions) sur 4 SM. Coût proportionnel aux positions lues par le SM le plus chargé.",
    states: [
      { label: "Naïf (1 SM / requête)", visual: bars("Positions KV lues par chaque SM (goulot = max)", "tokens", 12500, ["SM 0 (req 0)", 12000, "red"], ["SM 1 (req 1)", 1000, "muted"], ["SM 2 (req 2)", 1000, "muted"], ["SM 3 (req 3)", 2000, "muted"]), operation: "Les SM 1, 2 et 3 terminent en 1 000 à 2 000 positions, puis attendent SM 0 qui doit lire 12 000 positions seul.", result: "Durée proportionnelle à 12 000 (utilisation moyenne 33,3 %)." },
      { label: "FlashInfer plan() équilibré", visual: bars("Positions KV lues après découpage équilibré", "tokens", 12500, ["SM 0 (req 0 · 1/3)", 4000, "green"], ["SM 1 (req 0 · 2/3)", 4000, "green"], ["SM 2 (req 0 · 3/3)", 4000, "green"], ["SM 3 (req 1+2+3)", 4000, "green"]), operation: "`plan()` découpe la requête 0 en trois blocs de 4 000 et regroupe les requêtes 1, 2 et 3 (1 000 + 1 000 + 2 000 = 4 000) sur SM 3.", result: "Durée ramenée à 4 000 (+ fusion rapide des 3 partiels de req 0) — gain proche de 3× !" },
    ],
    insight: "Dans un service réel où prompts courts et longs cohabitent dans le même lot continu, l’équilibrage de charge entre SM compte autant que la vitesse d’un noyau isolé.",
    challenge: { question: "Pourquoi la fusion finale des 3 morceaux de la requête 0 ne coûte-t-elle presque rien ?", answer: "Parce qu’elle combine seulement 3 vecteurs de sortie `O_s` et 3 scalaires `LSE_s` par tête (quelques kilo-octets), contre 12 000 vecteurs K et V lus en étape 1." },
    source: fi(7, "Algorithme 1 et figure 6 p. 7"),
    code: python("Comparer le retardataire naïf vs plan équilibré sur 4 SM", `longueurs = [12000, 1000, 1000, 2000]
naif_max = max(longueurs)
equilibre = sum(longueurs) / 4
print(f"Max naif={naif_max} | Cible equilibree={equilibre:.0f} | Gain ideal={naif_max/equilibre:.2f}x")`, "Max naif=12000 | Cible equilibree=4000 | Gain ideal=3.00x", "Plus la distribution des longueurs est asymétrique (Skewed dans la figure 8 de FlashInfer), plus l’équilibrage gagne."),
  },
  "article-nsa": {
    title: "Comparer le nombre de transactions HBM : tokens épars vs blocs contigus de 64",
    simple: "Lire 1 024 tokens isolés force 1 024 lectures éparses ; lire 16 blocs contigus de 64 tokens regroupe exactement le même budget en 16 rafales coalescées.",
    real: { title: "Alignement matériel du noyau Triton NSA (Fig. 3 p. 9 et Tab. 4 p. 14)", detail: "NSA impose des blocs de 64 tokens partagés par groupe GQA pour saturer la bande passante HBM et les tuiles Tensor Core.", source: nsa(9, "Figure 3 p. 9") },
    setup: "Un groupe GQA de 8 têtes Q sélectionne un budget de 1 024 tokens KV en FP8 (d = 128, 256 o/token pour K+V). On compare une sélection indépendante par tête Q (tokens isolés) au schéma NSA (16 blocs contigus de 64 tokens partagés par les 8 têtes Q).",
    states: [
      { label: "Sélection indépendante par tête", visual: bars("Lectures HBM par groupe de 8 têtes Q (1 024 tok/tête)", "Kio", 2200, ["8 ensembles distincts lus (8 × 256 Kio)", 2048, "red"], ["Nombre de sauts aléatoires", 1024, "amber"]), operation: "Si chacune des 8 têtes Q sélectionne ses propres 1 024 tokens, la HBM doit transférer jusqu’à 8 × 256 = 2 048 Kio par accès épars non coalescés.", result: "8× plus de trafic mémoire et perte de la réutilisation GQA en SRAM." },
      { label: "NSA : 16 blocs × 64 partagés GQA", visual: bars("Lectures HBM avec sélection partagée par groupe GQA", "Kio", 2200, ["1 ensemble de 16 blocs contigus (256 Kio)", 256, "green"], ["Sauts de blocs (16 rafales coalescées)", 16, "green"]), operation: "Les 8 têtes Q sont chargées ensemble en SRAM et lisent les mêmes 16 blocs contigus de 64 tokens (256 Kio lus une seule fois).", result: "Trafic HBM divisé par 8 face à la sélection par tête, et accès 100 % coalescés par rafales de 16 Kio !" },
    ],
    insight: "En attention éparse sur GPU, la structure des accès (blocs contigus + partage par groupe GQA) compte autant que le pourcentage de tokens ignorés.",
    challenge: { question: "Que se passe-t-il si la taille de bloc sélectionnée l’ est trop petite (ex. 4 tokens) ou trop grande (ex. 512 tokens) ?", answer: "Trop petite (4), elle dégrade la coalescence et l’efficacité des tuiles MMA ; trop grande (512), elle force à lire des centaines de tokens peu pertinents autour d’un détail important." },
    source: nsa(9, "Figure 3 p. 9"),
    code: python("Calculer le volume lu et le gain NSA selon T", `for T in (8192, 16384, 32768, 65536):
    nsa_toks = T // 16 + 16 * 64 + 512
    print(f"T={T:5d} -> NSA={nsa_toks:4d} tok ({T/nsa_toks:4.1f}x)")`, "T= 8192 -> NSA=2048 tok ( 4.0x)\nT=16384 -> NSA=2560 tok ( 6.4x)\nT=32768 -> NSA=3584 tok ( 9.1x)\nT=65536 -> NSA=5632 tok (11.6x)", "Vérification exacte des quatre colonnes du tableau 4 (p. 14) de Native Sparse Attention."),
  },
  "article-vattention": {
    title: "Estimer la mémoire gaspillée sur 64 requêtes actives (2 Mio vs 64 Kio)",
    simple: "En moyenne, chaque requête active gaspille une demi-page dans son dernier bloc physique. Multiplier cette demi-page par 64 requêtes et 64 tenseurs (K et V sur 32 couches) révèle l’enjeu de la taille de page.",
    real: { title: "Compromis de granularité CUDA VMM (vAttention, Tableau 8 p. 13)", detail: "Les pages standard de 2 Mio simplifient CUDA VMM mais immobilisent en moyenne 1 Mio par tenseur K/V et par requête. Les pages de 64 Kio divisent ce gaspillage par 32.", source: va(13, "Tableau 8 p. 13") },
    setup: "Lot de 64 requêtes actives sur Llama-3-8B (32 couches × 2 tenseurs K/V = 64 tenseurs virtuels par requête, TP1). En moyenne, chaque séquence laisse une demi-page libre dans sa dernière page allouée.",
    states: [
      { label: "Pages standard 2 Mio", visual: bars("Fragmentation interne moyenne sur 64 requêtes (32 couches K+V)", "Gio", 4.5, ["HBM gaspillée (2 Mio / page)", 4.0, "red"], ["HBM gaspillée (64 Kio / page)", 0.125, "green"]), operation: "64 requêtes × 64 tenseurs × (2 Mio / 2) = 4 096 Mio = 4,00 Gio bloqués uniquement par le dernier bloc incomplet !", result: "4,00 Gio perdus sur 64 requêtes (et 16 Gio sur 256 requêtes)." },
      { label: "Pages fines 64 Kio", visual: matrix("Comparaison directe sur 64 requêtes Llama-3-8B TP1", ["Page 2 Mio", "Page 64 Kio"], ["Tokens / bloc (Tab. 8)", "1 024", cell("32", "green")], ["Gaspi moyen / requête (64 tenseurs)", "64 Mio", cell("2 Mio", "green")], ["Gaspi total (64 requêtes)", cell("4,00 Gio", "red"), cell("0,125 Gio (32× moins)", "green")]), operation: "64 requêtes × 64 tenseurs × (64 Kio / 2) = 128 Mio = 0,125 Gio.", result: "La fragmentation interne redevient négligeable tout en gardant des tenseurs virtuellement contigus." },
    ],
    insight: "Comprendre ce facteur 32 explique pourquoi vAttention n’a pas pu se contenter de l’API CUDA VMM 2 Mio telle quelle et a dû concevoir le support de pages fines de 64–256 Kio.",
    challenge: { question: "Pour un prefill unique de 192k tokens (1 seule requête active), la page de 2 Mio pose-t-elle un gros problème de fragmentation ?", answer: "Non : sur 192 000 tokens, perdre en moyenne 512 tokens (une demi-page de 1 024 tokens) représente moins de 0,3 % — c’est sur les grands lots de requêtes courtes que la page de 2 Mio coûte cher." },
    source: va(13, "Tableau 8 p. 13"),
    code: python("Calculer le gaspillage moyen selon la taille de page", `reqs, couches = 64, 32
tenseurs = 2 * couches  # K et V
for nom, page_kio in [("2 Mio (CUDA VMM std)", 2048), ("256 Kio", 256), ("64 Kio", 64)]:
    gaspi_gib = reqs * tenseurs * (page_kio / 2) / (1024**2)
    print(f"{nom:21s}: {gaspi_gib:5.3f} Gio")`, "2 Mio (CUDA VMM std) : 4.000 Gio\n256 Kio              : 0.500 Gio\n64 Kio               : 0.125 Gio", "Estimation moyenne (demi-page par tenseur K/V et par séquence) expliquant la motivation des pages fines de vAttention."),
  },
}

export const guides: Record<string, VisualGuide> = {
  "article-flashattention-3": {
    title: "Suivre TMA, WGMMA et Softmax dans FlashAttention-3",
    source: fa3(6, "Figure 2 p. 6 et tableau 2 p. 11"),
    steps: [
      { label: "Recouvrir en ping-pong", visual: lanes("Deux consommateurs alternent sur les Tensor Cores", ["WG 1", cell("WGMMA QKᵀ/PV", "green"), "Softmax", cell("WGMMA QKᵀ/PV", "green")], ["WG 2", "Softmax", cell("WGMMA QKᵀ/PV", "green"), "Softmax"]), explanation: "Les Tensor Cores restent alimentés pendant que l’autre groupe exécute le softmax." },
      { label: "Rotation Hadamard FP8", visual: bars("RMSE FP8 (×10⁻³ · Tableau 3, p. 12)", "×10⁻³", 26, ["Baseline FP8", 24.0, "red"], ["FA3 FP8 incohérent", 9.1, "green"]), explanation: "Réduire l’amplitude des valeurs aberrantes avant FP8 divise l’erreur par 2,6×." },
    ],
  },
  "article-flashattention-4": {
    title: "Passer de B200 (SM100) à B300 (SM103) dans FlashAttention-4",
    source: fa4(6, "Tableau 1 p. 6 et tableau 4 p. 14"),
    steps: [
      { label: "Comparer les plafonds", visual: matrix("Tuile 256×128² · cycles par SM", ["B200 (SM100)", "B300 (SM103)"], ["MMA tcgen05", "2 048", "2 048"], ["EXP2 matériel", cell("2 048 (goulot)", "red"), cell("1 024 (2× plus rapide)", "green")]), explanation: "Le doublement matériel de EXP2 sur B300 lève le besoin d’émulation FMA." },
      { label: "Accélérer la compilation", visual: bars("Compilation d’un noyau (secondes · Tab. 4)", "s", 60, ["FA3 C++ (avant)", 55, "amber"], ["FA4 CuTe-DSL (avant)", 2.5, "green"]), explanation: "CuTe-DSL compile 22× plus vite en passe avant et 32× en passe arrière." },
    ],
  },
  "article-deepseek-v2-mla": {
    title: "De 32 768 à 576 éléments KV par couche avec MLA",
    source: mla(9, "Tableau 1 p. 9"),
    steps: [
      { label: "Comprimer K et V", visual: lanes("Projection bas-rang + RoPE découplé", ["h_t", "W^DKV → c_t^KV (512)", "+ k_t^R RoPE (64)", cell("Cache = 576 élém.", "green")]), explanation: "Le cache ne stocke plus que le latent partagé et la petite composante rotative." },
      { label: "Comparer les schémas", visual: bars("Éléments KV / couche / token (d_h = 128, n_h = 128)", "éléments", 4096, ["GQA-8", 2048, "amber"], ["MLA (512+64)", 576, "green"], ["MQA-1", 256, "accent"]), explanation: "MLA est 3,56× plus compact que GQA-8 tout en préservant la richesse de 128 têtes." },
    ],
  },
  "article-mamba-2-ssd": {
    title: "Pourquoi Mamba-2 utilise les Tensor Cores en prefill",
    source: m2(22, "p. 22 et tableau 3 p. 31"),
    steps: [
      { label: "Quatre BMM + 1 mini-scan", visual: lanes("Séquence T découpée en T/Q blocs (3 étapes BMM)", ["Intra-bloc (BMM)", "États locaux (BMM)", "Scan court T/Q", cell("Hors-diag (BMM)", "green")]), explanation: "Le coût O(TN²) par tête repose sur quatre multiplications matricielles par lots optimales pour le GPU." },
      { label: "Associer à l’attention", visual: bars("Perplexité Pile (2,7B · plus bas = meilleur)", "ppl", 6.3, ["Transformer++", 6.13, "amber"], ["Mamba-2 pur", 6.09, "accent"], ["Mamba-2 + 6 Attn", 5.95, "green"]), explanation: "Quelques couches d’attention complètent efficacement l’état récurrent (Tableau 3, p. 31)." },
    ],
  },
  "article-mooncake": {
    title: "Suivre un bloc KV dans la grappe Mooncake",
    source: mc(8, "Figure 1 p. 2, §3.2 p. 5 et tableau 1 p. 8"),
    steps: [
      { label: "Consulter le pool global", visual: lanes("Chemin KVCache-centrique", ["Requête", "Conductor (Alg. 1)", cell("Hit DRAM/SSD ?", "accent"), "Prefill du suffixe seul"]), explanation: "Un bloc déjà calculé sur un autre nœud est rapatrié par RDMA au lieu d’être recalculé." },
      { label: "Transférer vers Decode", visual: lanes("Messenger / Transfer Engine RDMA", ["Pool Prefill", cell("RDMA 800 Gbit/s → DRAM CPU", "green"), "Pool Decode", "TBT isolé"]), explanation: "La séparation P/D protège les délais inter-tokens contre les rafales de longs prompts." },
    ],
  },
  "article-flashinfer": {
    title: "Exécuter un lot variable dans un graphe CUDA avec FlashInfer",
    source: fi(8, "Algorithme 1 p. 7 et figure 7 p. 8"),
    steps: [
      { label: "Séparer plan() et run()", visual: lanes("Boucle de génération (Listing 1, p. 8)", ["CPU : plan(seqlens)", "Écrit tampon fixe", cell("GPU : g.replay() → run()", "green")]), explanation: "Les longueurs changent à chaque token sans jamais invalider le graphe CUDA." },
      { label: "Mesurer le gain ITL", visual: bars("ITL médian Llama 3.1 70B ShareGPT (4×H100 · Fig. 7)", "ms", 55, ["SGLang Triton", 48.3, "amber"], ["SGLang FlashInfer 0.2", 24.0, "green"]), explanation: "La latence inter-tokens est divisée par deux sur cette charge de référence." },
    ],
  },
  "article-nsa": {
    title: "De 65 536 à 5 632 tokens lus grâce aux trois branches NSA",
    source: nsa(14, "Figure 2 p. 3 et tableau 4 p. 14"),
    steps: [
      { label: "Combiner 3 branches", visual: lanes("64k contexte (65 536 tokens)", ["Comprimé (T/16)", "4 096 tok"], ["Top-16 blocs × 64", cell("1 024 tok coalescés", "green")], ["Fenêtre locale", "512 tok"]), explanation: "Trois échelles complémentaires remplacent le parcours exhaustif des 65 536 positions." },
      { label: "Réduire 11,6× en décodage", visual: bars("Tokens équivalents lus à 64k (Tableau 4, p. 14)", "tokens", 66000, ["Attention dense", 65536, "red"], ["NSA (11,6× moins)", 5632, "green"]), explanation: "Le gain théorique en bande passante passe de 4,0× à 8k jusqu’à 11,6× à 64k." },
    ],
  },
  "article-vattention": {
    title: "Supprimer l’indirection logicielle grâce à CUDA VMM",
    source: va(6, "§5.2 p. 6 et tableau 8 p. 13"),
    steps: [
      { label: "Adresses virtuelles contiguës", visual: lanes("Vue noyau vs HBM physique", ["Noyau FA2 / FI", cell("Tenseur contigu [0..T]", "green")], ["MMU GPU (cuMemMap)", "Trames HBM non contiguës"]), explanation: "La MMU du GPU traduit les pages à la volée, permettant d’exécuter des noyaux denses non modifiés." },
      { label: "Réduire la taille de page", visual: bars("Tokens par bloc physique · Llama-3-8B TP1 (Tab. 8)", "tokens", 1100, ["Page CUDA 2 Mio", 1024, "amber"], ["Page fine 256 Kio", 128, "accent"], ["Page fine 64 Kio", 32, "green"]), explanation: "Des pages physiques de 64 Kio évitent la fragmentation interne des pages standard de 2 Mio." },
    ],
  },
}
