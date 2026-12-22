import { chapters, lessons, papers } from "./curriculum"
import type { Chapter } from "./types"

export interface NavigationGroup {
  id: string
  title: string
  ids: string[]
}

function group(id: string, title: string, ids: string[]): NavigationGroup {
  return { id, title, ids }
}

export const chapterNotionGroups: Record<Chapter, NavigationGroup[]> = {
  these: [
    group("sorties", "Détection à sorties multiples", [
      "orientation-axiale", "direction-hierarchique", "masque-instance", "points-visibles-oks", "assignation-multitache", "descripteur-attenuation",
    ]),
    group("protocole", "Construire une comparaison", [
      "jeu-de-selection", "choix-du-checkpoint", "metrique-par-sortie", "comparaison-appariee",
    ]),
    group("federation", "Apprendre sur plusieurs clients", [
      "fedavg", "pas-locaux", "derive-clients", "fedprox", "statistiques-batchnorm",
    ]),
    group("proprietes", "Agrégation et confidentialité", [
      "mediane-geometrique", "moyenne-chiffree-ckks", "separation-des-cles", "confidentialite-differentielle",
    ]),
  ],
  fondamentaux: [
    group("dimensions", "Dimensions et lots", ["scalaire", "vecteur", "matrice", "tenseur", "axes", "lot"]),
    group("combiner", "Combinaisons linéaires", [
      "poids",
      "biais",
      "projection-affine",
      "produit-scalaire",
      "somme-ponderee",
    ]),
    group("transformer", "Activations et propagation", [
      "softmax",
      "activation",
      "normalisation",
      "residuel",
    ]),
  ],
  vision: [
    group("echantillonner", "Pixels et géométrie", [
      "pixel",
      "canal-image",
      "resolution-spatiale",
      "patch-visuel",
      "token-visuel",
    ]),
    group("extraire", "Extraire des caractéristiques", [
      "filtre-convolutif",
      "convolution",
      "padding-image",
      "stride",
      "champ-recepteur",
      "profondeur-visuelle",
      "stem",
      "activation-visuelle",
      "backbone",
      "pyramide",
    ]),
    group("predire", "Tâches et mesures visuelles", [
      "classification",
      "detection",
      "segmentation",
      "profondeur-monoculaire",
      "iou",
      "ap-detection",
      "mesures-vision",
    ]),
    group("associer", "Requêtes et appariement", [
      "requete-objet",
      "appariement-hongrois",
      "groupes-requetes",
      "pertes-detection",
    ]),
    group("ecvit", "ECViT et EdgeCrafter", [
      "ecdet",
      "attention-visuelle",
      "rope-2d",
      "registre-visuel",
      "distillation-edgecrafter",
      "lars-edgecrafter",
    ]),
    group("gtr", "Récurrence spatiale de GTR", [
      "gtr",
      "gla-visuelle",
      "parcours-gtr",
      "spatial-swiglu",
      "c2f-gtr",
      "noyau-gtr",
      "distillation-gtr",
      "edgecrafter-gtr",
    ]),
  ],
  langage: [
    group("segmenter", "Segmenter le texte", ["octet", "token", "sous-mot", "bpe", "tokeniseur"]),
    group("representer", "Vocabulaire et représentations", [
      "vocabulaire",
      "identifiant-token",
      "tokens-speciaux",
      "embedding",
    ]),
    group("contexte", "Masques et contexte", ["padding", "masque-causal", "contexte"]),
    group("lire", "Encodeurs et décodeurs", ["encodeur", "decodeur", "encodeur-decodeur"]),
  ],
  architecture: [
    group("attention", "Mécanisme d’attention", [
      "requete-attention",
      "cle-attention",
      "valeur-attention",
      "tete-attention",
      "attention-causale",
      "attention-croisee",
    ]),
    group("historique", "Têtes et accès à l’historique", [
      "mha",
      "mqa",
      "gqa",
      "mla",
      "fenetre-glissante",
      "cache-compresse",
      "dsa",
      "qsa",
    ]),
    group("position", "Encodage de position", ["rope", "yarn", "nope"]),
    group("blocs", "Couches et connexions", ["ffn", "swiglu", "rmsnorm", "mhc"]),
    group("experts", "Routage des experts", [
      "moe",
      "actif-resident",
      "routeur",
      "expert-partage",
      "moe-latent",
    ]),
    group("memoire", "Récurrence et mémoires", [
      "etat-recurrent",
      "etat-convolution",
      "gdn",
      "kda",
      "ple",
      "engram",
      "table-engram",
    ]),
  ],
  apprentissage: [
    group("optimiser", "Pertes et optimisation", [
      "perte",
      "entropie-croisee",
      "gradient",
      "retropropagation",
      "sgd",
      "adamw",
    ]),
    group("entrainer", "Prédire et ajuster", [
      "preentrainement",
      "teacher-forcing",
      "mtp",
      "fine-tuning",
      "lora",
      "qlora-variantes",
      "multi-lora-service",
    ]),
    group("aligner", "Préférences et distillation", ["preferences", "rlhf", "dpo", "distillation"]),
    group("vision-auto-supervisee", "Préentraînement visuel auto-supervisé", ["mae", "dinov2", "dinov3"]),
  ],
  generation: [
    group("choisir", "Choisir le prochain token", [
      "logits",
      "echantillonnage",
      "glouton",
      "temperature",
      "top-k",
      "top-p",
      "eos",
    ]),
    group("retrouver", "Recherche documentaire", [
      "fragment",
      "embedding-passage",
      "recherche-dense",
      "reranker",
      "rag",
    ]),
    group("interagir", "Dialogue, outils et harnais", ["conversation", "outils", "harnais-agent", "harnais-codex", "harnais-freehand"]),
  ],
  inference: [
    group("phases", "Phases et ordonnancement", [
      "prefill",
      "decode",
      "ordonnancement-continu",
      "prefill-par-morceaux",
      "desagregation-pd",
    ]),
    group("cache", "Organisation du cache", ["cache-kv", "cache-prefixe", "arbre-radix", "cache-pagine"]),
    group("speculation", "Proposer et vérifier", [
      "decodage-speculatif",
      "verification-speculative",
      "acceptation-speculative",
    ]),
    group("brouillons", "Modèles de brouillon", ["mtp-inference", "eagle", "dflash", "dspark"]),
  ],
  materiel: [
    group("memoire", "Mémoire et capacité", [
      "hbm",
      "gb-gib",
      "bande-passante",
      "budget-memoire",
      "poids-residents",
      "activations",
      "taille-cache-kv",
      "workspace",
    ]),
    group("precision", "Formats et quantification", [
      "bf16-fp16",
      "fp8",
      "int4",
      "nvfp4",
      "mxfp4",
      "echelle",
      "ptq",
      "qat",
    ]),
    group("noyaux", "Calcul sur GPU", ["gemm", "noyau-gpu", "flashattention", "cuda-graph"]),
    group("architecture-gpu-bas-niveau", "Silicium, mémoire locale et compilation (CUDA & ROCm)", [
      "architecture-sm-cu",
      "warp-vs-wavefront",
      "memoire-partagee-lds",
      "registres-occupation-spill",
      "transferts-asynchrones-tma",
      "chaine-compilation-ptx-amdgcn",
      "pile-rocm-hip-aiter-ck",
    ]),
    group("execution-noyaux", "Programmer, spécialiser et profiler les noyaux", [
      "hierarchie-cuda",
      "gemm-quantifie",
      "gemm-specialisation-warps",
      "fusion-noyaux",
      "compilation-pytorch-triton",
      "backend-attention",
      "flashinfer",
      "attention-decode-splitkv-mla",
      "attention-eparse-materielle",
      "vattention-memoire-virtuelle",
      "noyaux-moe-groupes",
      "megakernels-noyaux-persistants",
      "noyaux-ssm-etat-recurrent",
      "noyaux-collectifs-chevauchement",
      "profilage-gpu",
      "profilage-nsight-rocprof",
    ]),
    group("distribuer", "Communiquer et répartir", ["nvlink", "collectives", "tp", "dp", "ep", "pp", "cp"]),
    group("reseau", "Réseau entre machines", ["infiniband-nvidia", "rdma-gpudirect"]),
    group("accelerateurs", "Accélérateurs neuronaux", ["npu"]),
  ],
  plateforme: [
    group("artefacts", "Artefacts et révisions", [
      "checkpoint",
      "configuration-modele",
      "revision-modele",
      "safetensors",
      "gguf",
      "digest-image",
    ]),
    group("executer", "Moteurs et runtime", ["requete-jusqu-au-gpu", "pytorch", "runtime", "llama-cpp"]),
    group("qualcomm", "Qualcomm et exécution sur NPU", ["qnn", "partitionnement-qnn"]),
    group("onnx", "ONNX, CUDA et Intel", ["onnx-runtime", "tensorrt-cuda", "onnx-intel"]),
    group("vllm", "vLLM", ["vllm", "vllm-engine-core", "vllm-budget-iteration", "vllm-blocs-kv"]),
    group("sglang", "SGLang", ["sglang", "sglang-processus", "sglang-radixattention", "sglang-chevauchement"]),
    group("dynamo", "NVIDIA Dynamo", ["nvidia-dynamo", "dynamo-kubernetes-crd", "dynamo-routage-kv", "dynamo-transfert-kv", "dynamo-memoire-stockage", "dynamo-protocoles-reseau", "dynamo-planificateur"]),
    group("ibm-cloud", "IBM Cloud et Container Registry", [
      "ibm-cloud-containers",
      "ibm-cloud-container-registry",
      "icr-namespace",
      "icr-iam",
      "icr-image-pull",
    ]),
    group("cluster", "Ressources du cluster", [
      "kubernetes",
      "openshift",
      "noeud-gpu",
      "pod",
      "volume-persistant",
      "service-kubernetes",
      "route-openshift",
    ]),
    group("deployer", "Déploiement et GitOps", [
      "kserve",
      "ressource-kserve",
      "llm-d",
      "openshift-noyaux-gpu",
      "argocd",
      "reconciliation",
      "synchro-argo",
    ]),
    group("sonder", "Sondes du service", ["sonde-demarrage", "sonde-readiness", "sonde-liveness"]),
  ],
  mesure: [
    group("protocole", "Charge et protocole", [
      "charge-travail",
      "isl-osl",
      "charge-offerte",
      "froid-chaud",
      "provenance",
    ]),
    group("temps", "Latence d’une requête", ["file-attente", "ttft", "itl", "tpot", "e2el", "percentiles"]),
    group("service", "Débit, objectifs et qualité", ["debit", "slo", "goodput", "qualite"]),
  ],
  modeles: [
    group("kimi", "Moonshot AI · Kimi", ["modele-kimi-k3", "modele-kimi-k3-1-pro"]),
    group("glm", "Z.ai · GLM", ["modele-glm-5-3", "modele-glm-5-3-flash"]),
    group("deepseek", "DeepSeek", ["modele-deepseek-v4-flash-0731", "modele-deepseek-v4-1-flash-1017"]),
    group("qwen", "Alibaba · Qwen", ["modele-qwen3-8-27b", "modele-qwen3-8-flash-next", "modele-qwen4-35b-a3b"]),
    group("gemma", "Google · Gemma", ["modele-gemma-4-31b-it"]),
    group("mistral", "Mistral AI", ["modele-mistral-small-4", "modele-mistral-medium-3-5", "modele-mistral-large-4"]),
    group("muse", "Meta · Muse", ["modele-muse-glimmer-30b"]),
    group("inkling", "Thinking Machines · Inkling", ["modele-inkling-2-mini"]),
    group("openai", "OpenAI", ["modele-gpt-oss-120b"]),
    group("nemotron", "NVIDIA · Nemotron", ["modele-nemotron-3-super-120b-a12b", "modele-nemotron-3-ultra-550b-a55b"]),
  ],
}

