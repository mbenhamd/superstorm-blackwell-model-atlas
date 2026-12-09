import type { CaseStudy, Cell, Tone, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"
import type { Citation, Lesson, Purpose } from "../types"

const qlora: Citation = { id: "ACA-LORA-QLORA", page: 1, at: "Dettmers et al. (2023), § 1–3, NF4 (blocksize 64), Double Quantization (FP8, blocksize 256), Paged Optimizers et équation (5)." }
const rslora: Citation = { id: "ACA-LORA-RSLORA", page: 4, at: "Kalajdzievski (2023), § 3, théorème 3.2 (γ_r = α/√r) et figures 2–3 (r = 4 à 2 048)." }
const dora: Citation = { id: "ACA-LORA-DORA", page: 4, at: "Liu et al. (2024), § 4, équation (5) W′ = m (W₀ + BA)/‖W₀ + BA‖_c et norme détachée en rétropropagation." }
const loraplus: Citation = { id: "ACA-LORA-PLUS", page: 2, at: "Hayou et al. (2024), figure 1 et § 3, taux d’apprentissage asymétriques η_B = λ η_A (λ ≫ 1)." }
const punica: Citation = { id: "ACA-LORA-PUNICA", page: 4, at: "Chen et al. (2023), figures 2–4, noyaux SGMV-shrink (x A_i) et SGMV-expand (v B_i) pour lots multi-adaptateurs." }
const slora: Citation = { id: "ACA-LORA-SLORA", page: 4, at: "Sheng et al. (2023/2024), figures 1–3, Unified Paging (pool unifié cache KV + adaptateurs, rang R = R pages)." }
const vllmLora: Citation = { id: "ACA-LORA-VLLM-DOCS", at: "Documentation vLLM · LoRA Adapters (--enable-lora, --max-loras, --max-lora-rank, --lora-modules)." }
const sglangLora: Citation = { id: "ACA-LORA-SGLANG-DOCS", at: "Documentation SGLang · LoRA Serving (S-LoRA/Punica, --enable-lora, --lora-paths, --max-loras-per-batch, --lora-backend triton|csgmv)." }

const hi = (text: string, tone: Tone = "accent"): Cell => ({ text, tone })
function matrix(title: string, columns: string[], rows: [string, ...Cell[]][]): Visual {
  return { kind: "matrix", title, columns, rows: rows.map(([label, ...cells]) => ({ label, cells })) }
}
function bars(title: string, unit: string, max: number, rows: [string, number, Tone?][]): Visual {
  return { kind: "bars", title, unit, max, bars: rows.map(([label, value, tone]) => ({ label, value, tone })) }
}
function graph(title: string, columns: string[][], edges: [string, string, string?][]): Visual {
  const nodes = columns.flatMap((col, column) => col.map((label, row) => ({ id: label, label, column, row })))
  return { kind: "graph", title, nodes, edges: edges.map(([from, to, label]) => ({ from, to, label })) }
}

export const loraLabSection = {
  lesson: "lora",
  section: "laboratoire-lora",
  title: "Laboratoire interactif LoRA",
  description: "Régler le rang r, basculer entre α/r et rsLoRA α/√r, inspecter la mémoire VRAM (Full FT, LoRA, QLoRA) et comparer fusion statique vs lot SGMV.",
}

export const lessons: Lesson[] = [
  {
    id: "qlora-variantes",
    chapter: "apprentissage",
    title: "QLoRA, rsLoRA, DoRA et LoRA+",
    question: "Comment dépasser les limites mémoire et d’optimisation du LoRA d’origine ?",
    definition: "Quatre extensions corrigent des goulets distincts de LoRA. QLoRA stocke W₀ en 4 bits (NormalFloat NF4) avec double quantification des échelles et déquantifie à la volée en BF16 pour entraîner des adaptateurs BF16. rsLoRA remplace α/r par α/√r pour empêcher l’effondrement des gradients aux grands rangs. DoRA sépare norme de colonne m et direction (W₀ + BA)/‖W₀ + BA‖_c. LoRA+ attribue un pas d’apprentissage plus grand à B qu’à A (η_B = λ η_A).",
    steps: [
      { label: "QLoRA (mémoire W₀)", detail: "Stocker W₀ en NF4 (blocs de 64) et quantifier ses constantes FP32 en FP8 (blocs de 256) économise environ 0,37 bit/paramètre (~3 Go sur 65B). Des optimiseurs paginés transfèrent les pics en RAM hôte via mémoire unifiée NVIDIA.", lesson: "int4" },
      { label: "rsLoRA (grands rangs)", detail: "Diviser par r fait tendre la norme des gradients vers zéro quand r augmente ; diviser par √r la stabilise en Θ(1) et permet d’exploiter r = 64 ou 256." },
      { label: "DoRA et LoRA+ (dynamique)", detail: "DoRA ajoute un vecteur de magnitude m (~0,01 % de paramètres) en détachant la norme ‖V + ΔV‖_c en rétropropagation ; LoRA+ fixe η_B = λ η_A (λ ≫ 1) pour accélérer l’apprentissage de caractéristiques à grande largeur." },
    ],
    example: "Selon Dettmers et al. (2023), QLoRA ramène l’empreinte d’ajustement d’un modèle 65B de plus de 780 Go (16 bits complet) à moins de 48 Go, au prix d’une déquantification NF4 → BF16 à chaque passe. Avec α = 16 au rang r = 64, α/r vaut 0,25 tandis que rsLoRA α/√r vaut 2,0.",
    caveat: "En QLoRA, fusionner un adaptateur BF16 dans W₀ exige de déquantifier W₀ en BF16 puis, si l’on veut servir en 4 bits ou FP8, de re-quantifier W₀ + ΔW avec une nouvelle erreur d’arrondi. Les gains rapportés par chaque papier dépendent du modèle, du jeu de données et du réglage d’hyperparamètres.",
    sources: [qlora, rslora, dora, loraplus],
    aliases: ["QLoRA", "NF4", "rsLoRA", "DoRA", "LoRA+", "double quantification"],
    related: ["lora", "multi-lora-service", "int4", "adamw"],
  },
  {
    id: "multi-lora-service",
    chapter: "apprentissage",
    title: "Service multi-LoRA (Punica, S-LoRA, vLLM, SGLang)",
    question: "Comment servir plusieurs adaptateurs LoRA dans un même lot GPU sans dupliquer le modèle de base ?",
    definition: "Fusionner (α/r)BA dans W₀ supprime tout surcoût à l’inférence mais spécialise la matrice à un seul adaptateur. Pour servir plusieurs adaptateurs en parallèle dans un même lot, Punica et S-LoRA séparent le calcul : une GEMM dense partagée calcule XW₀ pour tout le lot, puis des noyaux groupés (SGMV-shrink puis SGMV-expand) appliquent les facteurs Aᵢ et Bᵢ propres à chaque requête depuis un pool GPU paginé.",
    steps: [
      { label: "GEMM partagée sur W₀", detail: "Toutes les requêtes du lot, quels que soient leurs adaptateurs (ou sans adaptateur), traversent ensemble une unique copie résidente de W₀ en HBM.", lesson: "gemm" },
      { label: "Noyaux SGMV (Punica)", detail: "SGMV-shrink projette chaque segment de requêtes sur son facteur Aᵢ (xᵢAᵢ), puis SGMV-expand remonte le vecteur intermédiaire vers la dimension de sortie via Bᵢ avant addition à XW₀." },
      { label: "Pagination unifiée (S-LoRA)", detail: "Les blocs de cache KV et les tenseurs LoRA de rangs variables partagent un même pool paginé (un tenseur de rang R occupe R pages), évitant la fragmentation mémoire.", lesson: "cache-pagine" },
    ],
    example: "Si trois requêtes d’un même lot demandent respectivement l’adaptateur SQL (r = 8), l’adaptateur Code (r = 16) et le modèle de base (r = 0), un seul backbone W₀ suffit en HBM : vLLM (--enable-lora, --max-loras, --max-lora-rank) et SGLang (--enable-lora, --lora-backend triton|csgmv) appliquent la branche LoRA sélectivement derrière KServe.",
    caveat: "Les moteurs exposent un plafond d’adaptateurs actifs par lot et de rang maximal ; les adaptateurs absents de HBM sont chargés depuis la RAM hôte ou le stockage. Dans le cluster cible, KServe est la couche de déploiement obligatoire, mais sa version exacte, son routage multi-adaptateur et les options du moteur installé doivent être vérifiés sur le cluster réel.",
    sources: [punica, slora, vllmLora, sglangLora],
    aliases: ["Punica", "SGMV", "S-LoRA", "Unified Paging", "multi-LoRA", "csgmv"],
    related: ["lora", "qlora-variantes", "cache-pagine", "vllm", "sglang", "kserve"],
  },
]

export const purposes: Record<string, Purpose> = {
  "qlora-variantes": {
    why: "Le LoRA d’origine laisse la matrice gelée W₀ en 16 bits et divise sa correction par r : à grand modèle la base sature encore la HBM, et à grand rang l’échelle α/r écrase les gradients. QLoRA, rsLoRA, DoRA et LoRA+ lèvent chacun l’un de ces verrous.",
    use: "Choisir QLoRA quand W₀ ne tient pas en BF16 sur le GPU d’entraînement, rsLoRA dès que l’on teste des rangs élevés (r ≥ 32), et vérifier le surcoût de déquantification ou de re-quantification avant tout déploiement.",
    source: "ACA-LORA-QLORA",
  },
  "multi-lora-service": {
    why: "Dupliquer un modèle complet fusionné par client ou par tâche multiplie l’empreinte HBM et fragmente les lots. Les architectures multi-LoRA mutualisent W₀ dans un seul moteur vLLM ou SGLang déployé sous KServe.",
    use: "Arbitrer entre fusion statique (un adaptateur dominant, latence minimale, aucune option LoRA dynamique) et exécution SGMV multi-adaptateurs (plusieurs spécialisations concurrentes dans un même lot avec un budget mémoire borné par --max-loras et --max-lora-rank).",
    source: "ACA-LORA-PUNICA",
  },
}

export const cases: Record<string, CaseStudy> = {
  "qlora-variantes": {
    simple: "Deux freins distincts limitent LoRA : la taille de la base gelée W₀ en mémoire GPU, et l’échelle α/r qui rétrécit trop vite quand le rang r grandit.",
    real: {
      title: "65B sur un GPU 48 Go (QLoRA) et stabilité jusqu’au rang 2 048 (rsLoRA)",
      detail: "Dettmers et al. combinent NF4 (blocs de 64), double quantification FP8 (blocs de 256) et optimiseurs paginés pour ajuster un 65B sous 48 Go. Kalajdzievski démontre au théorème 3.2 que γ_r = α/√r évite l’effondrement de norme des gradients observé avec α/r entre r = 4 et r = 2 048.",
      source: qlora,
    },
    title: "Échelle α/r vs rsLoRA et empreinte VRAM sur 65B",
    setup: "On compare d’abord le facteur d’échelle avec α = 16 pour r ∈ {4, 16, 64, 256}, puis la mémoire des poids et états d’optimiseur sur un modèle 65B entre ajustement complet, LoRA BF16 et QLoRA NF4 + double quantification.",
    states: [
      {
        label: "Échelle α/r vs α/√r",
        visual: {
          kind: "image",
          title: "À α = 16 fixé, α/r chute 8× plus vite que α/√r entre r = 4 et r = 256 (rapport 64× vs 8×)",
          alt: "Histogramme comparant α/r (4, 1, 0.25, 0.0625) et rsLoRA α/√r (8, 4, 2, 1) pour r = 4, 16, 64 et 256.",
          file: "figures/ateliers/lora-vram-0.svg",
        },
        operation: "Passer de r = 4 à r = 256 multiplie le rang par 64 : α/r est divisé par 64 (de 4 à 0,0625) alors que α/√r n’est divisé que par 8 (de 8 à 1).",
        result: "Avec rsLoRA, augmenter le rang reste exploitable pour gagner en capacité au lieu d’écraser les gradients.",
      },
      {
        label: "VRAM 65B (QLoRA)",
        visual: {
          kind: "image",
          title: "QLoRA ramène les poids gelés 65B d’environ 130 Go (BF16) à ~35 Go (NF4 + DQ)",
          alt: "Barres empilées comparant l’empreinte poids et optimiseur sur 65B : plus de 780 Go en ajustement complet, ~130 Go en LoRA BF16 et ~35 Go en QLoRA NF4 sous la barre des 48 Go.",
          file: "figures/ateliers/lora-vram-1.svg",
        },
        operation: "LoRA élimine déjà les états AdamW FP32 sur les 65 milliards de poids gelés, mais W₀ en BF16 occupe encore ~130 Go. QLoRA compresse W₀ en NF4 avec constantes FP8 (~4,13 bits effectifs — 4,127 bits/paramètre — au lieu de 16).",
        result: "Le stockage de base tombe sous 40 Go et tient dans un GPU 48 Go avec paging des pics d’optimiseur.",
      },
    ],
    insight: "QLoRA réduit la mémoire au prix d’une déquantification NF4 → BF16 pendant le calcul. rsLoRA, DoRA et LoRA+ agissent sur la dynamique d’apprentissage sans réduire la taille de W₀.",
    challenge: {
      question: "Pourquoi QLoRA ne peut-il pas fusionner gratuitement son adaptateur BF16 dans W₀_NF4 pour l’inférence 4 bits ?",
      answer: "W₀ est stockée sur 16 niveaux NF4 par bloc de 64. Additionner un produit BF16 continu BA exige de déquantifier W₀ en BF16, d’additionner, puis soit de servir en BF16 (4× plus lourd), soit de re-quantifier la somme avec une nouvelle erreur de quantification.",
    },
    source: rslora,
    code: {
      title: "Comparer l’échelle LoRA vs rsLoRA et l’économie de double quantification",
      language: "Python 3",
      snippet: `from math import sqrt

alpha = 16
for r in (4, 16, 64, 256):
    print(f"r={r:>3d}  alpha/r={alpha/r:.4f}  alpha/sqrt(r)={alpha/sqrt(r):.4f}")

# Double quantification (QLoRA § 2) : constantes FP32 par bloc de 64 -> FP8 par bloc de 256
bits_simple = 32 / 64
bits_double = 8 / 64 + 32 / (64 * 256)
print(f"surcout_constantes: simple={bits_simple:.4f} b/p  double={bits_double:.4f} b/p  gain={bits_simple - bits_double:.4f} b/p")`,
      expected: `r=  4  alpha/r=4.0000  alpha/sqrt(r)=8.0000
r= 16  alpha/r=1.0000  alpha/sqrt(r)=4.0000
r= 64  alpha/r=0.2500  alpha/sqrt(r)=2.0000
r=256  alpha/r=0.0625  alpha/sqrt(r)=1.0000
surcout_constantes: simple=0.5000 b/p  double=0.1270 b/p  gain=0.3730 b/p`,
      why: "On retrouve l’économie d’environ 0,37 bit/paramètre publiée par Dettmers et al. (soit ~3 Go sur 65 milliards de paramètres) ainsi que le ratio √r entre rsLoRA et LoRA.",
    },
  },
  "multi-lora-service": {
    simple: "Un poids fusionné ne peut représenter qu’un seul adaptateur à la fois. Garder W₀ partagé et appliquer Aᵢ, Bᵢ par segments permet de mélanger plusieurs clients dans un seul lot GPU.",
    real: {
      title: "Batching multi-adaptateurs dans Punica, S-LoRA, vLLM et SGLang",
      detail: "Punica introduit SGMV-shrink et SGMV-expand pour exécuter plusieurs adaptateurs sur un même backbone. S-LoRA ajoute Unified Paging entre cache KV et poids LoRA de rangs variables. SGLang documente explicitement des backends Triton et Chunked SGMV (csgmv) fondés sur Punica et S-LoRA.",
      source: punica,
    },
    title: "Une GEMM fusionnée contre un lot hétérogène SGMV",
    setup: "Trois requêtes arrivent dans le même pas de décodage : deux ciblent l’adaptateur SQL (r = 8) ou un seul adaptateur, puis l’une demande l’adaptateur Code (r = 16) et une autre le modèle de base (r = 0).",
    states: [
      {
        label: "Adaptateur unique fusionné",
        visual: {
          kind: "image",
          title: "Fusion statique : zéro noyau LoRA, mais une seule spécialisation par copie de W′",
          alt: "Trois requêtes SQL traversant une unique GEMM dense W′_SQL fusionnée.",
          file: "figures/ateliers/lora-sgmv-0.svg",
        },
        operation: "Toutes les requêtes utilisent le même W′_SQL déjà calculé. Le GPU lance une seule multiplication dense sans branche auxiliaire.",
        result: "Aucun surcoût de latence LoRA, mais servir un deuxième adaptateur imposerait une seconde copie complète de W′ ou un découpage des lots.",
      },
      {
        label: "Lot hétérogène SGMV",
        visual: {
          kind: "image",
          title: "Backbone W₀ partagé + SGMV-shrink / SGMV-expand + pool paginé unifié",
          alt: "Trois requêtes SQL, Code et Base partagent une GEMM sur W₀ tandis que SGMV-shrink et SGMV-expand calculent les corrections LoRA par segment depuis un pool paginé unifié.",
          file: "figures/ateliers/lora-sgmv-1.svg",
        },
        operation: "Les trois requêtes partagent la grande GEMM XW₀. En parallèle, SGMV-shrink puis SGMV-expand traitent le segment SQL (r = 8) et le segment Code (r = 16) sans toucher à la requête Base.",
        result: "Un seul modèle de base réside en HBM pour les trois requêtes, avec un léger surcoût de calcul pour les noyaux SGMV.",
      },
    ],
    insight: "Le choix dépend du trafic : un adaptateur unique à fort volume gagne à être fusionné ; un parc multi-clients ou multi-tâches exige un service SGMV/Unified Paging configuré dans vLLM ou SGLang derrière KServe.",
    challenge: {
      question: "Dans S-LoRA, pourquoi un adaptateur de rang 16 occupe-t-il deux fois plus de pages qu’un adaptateur de rang 8 dans le pool unifié ?",
      answer: "Unified Paging découpe les tenseurs d’adaptateurs le long de la dimension de rang avec une largeur de page alignée sur la dimension cachée H : un tenseur de rang R consomme exactement R pages, ce qui évite la fragmentation interne quand plusieurs rangs cohabitent.",
    },
    source: slora,
    code: {
      title: "Estimer la HBM économisée par mutualisation multi-LoRA",
      language: "Python 3",
      snippet: `base_gb = 60.0       # ex. modèle ~30B en BF16
adapter_gb = 0.25    # ~125M params LoRA en BF16
for n_adapters in (1, 10, 50):
    merged = n_adapters * base_gb
    shared = base_gb + n_adapters * adapter_gb
    print(f"{n_adapters:>2d} adaptateurs -> fusionnés: {merged:6.1f} Go | partagé W0+LoRA: {shared:5.2f} Go")`,
      expected: ` 1 adaptateurs -> fusionnés:   60.0 Go | partagé W0+LoRA: 60.25 Go
10 adaptateurs -> fusionnés:  600.0 Go | partagé W0+LoRA: 62.50 Go
50 adaptateurs -> fusionnés: 3000.0 Go | partagé W0+LoRA: 72.50 Go`,
      why: "Au-delà d’un adaptateur, le partage de W₀ évite de multiplier l’empreinte du backbone ; les adaptateurs additionnels ne consomment que leurs petits facteurs A et B (et le pool de pages associé).",
    },
  },
}

export const guides: Record<string, VisualGuide> = {
  "qlora-variantes": {
    title: "Suivre la passe QLoRA et la décomposition DoRA étape par étape",
    source: qlora,
    steps: [
      {
        label: "Quantifier W₀ en NF4",
        visual: graph(
          "Stockage 4 bits + double quantification des échelles",
          [["Poids W₀ (BF16)"], ["NF4 · blocs 64", "Échelles c₁ (FP32)"], ["c₂ (FP8 · blocs 256)"]],
          [["Poids W₀ (BF16)", "NF4 · blocs 64"], ["Poids W₀ (BF16)", "Échelles c₁ (FP32)"], ["Échelles c₁ (FP32)", "c₂ (FP8 · blocs 256)"]],
        ),
        explanation: "QLoRA quantifie W₀ par blocs de 64 poids sur 16 quantiles d’une loi normale (NF4), puis quantifie les échelles FP32 par blocs de 256 en FP8 pour ramener leur surcoût de 0,50 à ~0,127 bit/paramètre.",
      },
      {
        label: "Déquantifier à la volée",
        visual: matrix("Formats de stockage contre format de calcul (QLoRA éq. 5)", ["Stockage HBM", "Calcul GEMM", "Entraîné ?"], [
          ["Base W₀", "NF4 (4 bits)", hi("BF16 (déquantifié)"), "Non (gelé)"],
          ["Facteurs A, B", "BF16 (16 bits)", "BF16", hi("Oui", "green")],
          ["Optimiseur AdamW", "FP32 paginé", "Mise à jour A, B", hi("Oui (A, B seuls)", "green")],
        ]),
        explanation: "Aucun calcul matriciel n’a lieu directement en 4 bits dans QLoRA : W₀ est déquantifiée en BF16 juste avant la GEMM, et les gradients traversent cette base temporaire pour mettre à jour A et B.",
      },
      {
        label: "Corriger l’échelle et la norme",
        visual: bars("Facteur d’échelle au rang r = 64 avec α = 16", "multiplicateur", 2.5, [
          ["LoRA classique (α/r)", 0.25, "amber"],
          ["rsLoRA (α/√r)", 2.0, "green"],
        ]),
        explanation: "Quand le rang augmente, rsLoRA remplace α/r par α/√r pour stabiliser les gradients. En parallèle, DoRA sépare la norme de colonne m de la direction W₀ + BA, et LoRA+ augmente le pas sur B (η_B = λ η_A).",
      },
    ],
  },
  "multi-lora-service": {
    title: "Orchestrer trois requêtes hétérogènes dans un même lot GPU",
    source: punica,
    steps: [
      {
        label: "Regrouper la passe W₀",
        visual: matrix("Lot de 3 tokens à la même couche linéaire", ["Adaptateur", "Rang r", "Passe W₀ partagée"], [
          ["Requête 1", "SQL", "8", hi("Inclus dans XW₀", "green")],
          ["Requête 2", "Code", "16", hi("Inclus dans XW₀", "green")],
          ["Requête 3", "Base", "0", hi("Inclus dans XW₀", "green")],
        ]),
        explanation: "Plutôt que de scinder le lot en trois appels séquentiels, le moteur exécute une unique GEMM dense XW₀ sur toutes les lignes du lot.",
      },
      {
        label: "Appliquer SGMV par segments",
        visual: graph(
          "Chemin parallèle Punica SGMV-shrink puis SGMV-expand",
          [["Lot X (3 lignes)"], ["GEMM W₀ (tous)", "SGMV-shrink (A_SQL, A_Code)"], ["SGMV-expand (B_SQL, B_Code)"], ["Somme H = XW₀ + ΔY"]],
          [
            ["Lot X (3 lignes)", "GEMM W₀ (tous)"],
            ["Lot X (3 lignes)", "SGMV-shrink (A_SQL, A_Code)"],
            ["SGMV-shrink (A_SQL, A_Code)", "SGMV-expand (B_SQL, B_Code)"],
            ["GEMM W₀ (tous)", "Somme H = XW₀ + ΔY"],
            ["SGMV-expand (B_SQL, B_Code)", "Somme H = XW₀ + ΔY"],
          ],
        ),
        explanation: "SGMV-shrink multiplie chaque segment par son facteur Aᵢ, puis SGMV-expand projette les vecteurs de rang rᵢ vers la dimension de sortie via Bᵢ. La requête Base reçoit une correction nulle.",
      },
      {
        label: "Partager le pool paginé",
        visual: matrix("Allocation dans le pool mémoire unifié (S-LoRA)", ["Pages consommées", "Éviction / cycle de vie"], [
          ["Cache KV (requêtes actives)", "Blocs de tokens", "Libérés à fin de requête"],
          ["Adaptateur SQL (r = 8)", hi("8 pages / couche"), "Résident tant qu’actif ou en cache LRU"],
          ["Adaptateur Code (r = 16)", hi("16 pages / couche", "amber"), "Chargé depuis RAM hôte à la demande"],
        ]),
        explanation: "Unified Paging traite les blocs KV et les tranches de rang R des adaptateurs comme des pages d’un même réservoir HBM, limitant la fragmentation lorsque les rangs et le nombre d’adaptateurs actifs varient.",
      },
    ],
  },
}
