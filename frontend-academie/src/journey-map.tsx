import { ExternalLink } from "lucide-react"
import { lessonLink } from "./library"
import type { Journey } from "./library"
import "./journey-map.css"

type MapStop = {
  lesson: string
  kicker: string
  title: string
  detail: string
  output: string
  section?: string
}

type MapDefinition = {
  eyebrow: string
  title: string
  intro: string
  stops: MapStop[]
}

const maps: Record<string, MapDefinition> = {
  "preentrainement-visuel": {
    eyebrow: "Trois cibles auto-supervisées",
    title: "La même image change de question",
    intro:
      "Chaque branche demande au modèle de produire un signal différent. Les valeurs sont celles des exemples travaillés dans les fiches.",
    stops: [
      {
        lesson: "mae",
        kicker: "entrée",
        title: "224 × 224",
        detail: "14 × 14 patches",
        output: "196 positions",
        section: "definition",
      },
      {
        lesson: "mae",
        kicker: "atelier 4 × 4",
        title: "75 %",
        detail: "4 visibles sur 16",
        output: "12 cibles illustratives",
        section: "atelier",
      },
      {
        lesson: "dinov2",
        kicker: "vues",
        title: "global + local",
        detail: "DINO / iBOT",
        output: "distribution de prototypes",
        section: "definition",
      },
      {
        lesson: "dinov3",
        kicker: "relations",
        title: "X Xᵀ",
        detail: "P × P",
        output: "Gram des patches",
        section: "atelier",
      },
    ],
  },
  "inference-onnx": {
    eyebrow: "Un graphe, plusieurs chemins",
    title: "Même sortie, placement différent",
    intro:
      "La sortie [0, 4] est une référence numérique. Le placement effectif doit être établi par la trace du runtime, et le profil [1, 4, 8] appartient au plan TensorRT de cet exemple.",
    stops: [
      {
        lesson: "onnx-runtime",
        kicker: "entrée",
        title: "X = [2, −1]",
        detail: "forme B × 2",
        output: "poids W + biais b",
        section: "atelier",
      },
      {
        lesson: "onnx-runtime",
        kicker: "graphe",
        title: "MatMul → Add",
        detail: "[3,3] → [−1,4]",
        output: "Relu → [0,4]",
        section: "laboratoire",
      },
      {
        lesson: "tensorrt-cuda",
        kicker: "NVIDIA · CUDA",
        title: "CUDA EP",
        detail: "nœuds GPU à tracer",
        output: "pas de profil [1,8]",
        section: "atelier",
      },
      {
        lesson: "tensorrt-cuda",
        kicker: "NVIDIA · plan",
        title: "TensorRT",
        detail: "min / opt / max",
        output: "B = 1 / 4 / 8",
        section: "atelier",
      },
      {
        lesson: "onnx-intel",
        kicker: "Intel",
        title: "OpenVINO",
        detail: "AUTO à observer",
        output: "CPU · GPU · NPU",
        section: "atelier",
      },
    ],
  },
  "image-objet": {
    eyebrow: "Du pixel à la requête",
    title: "La fenêtre devient une décision",
    intro:
      "La ligne suit la taille spatiale et la nature de l’objet porté par le tenseur. Les étapes ouvrent les fiches qui montrent chaque transformation.",
    stops: [
      {
        lesson: "pixel",
        kicker: "adresse",
        title: "X[0,14,13]",
        detail: "une intensité",
        output: "136",
        section: "atelier",
      },
      {
        lesson: "convolution",
        kicker: "fenêtre",
        title: "3 × 3",
        detail: "poids locaux",
        output: "carte de réponses",
        section: "atelier",
      },
      {
        lesson: "stride",
        kicker: "pas",
        title: "k = 3 · s = 2",
        detail: "padding p = 1",
        output: "⌊(28 + 2p − k)/s⌋ + 1 = 14",
        section: "atelier",
      },
      {
        lesson: "pyramide",
        kicker: "échelles",
        title: "1/4 · 1/8",
        detail: "grands et petits objets",
        output: "cartes multi-résolution",
        section: "atelier",
      },
      {
        lesson: "requete-objet",
        kicker: "sortie",
        title: "classe + boîte",
        detail: "requêtes parallèles",
        output: "objets localisés",
        section: "atelier",
      },
    ],
  },
  "texte-token": {
    eyebrow: "Une génération, deux temps",
    title: "Le contexte devient un prochain token",
    intro:
      "La séquence passe du texte aux scores. Le cache KV ne sert ensuite que si le moteur le conserve et le relit pour le décodage suivant.",
    stops: [
      {
        lesson: "tokeniseur",
        kicker: "vocabulaire jouet",
        title: "Le · chat · dort",
        detail: "unités découpées",
        output: "IDs [0, 2, 4]",
        section: "atelier",
      },
      {
        lesson: "embedding",
        kicker: "lookup",
        title: "E[2] · chat",
        detail: "ligne [3, 2, 1, 3]",
        output: "vecteur d’entrée",
        section: "atelier",
      },
      {
        lesson: "attention-causale",
        kicker: "masque",
        title: "clé j ≤ requête i",
        detail: "i = 0 voit A",
        output: "i = 1 voit A, B",
        section: "atelier",
      },
      {
        lesson: "logits",
        kicker: "sortie",
        title: "V scores",
        detail: "un score par token",
        output: "distribution",
        section: "atelier",
      },
      {
        lesson: "cache-kv",
        kicker: "si activé",
        title: "K/V conservés",
        detail: "préfixe relu",
        output: "décodage suivant",
        section: "atelier",
      },
    ],
  },
  "git-service": {
    eyebrow: "Une identité qui se propage",
    title: "Du commit au pod prêt",
    intro:
      "Chaque arrêt fixe une identité ou un état observé. Un tag lisible ne suffit pas à identifier l’image réellement déployée.",
    stops: [
      {
        lesson: "revision-modele",
        kicker: "source",
        title: "révision Git",
        detail: "commit immuable",
        output: "manifest modèle",
        section: "atelier",
      },
      {
        lesson: "digest-image",
        kicker: "image",
        title: "sha256:…",
        detail: "conteneur exact",
        output: "référence déployable",
        section: "atelier",
      },
      {
        lesson: "argocd",
        kicker: "sync",
        title: "desired = live",
        detail: "diff résorbé",
        output: "manifeste appliqué",
        section: "atelier",
      },
      {
        lesson: "kserve",
        kicker: "serving",
        title: "InferenceService",
        detail: "route KServe",
        output: "révision active",
        section: "atelier",
      },
      {
        lesson: "pod",
        kicker: "runtime",
        title: "worker prêt",
        detail: "probes passées",
        output: "requête acceptée",
        section: "atelier",
      },
    ],
  },
  "icr-openshift": {
    eyebrow: "Registre → cluster",
    title: "Le pull est une chaîne de preuves",
    intro:
      "Le même artefact est nommé, autorisé, téléchargé puis lancé. La carte sépare le droit d’accès du démarrage effectif.",
    stops: [
      {
        lesson: "ibm-cloud-containers",
        kicker: "build",
        title: "image",
        detail: "layers créées",
        output: "manifest",
        section: "atelier",
      },
      {
        lesson: "ibm-cloud-container-registry",
        kicker: "registre",
        title: "namespace",
        detail: "tag lisible",
        output: "digest",
        section: "atelier",
      },
      {
        lesson: "icr-iam",
        kicker: "droit",
        title: "IAM",
        detail: "token de pull",
        output: "accès accordé",
        section: "atelier",
      },
      {
        lesson: "icr-image-pull",
        kicker: "worker",
        title: "pull",
        detail: "layers locales",
        output: "image disponible",
        section: "atelier",
      },
      {
        lesson: "sonde-readiness",
        kicker: "état",
        title: "ready",
        detail: "probe réussie",
        output: "trafic autorisé",
        section: "atelier",
      },
    ],
  },
  "moteurs-et-dynamo": {
    eyebrow: "Routage et mémoire",
    title: "Un prompt devient un premier token",
    intro:
      "vLLM et SGLang sont deux chemins de moteur alternatifs. Dynamo peut ensuite router ou transférer un KV entre workers si cette architecture est activée. Le control plane ne calcule pas les tenseurs.",
    stops: [
      {
        lesson: "requete-jusqu-au-gpu",
        kicker: "requête",
        title: "prompt",
        detail: "route KServe",
        output: "worker choisi",
        section: "trace",
      },
      {
        lesson: "vllm-blocs-kv",
        kicker: "moteur A · vLLM",
        title: "hit / miss",
        detail: "blocs KV",
        output: "positions à calculer",
        section: "atelier",
      },
      {
        lesson: "sglang-radixattention",
        kicker: "moteur B · SGLang",
        title: "préfixe partagé",
        detail: "recherche radix",
        output: "KV réutilisable",
        section: "atelier",
      },
      {
        lesson: "dynamo-transfert-kv",
        kicker: "option réseau",
        title: "KV A → B",
        detail: "si workers séparés",
        output: "octets à transférer",
        section: "atelier",
      },
      {
        lesson: "nvidia-dynamo",
        kicker: "observation",
        title: "TTFT",
        detail: "premier token",
        output: "mesure du service",
        section: "atelier",
      },
    ],
  },
  "du-modele-au-kernel": {
    eyebrow: "Le calcul devient une trace",
    title: "Un opérateur, une forme, un noyau",
    intro:
      "La ligne garde les dimensions visibles jusqu’au nom du noyau. La fusion modifie le nombre de lectures et d’écritures, pas l’équation.",
    stops: [
      {
        lesson: "gemm",
        kicker: "opérateur",
        title: "M × K · K × N",
        detail: "produit dense",
        output: "M × N",
        section: "atelier",
      },
      {
        lesson: "gemm-quantifie",
        kicker: "précision",
        title: "FP4 + échelle",
        detail: "poids compressés",
        output: "accumulation",
        section: "atelier",
      },
      {
        lesson: "fusion-noyaux",
        kicker: "mémoire",
        title: "A → B → C",
        detail: "lectures intermédiaires",
        output: "noyau fusionné",
        section: "atelier",
      },
      {
        lesson: "cuda-graph",
        kicker: "lancement",
        title: "graph replay",
        detail: "formes stables",
        output: "moins d’overhead",
        section: "atelier",
      },
      {
        lesson: "profilage-gpu",
        kicker: "trace",
        title: "kernel + copie",
        detail: "durée observée",
        output: "cause à mesurer",
        section: "atelier",
      },
    ],
  },
  "ingenierie-noyaux-cuda-rocm": {
    eyebrow: "Du silicium au compteur matériel",
    title: "Construire et vérifier un noyau CUDA ou ROCm",
    intro:
      "Chaque étape relie l’exécution matérielle (Blackwell SM103 vs CDNA4 gfx950), la mémoire locale sans conflit, la compilation cible et la mesure SOL.",
    stops: [
      {
        lesson: "architecture-sm-cu",
        kicker: "silicium",
        title: "SM vs CU",
        detail: "Warp-32 · Wave-64",
        output: "TMEM 256 Kio / LDS 160 Kio",
        section: "atelier",
      },
      {
        lesson: "memoire-partagee-lds",
        kicker: "banques",
        title: "Swizzle XOR",
        detail: "phys = c ^ r",
        output: "0 conflit (32 / 64 banques)",
        section: "laboratoire",
      },
      {
        lesson: "transferts-asynchrones-tma",
        kicker: "pipeline",
        title: "TMA · LDS",
        detail: "2–3 étages async",
        output: "228 / 160 Kio sur puce",
        section: "laboratoire",
      },
      {
        lesson: "gemm-specialisation-warps",
        kicker: "calcul",
        title: "GEMM & Roofline",
        detail: "tcgen05 · MFMA",
        output: "M* ≈ 335–475 tokens",
        section: "laboratoire",
      },
      {
        lesson: "profilage-nsight-rocprof",
        kicker: "mesure",
        title: "nsys · rocprofv3",
        detail: "SOL% · stalls",
        output: "goulot vérifié",
        section: "laboratoire",
      },
    ],
  },
  "architectures-kv-et-service-distribue": {
    eyebrow: "De l’algèbre du modèle au cluster OpenShift",
    title: "Maîtriser le cache KV et le service distribué",
    intro:
      "Du vecteur latent MLA et de l’état récurrent O(1) jusqu’au routage llm-d EPP, aux transferts NIXL RDMA et au contrôle KServe sur OpenShift.",
    stops: [
      {
        lesson: "attention-decode-splitkv-mla",
        kicker: "compression",
        title: "MLA & Split-KV",
        detail: "576 vs 32 768",
        output: "−98,2 % par couche",
        section: "laboratoire",
      },
      {
        lesson: "flashinfer",
        kicker: "moteur KV",
        title: "FlashInfer BSR",
        detail: "plan() / run()",
        output: "cascade + CUDA Graph",
        section: "laboratoire",
      },
      {
        lesson: "noyaux-ssm-etat-recurrent",
        kicker: "hybrides",
        title: "Mamba-2 / GDN",
        detail: "état FP32 O(1)",
        output: "instantanés préfixes",
        section: "atelier",
      },
      {
        lesson: "llm-d",
        kicker: "désagrégation",
        title: "llm-d EPP + NIXL",
        detail: "pools P / D",
        output: "transfert RDMA KV",
        section: "laboratoire",
      },
      {
        lesson: "openshift-noyaux-gpu",
        kicker: "plateforme",
        title: "OpenShift & KServe",
        detail: "SCC · /dev/shm · JIT",
        output: "dispatch vérifié",
        section: "atelier",
      },
    ],
  },
}

