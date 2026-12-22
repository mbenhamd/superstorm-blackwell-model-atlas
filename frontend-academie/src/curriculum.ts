import type { Chapter, Citation, Lesson, Paper } from "./types"
import * as vision from "./content/vision"
import * as langage from "./content/langage"
import * as architecture from "./content/architecture"
import * as inference from "./content/inference"
import * as materiel from "./content/materiel"
import * as plateforme from "./content/plateforme"
import { lessons as ibmCloudLessons } from "./content/ibm-cloud"
import { lessons as thesisVision } from "./content/these-vision"
import { lessons as thesisMethods } from "./content/these-mesure"
import { lessons as thesisFederated } from "./content/these-federe"
import { lessons as thesisProtection } from "./content/these-protection"
import { lesson as attenuation } from "./content/these-attenuation"
import passages from "./content/these-passages.json"
import { runtimeModules } from "./content/runtime-curriculum"
import { paper as engramPaper } from "./readings/engram"
import { paper as freehandPaper } from "./readings/freehand"
import { papers as selfSupervisedPapers } from "./readings/self-supervised"
import { papers as kernelKvPapers } from "./readings/kernels-kv"

export const chapters: { id: Chapter; title: string; description: string }[] = [
  {
    id: "fondamentaux",
    title: "Fondamentaux",
    description: "Lire les dimensions, les opérations et les valeurs d’un calcul neuronal.",
  },
  {
    id: "vision",
    title: "Vision",
    description: "Suivre les pixels dans le backbone, la pyramide et le décodeur d’objets.",
  },
  {
    id: "langage",
    title: "Langage",
    description: "Du texte aux identifiants, aux représentations et au contexte du modèle.",
  },
  {
    id: "architecture",
    title: "Architecture",
    description: "Décomposer l’attention, les experts et l’état qui circule entre les blocs.",
  },
  {
    id: "apprentissage",
    title: "Apprentissage",
    description: "Comprendre le signal qui modifie les poids, de la perte à la distillation.",
  },
  {
    id: "generation",
    title: "Génération",
    description: "Produire une réponse, renseigner son contexte et appeler des outils.",
  },
  {
    id: "inference",
    title: "Inférence",
    description: "Suivre les tokens, leur état et les décisions de l’ordonnanceur.",
  },
  {
    id: "materiel",
    title: "Matériel et précision",
    description: "Relier formats, mémoire, calcul et communications sur les GPU.",
  },
  {
    id: "plateforme",
    title: "Logiciels et plateforme",
    description: "Situer chaque logiciel dans le déploiement et le traitement d’une requête.",
  },
  {
    id: "mesure",
    title: "Mesure",
    description: "Interpréter latence, débit, charge et qualité à partir d’un protocole précis.",
  },
  {
    id: "modeles",
    title: "Modèles de l’atlas",
    description: "Suivez un token dans chaque modèle de l’atlas. Le schéma montre les opérations qui lisent ou conservent une information. La carte des couches indique où elles interviennent dans le réseau.",
  },
  {
    id: "these",
    title: "Notions du manuscrit",
    description: "Relire la thèse à partir de quatre questions. Que prédit chaque sortie ? Comment choisir et comparer les modèles ? Que partagent les clients fédérés ? Quelle propriété de protection a été évaluée ? Chaque fiche indique le passage à retrouver dans le PDF du 12 novembre 2026.",
  },
]
const modules = [langage, vision, architecture, inference, materiel, plateforme]
export const manuscriptSource = "ACA-THESE-MANUSCRIT"
const manuscriptPassages: Record<string, { file: string; heading: string; page: number }> = passages
const allLessons = [...modules.flatMap((domain) => domain.lessons), ...runtimeModules.flatMap(domain => domain.lessons), ...ibmCloudLessons,
  ...thesisVision, attenuation, ...thesisMethods, ...thesisFederated, ...thesisProtection]
export const lessons: Lesson[] = allLessons.map(lesson => {
  const passage = manuscriptPassages[lesson.id]
  if (!passage) return lesson
  const citation: Citation = { id: manuscriptSource, page: passage.page, at: passage.heading + " · `" + passage.file + "`" }
  return { ...lesson, sources: [...lesson.sources, citation] }
})
export const papers: Paper[] = [...modules.flatMap((domain) => domain.papers), engramPaper, freehandPaper, ...selfSupervisedPapers, ...kernelKvPapers]