export const paperTopics: NavigationGroup[] = [
  group("auto-supervision", "Préentraînement visuel", ["article-mae", "article-dinov2", "article-dinov3"]),
  group("memoire-lexicale", "Mémoires lexicales", ["article-engram"]),
  group("attention", "Transformers et attention", [
    "lecture-transformer",
    "lecture-bert",
    "papier-gqa",
    "article-deepseek-v2-mla",
    "article-mamba-2-ssd",
    "papier-kimi-linear",
  ]),
  group("apprentissage", "Adaptation et objectifs", ["lecture-lora", "lecture-mtp"]),
  group("harnais", "Harnais et agents", ["article-freehand"]),
  group("recherche", "Recherche documentaire", ["lecture-rag"]),
  group("vision", "Vision et détection", ["papier-detr", "papier-edgecrafter", "papier-gtr"]),
  group("service", "Cache KV, ordonnancement et désagrégation", [
    "article-pagedattention",
    "article-vattention",
    "article-sglang",
    "article-sarathi-serve",
    "article-distserve",
    "article-mooncake",
    "article-flashinfer",
  ]),
  group("speculation", "Décodage spéculatif", [
    "article-speculative-decoding",
    "article-eagle",
    "article-dflash",
    "article-dspark",
  ]),
  group("gpu", "Noyaux et précision GPU", [
    "papier-flashattention",
    "article-flashattention-3",
    "article-flashattention-4",
    "article-nsa",
    "papier-formats-fp8",
  ]),
]

/** Every route has one editorial home; journey steps and related readings are separate references. */
export function validateNavigationTaxonomy(): string[] {
  const issues: string[] = []
  function compare(owner: string, groups: NavigationGroup[], expected: string[]) {
    const wanted = new Set(expected)
    const seen = new Set<string>()
    const groupIds = new Set<string>()
    for (const entry of groups) {
      if (groupIds.has(entry.id) || !entry.ids.length) issues.push(owner + " / groupe invalide : " + entry.id)
      groupIds.add(entry.id)
      for (const id of entry.ids) {
        if (seen.has(id)) issues.push(owner + " / doublon : " + id)
        if (!wanted.has(id)) issues.push(owner + " / référence inconnue : " + id)
        seen.add(id)
      }
    }
    for (const id of wanted) if (!seen.has(id)) issues.push(owner + " / entrée absente : " + id)
  }
  for (const chapter of chapters) {
    compare(
      chapter.id,
      chapterNotionGroups[chapter.id],
      lessons.filter((item) => item.chapter === chapter.id).map((item) => item.id),
    )
  }
  compare(
    "articles",
    paperTopics,
    papers.map((item) => item.id),
  )
  return issues
}