function stopHref(stop: MapStop) {
  return lessonLink(stop.lesson) + (stop.section ? "?section=" + stop.section : "")
}

function MiniDiagram({ journey, index }: { journey: string; index: number }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  }
  if (journey === "preentrainement-visuel") {
    if (index === 0 || index === 1)
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          <g stroke="currentColor" strokeWidth="1">
            {Array.from({ length: 16 }, (_, i) => (
              <rect
                key={i}
                x={8 + (i % 4) * 22}
                y={5 + Math.floor(i / 4) * 13}
                width="18"
                height="10"
                rx="2"
                fill={index === 1 && i > 3 ? "var(--journey-map-accent)" : "var(--journey-map-wash)"}
              />
            ))}
          </g>
          <path d="M108 29h32" {...common} />
        </svg>
      )
    if (index === 2)
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          <rect x="8" y="10" width="42" height="20" rx="3" fill="var(--journey-map-wash)" />
          <rect x="8" y="35" width="42" height="12" rx="3" fill="var(--journey-map-accent)" />
          <path d="M54 20h25M54 41h25" {...common} />
          <circle cx="99" cy="20" r="8" fill="var(--journey-map-accent)" />
          <circle cx="119" cy="20" r="5" fill="var(--journey-map-accent)" opacity=".55" />
          <circle cx="137" cy="20" r="3" fill="var(--journey-map-accent)" opacity=".35" />
          <circle cx="99" cy="41" r="8" fill="var(--journey-map-wash)" />
          <circle cx="119" cy="41" r="5" fill="var(--journey-map-wash)" />
        </svg>
      )
    return (
      <svg viewBox="0 0 150 58" aria-hidden="true">
        <g transform="translate(9 5)">
          {[0, 1, 2].map((r) =>
            [0, 1, 2].map((c) => (
              <rect
                key={r + "-" + c}
                x={c * 18}
                y={r * 15}
                width="14"
                height="11"
                fill={r === c ? "var(--journey-map-accent)" : "var(--journey-map-wash)"}
                stroke="currentColor"
                strokeWidth="1"
              />
            )),
          )}
        </g>
        <path d="M75 29h20" {...common} />
        <g transform="translate(102 8)">
          <circle cx="10" cy="10" r="7" fill="var(--journey-map-accent)" />
          <circle cx="10" cy="27" r="7" fill="var(--journey-map-wash)" />
          <path d="M10 17v3" {...common} />
        </g>
      </svg>
    )
  }
  if (journey === "inference-onnx") {
    if (index === 0)
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          <text x="8" y="24">
            X
          </text>
          <path d="M22 20h24" {...common} />
          <rect x="48" y="8" width="35" height="25" rx="3" fill="var(--journey-map-wash)" />
          <text x="55" y="24">
            B×2
          </text>
          <path d="M88 20h25" {...common} />
          <text x="116" y="24">
            Y
          </text>
        </svg>
      )
    if (index === 1)
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          <rect x="5" y="17" width="32" height="22" rx="3" fill="var(--journey-map-wash)" />
          <text x="13" y="31">
            MM
          </text>
          <path d="M40 28h15M94 28h15" {...common} />
          <rect x="57" y="17" width="32" height="22" rx="3" fill="var(--journey-map-accent)" />
          <text x="64" y="31" fill="var(--journey-map-panel)">
            Add
          </text>
          <text x="113" y="31">
            ReLU
          </text>
        </svg>
      )
    if (index === 2)
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          <path d="M15 14h120M15 29h120M15 44h120" stroke="var(--journey-map-line)" strokeWidth="5" />
          <circle cx="44" cy="14" r="5" fill="var(--journey-map-accent)" />
          <circle cx="75" cy="29" r="5" fill="var(--journey-map-accent)" />
          <circle cx="106" cy="44" r="5" fill="var(--journey-map-accent)" />
          <text x="8" y="55">
            CPU
          </text>
          <text x="116" y="55">
            GPU
          </text>
        </svg>
      )
    return (
      <svg viewBox="0 0 150 58" aria-hidden="true">
        <path d="M12 29h44M94 18h42M94 40h42" {...common} />
        <circle cx="72" cy="29" r="15" fill="var(--journey-map-wash)" />
        <text x="63" y="33">
          AUTO
        </text>
        <circle cx="88" cy="18" r="4" fill="var(--journey-map-accent)" />
        <circle cx="88" cy="40" r="4" fill="var(--journey-map-accent)" opacity=".6" />
      </svg>
    )
  }
  if (journey === "image-objet") {
    if (index === 0)
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          <rect x="12" y="8" width="42" height="42" fill="var(--journey-map-wash)" stroke="currentColor" />
          <circle cx="38" cy="30" r="4" fill="var(--journey-map-accent)" />
          <path d="M38 30h32" {...common} />
          <text x="77" y="34">
            136
          </text>
        </svg>
      )
    if (index === 1)
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          <rect x="8" y="8" width="44" height="44" fill="var(--journey-map-wash)" stroke="currentColor" />
          {[0, 1, 2].map((i) => (
            <rect
              key={i}
              x={16 + i * 10}
              y="20"
              width="8"
              height="18"
              fill={i === 1 ? "var(--journey-map-accent)" : "var(--journey-map-panel)"}
              stroke="currentColor"
            />
          ))}
          <path d="M61 30h30" {...common} />
          <rect x="99" y="18" width="35" height="24" fill="var(--journey-map-accent)" opacity=".75" />
        </svg>
      )
    return (
      <svg viewBox="0 0 150 58" aria-hidden="true">
        <rect x="12" y="8" width="44" height="16" fill="var(--journey-map-wash)" stroke="currentColor" />
        <rect
          x="12"
          y="32"
          width="44"
          height="16"
          fill="var(--journey-map-accent)"
          opacity=".7"
          stroke="currentColor"
        />
        <path d="M70 16h52M70 40h52" {...common} />
        <text x="126" y="20">
          1/4
        </text>
        <text x="126" y="44">
          1/8
        </text>
      </svg>
    )
  }
  if (journey === "texte-token") {
    if (index === 0)
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          <rect x="8" y="15" width="38" height="25" rx="3" fill="var(--journey-map-wash)" />
          <rect x="51" y="15" width="40" height="25" rx="3" fill="var(--journey-map-accent)" opacity=".75" />
          <rect x="96" y="15" width="40" height="25" rx="3" fill="var(--journey-map-wash)" />
          <text x="17" y="31">
            Le
          </text>
          <text x="60" y="31">
            chat
          </text>
          <text x="103" y="31">
            dort
          </text>
        </svg>
      )
    if (index === 2)
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          <path d="M16 17h118M16 31h118M16 45h118" stroke="currentColor" strokeWidth="1" />
          <path d="M16 17h16M16 31h62M16 45h110" stroke="var(--journey-map-accent)" strokeWidth="5" />
        </svg>
      )
    if (index === 3)
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          <path d="M8 46V10M8 46h132" stroke="currentColor" />
          <rect x="22" y="29" width="15" height="17" fill="var(--journey-map-wash)" />
          <rect x="46" y="21" width="15" height="25" fill="var(--journey-map-wash)" />
          <rect x="70" y="13" width="15" height="33" fill="var(--journey-map-accent)" />
          <rect x="94" y="35" width="15" height="11" fill="var(--journey-map-wash)" />
        </svg>
      )
    if (index === 1)
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          <g fill="var(--journey-map-wash)" stroke="currentColor">
            <rect x="7" y="7" width="37" height="11" />
            <rect x="7" y="20" width="37" height="11" />
            <rect x="7" y="33" width="37" height="11" />
          </g>
          <rect x="7" y="20" width="37" height="11" fill="var(--journey-map-accent)" opacity=".8" />
          <path d="M54 26h23" {...common} />
          <path d="M91 11v35M103 11v35M115 11v35M127 11v35" stroke="currentColor" strokeWidth="1" />
          <path
            d="M91 36h12M103 20h12M115 29h12M127 15h12"
            stroke="var(--journey-map-accent)"
            strokeWidth="5"
          />
        </svg>
      )
    return (
      <svg viewBox="0 0 150 58" aria-hidden="true">
        <g stroke="currentColor" strokeWidth="1">
          <rect x="9" y="9" width="51" height="15" fill="var(--journey-map-wash)" />
          <rect x="9" y="34" width="51" height="15" fill="var(--journey-map-wash)" />
        </g>
        <text x="17" y="20">
          K
        </text>
        <text x="17" y="45">
          V
        </text>
        <path d="M65 16h27M65 41h27" {...common} />
        <path d="M102 16h37M102 41h37" stroke="var(--journey-map-accent)" strokeWidth="6" />
        <circle cx="98" cy="16" r="3" fill="var(--journey-map-accent)" />
        <circle cx="98" cy="41" r="3" fill="var(--journey-map-accent)" />
      </svg>
    )
  }
  if (journey === "git-service" || journey === "icr-openshift") {
    if (journey === "git-service") {
      const drawings = [
        <>
          <circle cx="21" cy="29" r="10" fill="var(--journey-map-accent)" />
          <path d="M21 19v20M11 29h20" {...common} />
        </>,
        <>
          <path d="M13 18h38v25H13z" fill="var(--journey-map-wash)" stroke="currentColor" />
          <path d="M20 25h24M20 32h18" {...common} />
          <text x="19" y="18">
            sha
          </text>
        </>,
        <>
          <path d="M15 29h35M95 29h35" {...common} />
          <path d="M42 20l10 9-10 9M103 20l10 9-10 9" {...common} />
          <circle cx="75" cy="29" r="12" fill="var(--journey-map-accent)" />
        </>,
        <>
          <rect
            x="17"
            y="12"
            width="44"
            height="34"
            rx="4"
            fill="var(--journey-map-wash)"
            stroke="currentColor"
          />
          <circle cx="39" cy="29" r="9" fill="var(--journey-map-accent)" />
          <path d="M72 29h31" {...common} />
          <rect
            x="108"
            y="17"
            width="24"
            height="24"
            rx="3"
            fill="var(--journey-map-wash)"
            stroke="currentColor"
          />
        </>,
        <>
          <path d="M31 31l9 9 23-26" stroke="var(--journey-map-accent)" strokeWidth="5" fill="none" />
          <circle cx="53" cy="29" r="21" fill="none" stroke="currentColor" />
          <text x="82" y="34">
            ready
          </text>
        </>,
      ]
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          {drawings[index]}
        </svg>
      )
    }
    const drawings = [
      <>
        <rect
          x="18"
          y="16"
          width="42"
          height="27"
          rx="4"
          fill="var(--journey-map-wash)"
          stroke="currentColor"
        />
        <path d="M27 27h23M27 34h17" {...common} />
      </>,
      <>
        <path d="M13 17h45M13 29h45M13 41h45" stroke="currentColor" strokeWidth="5" />
        <path d="M20 17h15M36 29h17M18 41h28" stroke="var(--journey-map-accent)" strokeWidth="5" />
      </>,
      <>
        <path d="M13 29h38M101 29h33" {...common} />
        <circle cx="75" cy="29" r="15" fill="var(--journey-map-accent)" />
        <text x="68" y="33" fill="var(--journey-map-panel)">
          IAM
        </text>
      </>,
      <>
        <path d="M13 29h28M92 29h40" {...common} />
        <rect
          x="43"
          y="13"
          width="49"
          height="33"
          rx="4"
          fill="var(--journey-map-wash)"
          stroke="currentColor"
        />
        <path d="M51 23h32M51 31h25M51 39h18" {...common} />
      </>,
      <>
        <circle cx="42" cy="29" r="20" fill="none" stroke="currentColor" />
        <path d="M32 29l8 8 15-17" stroke="var(--journey-map-accent)" strokeWidth="5" fill="none" />
        <text x="73" y="34">
          probe OK
        </text>
      </>,
    ]
    return (
      <svg viewBox="0 0 150 58" aria-hidden="true">
        {drawings[index]}
      </svg>
    )
  }
  if (journey === "ingenierie-noyaux-cuda-rocm") {
    const drawings = [
      // 0: SM vs CU silicon grid
      <>
        <rect x="8" y="8" width="54" height="42" rx="4" fill="var(--journey-map-wash)" stroke="currentColor" />
        <rect x="14" y="14" width="18" height="12" fill="var(--journey-map-accent)" opacity=".8" />
        <rect x="38" y="14" width="18" height="12" fill="var(--journey-map-accent)" opacity=".45" />
        <text x="35" y="42" textAnchor="middle">SM103</text>
        <rect x="86" y="8" width="56" height="42" rx="4" fill="var(--journey-map-wash)" stroke="currentColor" />
        <rect x="92" y="14" width="20" height="12" fill="var(--journey-map-accent)" opacity=".75" />
        <rect x="116" y="14" width="20" height="12" fill="var(--journey-map-accent)" opacity=".75" />
        <text x="114" y="42" textAnchor="middle">gfx950</text>
      </>,
      // 1: XOR bank swizzle diagonal
      <>
        {[0, 1, 2, 3].map((r) =>
          [0, 1, 2, 3].map((c) => (
            <rect
              key={r + "-" + c}
              x={22 + c * 26}
              y={7 + r * 11}
              width="22"
              height="9"
              rx="1.5"
              fill={r === c ? "var(--journey-map-accent)" : "var(--journey-map-wash)"}
              stroke="currentColor"
              strokeWidth="0.8"
            />
          )),
        )}
      </>,
      // 2: TMA / LDS async double-buffered lanes
      <>
        <rect x="10" y="10" width="44" height="14" rx="2" fill="var(--journey-map-wash)" stroke="currentColor" />
        <rect x="58" y="10" width="44" height="14" rx="2" fill="var(--journey-map-wash)" stroke="currentColor" />
        <rect x="34" y="32" width="44" height="14" rx="2" fill="var(--journey-map-accent)" opacity=".85" />
        <rect x="82" y="32" width="44" height="14" rx="2" fill="var(--journey-map-accent)" opacity=".85" />
        <path d="M54 17l6 15M102 17l6 15" {...common} />
      </>,
      // 3: Log-log Roofline curve + operating dot
      <>
        <path d="M12 48V10M12 48h128" stroke="currentColor" />
        <path d="M16 46L66 18h70" stroke="var(--journey-map-accent)" strokeWidth="2.5" fill="none" />
        <circle cx="66" cy="18" r="4.5" fill="var(--journey-map-accent)" />
        <text x="86" y="15">I*</text>
      </>,
      // 4: SOL% profiler bars
      <>
        <path d="M12 46V10M12 46h128" stroke="currentColor" />
        <rect x="24" y="14" width="24" height="32" rx="2" fill="var(--journey-map-accent)" />
        <rect x="60" y="26" width="24" height="20" rx="2" fill="var(--journey-map-wash)" stroke="currentColor" />
        <rect x="96" y="38" width="24" height="8" rx="2" fill="var(--journey-map-wash)" stroke="currentColor" />
        <text x="128" y="21" textAnchor="end">SOL%</text>
      </>,
    ]
    return (
      <svg viewBox="0 0 150 58" aria-hidden="true">
        {drawings[index]}
      </svg>
    )
  }
  if (journey === "architectures-kv-et-service-distribue") {
    const drawings = [
      // 0: MLA compression funnel
      <>
        <rect x="10" y="10" width="24" height="38" rx="2" fill="var(--journey-map-wash)" stroke="currentColor" />
        <polygon points="36,10 80,22 80,36 36,48" fill="var(--journey-map-wash)" stroke="currentColor" />
        <rect x="84" y="22" width="54" height="14" rx="2" fill="var(--journey-map-accent)" />
        <text x="111" y="50" textAnchor="middle">576</text>
      </>,
      // 1: FlashInfer BSR shared prefix + diagonal suffixes
      <>
        <rect x="14" y="9" width="38" height="40" rx="3" fill="var(--journey-map-accent)" opacity=".8" />
        <rect x="58" y="9" width="76" height="40" rx="3" fill="var(--journey-map-wash)" stroke="currentColor" />
        <rect x="63" y="13" width="18" height="8" rx="1.5" fill="var(--journey-map-accent)" />
        <rect x="87" y="25" width="18" height="8" rx="1.5" fill="var(--journey-map-accent)" />
        <rect x="111" y="37" width="18" height="8" rx="1.5" fill="var(--journey-map-accent)" />
      </>,
      // 2: Mamba-2 / GDN O(1) recurrent state loop
      <>
        <circle cx="48" cy="29" r="16" fill="var(--journey-map-wash)" stroke="currentColor" />
        <circle cx="48" cy="29" r="7" fill="var(--journey-map-accent)" />
        <path d="M68 29h66" {...common} />
        <text x="106" y="22" textAnchor="middle">O(1)</text>
        <text x="106" y="42" textAnchor="middle">FP32</text>
      </>,
      // 3: llm-d EPP + NIXL P -> D RDMA transfer
      <>
        <rect x="8" y="15" width="38" height="28" rx="3" fill="var(--journey-map-wash)" stroke="currentColor" />
        <path d="M48 29h52" stroke="var(--journey-map-accent)" strokeWidth="4" strokeDasharray="5 3" />
        <rect x="104" y="15" width="38" height="28" rx="3" fill="var(--journey-map-wash)" stroke="currentColor" />
        <text x="27" y="33" textAnchor="middle">P</text>
        <text x="123" y="33" textAnchor="middle">D</text>
      </>,
      // 4: OpenShift / KServe check
      <>
        <rect x="14" y="12" width="54" height="34" rx="4" fill="var(--journey-map-wash)" stroke="currentColor" />
        <path d="M24 24h34M24 33h24" {...common} />
        <circle cx="108" cy="29" r="16" fill="none" stroke="currentColor" />
        <path d="M100 29l6 6 12-13" stroke="var(--journey-map-accent)" strokeWidth="4" fill="none" />
      </>,
    ]
    return (
      <svg viewBox="0 0 150 58" aria-hidden="true">
        {drawings[index]}
      </svg>
    )
  }
  if (journey === "moteurs-et-dynamo") {
    if (index === 0)
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          <rect
            x="8"
            y="20"
            width="34"
            height="18"
            rx="3"
            fill="var(--journey-map-wash)"
            stroke="currentColor"
          />
          <path d="M46 29h27M91 17h40M91 41h40" {...common} />
          <circle cx="80" cy="29" r="10" fill="var(--journey-map-accent)" />
        </svg>
      )
    if (index === 1)
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          <path d="M10 12h40M10 29h40M10 46h40" stroke="currentColor" strokeWidth="5" />
          <path d="M16 12h15M10 29h28M16 46h18" stroke="var(--journey-map-accent)" strokeWidth="5" />
          <path d="M58 29h20" {...common} />
          <rect x="87" y="18" width="25" height="22" fill="var(--journey-map-wash)" stroke="currentColor" />
          <text x="93" y="33">
            hit
          </text>
        </svg>
      )
    if (index === 2)
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          <circle cx="20" cy="29" r="7" fill="var(--journey-map-accent)" />
          <path d="M27 29h26M53 29V15M53 29v15M53 15h28M53 44h28" {...common} />
          <circle cx="91" cy="15" r="7" fill="var(--journey-map-wash)" stroke="currentColor" />
          <circle cx="91" cy="44" r="7" fill="var(--journey-map-wash)" stroke="currentColor" />
        </svg>
      )
    if (index === 3)
      return (
        <svg viewBox="0 0 150 58" aria-hidden="true">
          <rect x="9" y="16" width="37" height="25" fill="var(--journey-map-wash)" stroke="currentColor" />
          <path d="M48 29h48" stroke="var(--journey-map-accent)" strokeWidth="5" strokeDasharray="5 4" />
          <rect x="104" y="16" width="37" height="25" fill="var(--journey-map-wash)" stroke="currentColor" />
          <text x="17" y="32">
            A
          </text>
          <text x="118" y="32">
            B
          </text>
        </svg>
      )
    return (
      <svg viewBox="0 0 150 58" aria-hidden="true">
        <path d="M9 46V10M9 46h133" stroke="currentColor" />
        <path d="M19 38h24M50 30h24M81 22h24M112 15h24" stroke="var(--journey-map-accent)" strokeWidth="5" />
        <text x="12" y="56">
          entrée
        </text>
        <text x="147" y="56" textAnchor="end">
          1er token
        </text>
      </svg>
    )
  }
  if (index === 0)
    return (
      <svg viewBox="0 0 150 58" aria-hidden="true">
        <g fill="var(--journey-map-wash)" stroke="currentColor">
          <rect x="8" y="8" width="25" height="20" />
          <rect x="8" y="33" width="25" height="20" />
          <rect x="62" y="20" width="25" height="20" />
          <rect x="116" y="8" width="25" height="20" />
          <rect x="116" y="33" width="25" height="20" />
        </g>
        <path d="M33 18h27M33 43h27M87 30h27" {...common} />
      </svg>
    )
  if (index === 1)
    return (
      <svg viewBox="0 0 150 58" aria-hidden="true">
        <rect x="9" y="10" width="42" height="38" fill="var(--journey-map-wash)" stroke="currentColor" />
        <path d="M9 29h42M30 10v38" stroke="currentColor" />
        <path d="M74 18h24M74 29h24M74 40h24" stroke="var(--journey-map-accent)" strokeWidth="5" />
        <rect x="109" y="13" width="30" height="32" fill="var(--journey-map-accent)" opacity=".75" />
      </svg>
    )
  if (index === 2)
    return (
      <svg viewBox="0 0 150 58" aria-hidden="true">
        <rect x="8" y="17" width="32" height="25" fill="var(--journey-map-wash)" stroke="currentColor" />
        <path d="M40 29h20" {...common} />
        <rect x="60" y="17" width="32" height="25" fill="var(--journey-map-accent)" opacity=".75" />
        <path d="M92 29h20" {...common} />
        <rect x="112" y="17" width="30" height="25" fill="var(--journey-map-wash)" stroke="currentColor" />
      </svg>
    )
  if (index === 3)
    return (
      <svg viewBox="0 0 150 58" aria-hidden="true">
        <rect x="9" y="16" width="30" height="25" fill="var(--journey-map-wash)" stroke="currentColor" />
        <path d="M51 29c0-15 45-15 45 0s45 15 45 0" {...common} />
        <circle cx="79" cy="29" r="5" fill="var(--journey-map-accent)" />
      </svg>
    )
  return (
    <svg viewBox="0 0 150 58" aria-hidden="true">
      <path d="M9 46V10M9 46h133" stroke="currentColor" />
      <path d="M25 35h15M54 25h15M83 31h15M112 16h15" stroke="var(--journey-map-accent)" strokeWidth="6" />
      <text x="18" y="56">
        trace
      </text>
    </svg>
  )
}