export const journeys = [
  {
    id: "preentrainement-visuel",
    title: "Apprendre à reconnaître une image sans étiquettes",
    description: "Que doit prédire le modèle quand personne n’a annoté l’image ? Suivre les pixels cachés de MAE, les deux vues de DINOv2 et les relations entre régions de DINOv3.",
    lessons: ["mae", "dinov2", "dinov3"],
  },
  {
    id: "inference-onnx",
    title: "Du graphe ONNX au moteur d’inférence",
    description: "Calculer une sortie sur CPU, puis suivre les mêmes opérations sur un GPU NVIDIA avec CUDA ou TensorRT et sur du matériel Intel avec OpenVINO.",
    lessons: ["onnx-runtime", "tensorrt-cuda", "onnx-intel"],
  },
  {
    id: "image-objet",
    title: "De l’image à l’objet",
    description: "Suivre un pixel, puis un token visuel, jusqu’aux requêtes qui localisent les objets.",
    lessons: [
      "pixel",
      "convolution",
      "stride",
      "champ-recepteur",
      "token-visuel",
      "backbone",
      "pyramide",
      "requete-objet",
      "appariement-hongrois",
      "ecdet",
      "gtr",
    ],
  },
  {
    id: "texte-token",
    title: "Du texte au prochain token",
    description:
      "Ouvrir une requête de génération et suivre les données jusqu’au premier token, puis au suivant.",
    lessons: [
      "tokeniseur",
      "embedding",
      "attention-causale",
      "logits",
      "prefill",
      "echantillonnage",
      "cache-kv",
      "decode",
      "decodage-speculatif",
      "ttft",
      "itl",
    ],
  },
  {
    id: "git-service",
    title: "Du commit au service",
    description:
      "Suivre une révision dans Argo CD et KServe, puis une requête jusqu’au moteur sur OpenShift.",
    lessons: [
      "revision-modele",
      "digest-image",
      "argocd",
      "reconciliation",
      "kserve",
      "openshift",
      "pod",
      "service-kubernetes",
      "vllm",
      "sglang",
    ],
  },
  {
    id: "icr-openshift",
    title: "Du registre IBM au pod OpenShift",
    description: "Suivre la publication d’une image, les droits de téléchargement et le démarrage du moteur sur un worker.",
    lessons: ["ibm-cloud-containers", "ibm-cloud-container-registry", "icr-namespace", "digest-image", "icr-iam", "icr-image-pull", "sonde-readiness"],
  },
  {
    id: "moteurs-et-dynamo",
    title: "Servir une requête avec vLLM, SGLang et Dynamo",
    description: "Suivre un prompt jusqu’au premier token. Comparer les moteurs, retrouver un préfixe, choisir un worker et calculer ce qu’il faut transférer.",
    lessons: ["requete-jusqu-au-gpu", "vllm-engine-core", "vllm-budget-iteration", "vllm-blocs-kv",
      "sglang-processus", "sglang-radixattention", "sglang-chevauchement", "nvidia-dynamo",
      "dynamo-kubernetes-crd", "dynamo-routage-kv", "dynamo-transfert-kv",
      "dynamo-memoire-stockage", "dynamo-protocoles-reseau", "dynamo-planificateur"],
  },
  {
    id: "du-modele-au-kernel",
    title: "D’un opérateur du modèle à sa trace GPU",
    description: "Suivre les données d’une couche dans les blocs CUDA, calculer les octets d’une fusion, planifier un lot dans FlashInfer et lire la trace du noyau effectivement exécuté.",
    lessons: ["noyau-gpu", "hierarchie-cuda", "gemm", "gemm-quantifie", "fusion-noyaux",
      "compilation-pytorch-triton", "backend-attention", "flashinfer", "cuda-graph", "profilage-gpu"],
  },
  {
    id: "ingenierie-noyaux-cuda-rocm",
    title: "Ingénierie des noyaux GPU : NVIDIA Blackwell et AMD ROCm",
    description: "Comparer SM103 et CDNA4 (gfx950), éliminer les conflits de banques et le spilling, maîtriser TMA/LDS, FlashInfer, AITER/CUTLASS, GEMM, MLA, NSA, MoE, megakernels et profilage ncu/rocprof.",
    lessons: [
      "architecture-sm-cu",
      "warp-vs-wavefront",
      "memoire-partagee-lds",
      "registres-occupation-spill",
      "transferts-asynchrones-tma",
      "chaine-compilation-ptx-amdgcn",
      "pile-rocm-hip-aiter-ck",
      "gemm-specialisation-warps",
      "flashinfer",
      "attention-decode-splitkv-mla",
      "attention-eparse-materielle",
      "noyaux-moe-groupes",
      "megakernels-noyaux-persistants",
      "noyaux-ssm-etat-recurrent",
      "noyaux-collectifs-chevauchement",
      "profilage-nsight-rocprof",
    ],
  },
  {
    id: "architectures-kv-et-service-distribue",
    title: "Cache KV, architectures hybrides et service OpenShift / KServe / llm-d",
    description: "Relier compression MLA et états Mamba-2/GDN aux formats FlashInfer BSR, vAttention, NSA, aux collectives RDMA et au déploiement KServe + llm-d sur OpenShift.",
    lessons: [
      "taille-cache-kv",
      "mla",
      "flashinfer",
      "attention-decode-splitkv-mla",
      "attention-eparse-materielle",
      "noyaux-ssm-etat-recurrent",
      "cache-pagine",
      "vattention-memoire-virtuelle",
      "desagregation-pd",
      "rdma-gpudirect",
      "noyaux-collectifs-chevauchement",
      "llm-d",
      "openshift-noyaux-gpu",
      "kserve",
    ],
  },
]