export function JourneyMap({ journey }: { journey: Journey }) {
  const definition = maps[journey.id]
  if (!definition) return null
  return (
    <section className="journey-map" aria-labelledby={journey.id + "-map-title"}>
      <div className="journey-map-header">
        <div>
          <p className="journey-map-eyebrow">{definition.eyebrow}</p>
          <h2 id={journey.id + "-map-title"}>{definition.title}</h2>
          <p>{definition.intro}</p>
        </div>
        <span className="journey-map-note">{definition.stops.length} repères · cliquez pour ouvrir une fiche</span>
      </div>
      <div className={"journey-map-board journey-map-board-" + journey.id} aria-label={definition.title}>
        {definition.stops.map((stop, index) => (
          <a
            className="journey-map-stop"
            key={stop.lesson + index}
            href={stopHref(stop)}
            aria-label={`Étape ${index + 1} sur ${definition.stops.length}. ${stop.title}, ${stop.detail}, ${stop.output}. Ouvrir la fiche`}
          >
            <div className="journey-map-stop-head">
              <span>{String(index + 1).padStart(2, "0")}</span>
              <small>{stop.kicker}</small>
            </div>
            <MiniDiagram journey={journey.id} index={index} />
            <strong>{stop.title}</strong>
            <em>{stop.detail}</em>
            <b>{stop.output}</b>
            <ExternalLink size={13} aria-hidden="true" />
          </a>
        ))}
      </div>
    </section>
  )
}
