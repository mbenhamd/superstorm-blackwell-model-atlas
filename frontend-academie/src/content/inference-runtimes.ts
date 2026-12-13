import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"
import type { Citation, Lesson, Purpose } from "../types"
import { cpuProfilePython, graphExamplePython, intelPluginPython } from "./onnx-example"

const cite = (id: string, at: string): Citation => ({ id, at })
const ep = cite(
  "ACA-ORT-EP",
  "ONNX Runtime · Execution Providers, GetCapability et partitionnement des sous-graphes",
)
const trtEp = cite(
  "ACA-ORT-TRT",
  "ONNX Runtime · TensorRT Execution Provider, partitionnement et CUDAExecutionProvider de repli",
)
const cuda = cite(
  "ACA-ORT-CUDA",
  "ONNX Runtime · CUDA Execution Provider, configuration et mémoire des entrées/sorties",
)
const openvino = cite(
  "ACA-ORT-OPENVINO",
  "ONNX Runtime · OpenVINO Execution Provider, CPU/GPU/NPU et configuration",
)
const profile = cite("ACA-ORT-PROFILE", "ONNX Runtime · Performance Diagnosis et profilage des opérateurs")
const io = cite("ACA-ORT-IO", "ONNX Runtime · I/O Binding, placement des entrées et sorties")
const engine = cite(
  "ACA-TRT-ENGINE",
  "NVIDIA TensorRT · How TensorRT Works, builder, engine et execution context",
)
const shapes = cite("ACA-TRT-SHAPES", "NVIDIA TensorRT · Working with Dynamic Shapes, profils min/opt/max")
const onnx = cite("ACA-ONNX-IR", "ONNX · IR specification, modèle, graphe, opérateurs et opset")
const plugin = cite(
  "ACA-ORT-OPENVINO-PLUGIN",
  "Intel · Guide du plugin v1.8.1, enregistrement de la bibliothèque, liste des périphériques et sélection dans la session",
)
const auto = cite("ACA-OPENVINO-AUTO", "OpenVINO 2026 · Priorités par défaut, repli au démarrage et propriété execution_devices")
const devices = cite("ACA-OPENVINO-DEVICES", "OpenVINO · Device selection et AUTO pour CPU, GPU et NPU")

const graph: Visual = {
  kind: "graph",
  title: "Le petit graphe que les fournisseurs doivent répartir",
  nodes: [
    { id: "x", label: "X[B,2]", column: 0, row: 1 },
    { id: "mm", label: "MatMul\nW[2,2]", column: 1, row: 0, tone: "green" },
    { id: "add", label: "Add\nbias[2]", column: 2, row: 0, tone: "amber" },
    { id: "relu", label: "Relu\nY[B,2]", column: 3, row: 1, tone: "accent" },
  ],
  edges: [
    { from: "x", to: "mm", label: "X" },
    { from: "mm", to: "add" },
    { from: "add", to: "relu" },
  ],
}
const providers: Visual = {
  kind: "matrix",
    title: "Trois hypothèses de placement du même graphe",
  columns: ["MatMul", "Add", "Relu"],
  rows: [
    {
      label: "CUDA EP",
      cells: [
        { text: "CUDA", tone: "green" },
        { text: "CUDA", tone: "green" },
        { text: "CUDA", tone: "green" },
      ],
    },
    {
      label: "TensorRT + repli CPU · hypothèse",
      cells: [
        { text: "TensorRT", tone: "accent" },
        { text: "CPU", tone: "amber" },
        { text: "TensorRT", tone: "accent" },
      ],
    },
    {
      label: "OpenVINO sur GPU · hypothèse",
      cells: [
        { text: "GPU", tone: "green" },
        { text: "GPU", tone: "green" },
        { text: "GPU", tone: "green" },
      ],
    },
  ],
}
const cudaPlacement: Visual = {
  kind: "matrix",
  title: "Une région CUDA continue",
  columns: ["MatMul", "Add", "Relu"],
  rows: [{ label: "CUDA EP", cells: [
    { text: "CUDA", tone: "green" },
    { text: "CUDA", tone: "green" },
    { text: "CUDA", tone: "green" },
  ] }],
}
const mixedPlacement: Visual = {
  kind: "matrix",
  title: "Deux frontières de mémoire dans l’hypothèse",
  columns: ["MatMul", "Add", "Relu"],
  rows: [{ label: "GPU → CPU → GPU", cells: [
    { text: "TensorRT", tone: "accent" },
    { text: "CPU", tone: "amber" },
    { text: "TensorRT", tone: "accent" },
  ] }],
}

export const lessons: Lesson[] = [
  {
    id: "onnx-runtime",
    chapter: "plateforme",
    title: "ONNX Runtime · un graphe, plusieurs fournisseurs",
    question: "Qui exécute réellement chaque nœud du modèle ONNX ?",
    definition:
      "ONNX est un format de modèle. Ses nœuds décrivent des opérations et ses arêtes transportent des tableaux numériques, les tenseurs. Pour chaque domaine importé, l’opset fixe le jeu de définitions d’opérateurs dont dépend le modèle. À l’ouverture du fichier, ONNX Runtime interroge les fournisseurs d’exécution (Execution Providers, ou EP) dans l’ordre choisi. Chaque fournisseur peut prendre en charge une région du graphe. Si deux régions utilisent des mémoires distinctes, leur tenseur commun doit être accessible des deux côtés.",
    steps: [
      {
        label: "Décrire",
        detail:
          "Le fichier contient les entrées, sorties, nœuds, initialiseurs et versions d’opset. Vérifier la forme, le type et les noms avant d’attribuer un problème au matériel. Une incompatibilité de domaine ou d’opset peut arrêter la session avant le premier calcul.",
      },
      {
        label: "Proposer",
        detail:
          "GetCapability permet à l’EP de proposer les nœuds ou sous-graphes qu’il peut exécuter. Le fournisseur ne promet donc pas qu’un opérateur portant un nom connu sera accepté dans toutes ses formes, types ou attributs.",
      },
      {
        label: "Partitionner",
        detail:
          "ONNX Runtime conserve les régions acceptées et affecte le reste selon l’ordre des fournisseurs et la politique de repli. Deux nœuds séparés par un opérateur non pris en charge peuvent créer deux transferts de tenseur.",
      },
      {
        label: "Lier la mémoire",
        detail:
          "Avec I/O Binding, on place explicitement les entrées et sorties sur le périphérique choisi. Sans liaison adaptée, une copie implicite peut devenir le coût dominant d’un petit modèle.",
      },
      {
        label: "Mesurer",
        detail:
          "Séparer création de session, éventuelle compilation, échauffement et appels stables. La trace ORT indique quel fournisseur a exécuté un nœud ou une région fusionnée. Pour chronométrer de bout en bout, attendre la disponibilité de Y et utiliser les mêmes formes, précision, entrées et sorties. Une trace du GPU permet ensuite de distinguer noyaux et copies.",
      },
    ],
    example:
      "Avec X = [2, −1], W = [[1, 2], [−1, 1]] et b = [−4, 1], MatMul donne [3, 3], Add donne [−1, 4] puis Relu donne Y = [0, 4]. Pour B = 4, les poids et le biais restent partagés entre les quatre lignes. Une frontière CPU/GPU peut préserver ces valeurs tout en ajoutant un transfert.",
    caveat:
      "Le schéma représente trois opérateurs ONNX. Le journal d’exécution peut en montrer un seul après fusion. Sur le CPU du Mac de vérification, FusedGemm remplace MatMul, Add et Relu lorsque les optimisations sont activées. Les deux exécutions donnent la même sortie. La rubrique « Lire la trace CPU » permet de refaire cette comparaison.",
    aliases: [
      "ONNX Runtime",
      "ORT",
      "Execution Provider",
      "EP",
      "GetCapability",
      "graph partitioning",
      "I/O Binding",
    ],
    related: ["tensorrt-cuda", "onnx-intel", "dinov3", "profilage-gpu"],
    sources: [onnx, ep, io, profile],
  },
  {
    id: "tensorrt-cuda",
    chapter: "plateforme",
    title: "TensorRT et CUDA · construire puis exécuter",
    question: "Pourquoi un moteur TensorRT n’est-il pas simplement le fichier ONNX accéléré ?",
    definition:
      "CUDA est la plateforme de calcul des GPU NVIDIA. ONNX Runtime peut utiliser les noyaux de son fournisseur CUDA ou confier des régions compatibles à TensorRT. TensorRT essaie des implémentations, peut fusionner des opérations et enregistre ses choix dans un plan. On peut aussi charger ce plan avec TensorRT directement. Un ordinateur équipé d’un CPU Intel et d’un GPU NVIDIA peut ainsi exécuter le plan sur le GPU NVIDIA.",
    steps: [
      {
        label: "Lire le réseau ONNX",
        detail:
          "Le parser lit le modèle ONNX et construit une représentation TensorRT. Une erreur de version d’opset, d’attribut ou d’opérateur se traite à cette étape, avant de chercher une optimisation de noyau.",
        lesson: "onnx-runtime",
      },
      {
        label: "Déclarer les formes",
        detail:
          "Une dimension dynamique demande au moins un profil min/opt/max. Le point opt est celui autour duquel l’auto-tuner choisit ses noyaux. Une requête en dehors de la plage est invalide pour ce profil.",
      },
      {
        label: "Choisir la tactique",
        detail:
          "Le builder compare des implémentations sur le matériel cible et fixe les ressources dans le moteur. Cette construction peut être longue et doit être distinguée de l’inférence stable.",
      },
      {
        label: "Réutiliser le plan",
        detail:
          "Le cache de moteurs de l’EP TensorRT conserve un moteur sérialisé pour une région. Son intérêt se mesure au démarrage suivant. Le cache de chronométrage mémorise plutôt les mesures de tactiques qui aident une construction ultérieure. Après un changement de modèle, de profils, de versions ou de GPU, vérifier les conditions de réutilisation.",
      },
      {
        label: "Créer le contexte",
        detail:
          "Le moteur conserve le réseau compilé. Le contexte d’exécution porte les dimensions utilisées par un appel et ses mémoires de travail. Une fois le profil et les adresses des tenseurs renseignés, le contexte lance le calcul sur un flux CUDA.",
      },
      {
        label: "Attribuer les nœuds restants",
        detail:
          "Quand un opérateur ou une forme n’est pas pris en charge, ORT peut donner le sous-graphe restant à CUDA EP si celui-ci est enregistré. Il faut observer cette partition au lieu d’inférer que tout le réseau est TensorRT.",
        lesson: "onnx-runtime",
      },
    ],
    example:
      "Un profil de batch B ∈ [1, 8] avec opt B = 4 autorise plusieurs tailles. Une entrée B = 9 est hors profil. Le plan natif ayant ce seul profil doit être remplacé pour traiter cette requête. Dans ORT, le fournisseur TensorRT peut construire ou réutiliser un moteur en fonction de ses options et des formes observées.",
    caveat:
      "Un engine sérialisé est lié aux contraintes de la version TensorRT, du GPU et des plugins employés. Le guide de l’atlas ne présente aucun temps TensorRT mesuré.",
    aliases: [
      "TensorRT",
      "TensorRT EP",
      "CUDA EP",
      "engine",
      "builder",
      "execution context",
      "profil d’optimisation",
    ],
    related: ["onnx-runtime", "onnx-intel"],
    sources: [engine, shapes, trtEp, cuda],
  },
  {
    id: "onnx-intel",
    chapter: "plateforme",
    title: "ONNX Runtime sur Intel · CPU, GPU ou NPU",
    question: "Que signifie choisir OpenVINO quand le graphe peut changer de périphérique ?",
    definition:
      "L’OpenVINO Execution Provider relie ONNX Runtime aux périphériques Intel. Sur un processeur Intel, le fournisseur CPU standard d’ORT peut déjà calculer le résultat. OpenVINO offre un second chemin logiciel vers le CPU et permet aussi de viser un GPU ou un NPU Intel pris en charge. Deux décisions interviennent. ORT attribue des régions du graphe aux fournisseurs. Pour une région confiée à OpenVINO en mode AUTO, OpenVINO choisit sur quel périphérique disponible exécuter une requête.",
    steps: [
      {
        label: "Calculer la référence CPU",
        detail:
          "Exécuter le graphe sur CPU fournit une référence de forme et de valeurs. Conserver les mêmes entrées, types et nombre d’appels pour comparer les chemins.",
        lesson: "onnx-runtime",
      },
      {
        label: "Sélectionner le périphérique",
        detail:
          "Le plugin OpenVINO énumère les périphériques que le pilote lui expose. Sélectionner l’objet correspondant au CPU, au GPU ou au NPU, puis l’ajouter aux options de session. Avec ce plugin, l’ancienne option device_type du fournisseur intégré est ignorée.",
      },
      {
        label: "Vérifier les opérateurs",
        detail:
          "Un opérateur peut être pris en charge dans une forme et refusé dans une autre. ORT peut alors attribuer la région restante à son fournisseur CPU. Sur NPU, la compilation peut aussi exiger des dimensions bornées ou fixes.",
      },
      {
        label: "Lier les données",
        detail:
          "Pour un GPU Intel, garder les entrées et sorties au bon endroit évite de ramener chaque tenseur par le CPU. Mesurer avec et sans I/O Binding rend cette hypothèse testable.",
      },
      {
        label: "Comparer les valeurs",
        detail:
          "Comparer les sorties avec une tolérance documentée. Une différence de précision n’est pas une preuve de vitesse, et une valeur identique n’est pas une mesure de coût.",
      },
    ],
    example:
      "Avec AUTO:GPU,CPU, une première requête peut partir sur le CPU pendant la compilation pour le GPU, puis les suivantes sur le GPU. Dans OpenVINO 2026, le NPU est exclu des priorités par défaut. Pour le rendre candidat, il faut le déclarer explicitement et disposer d’un pilote et d’un modèle compatibles.",
    caveat:
      "Les noms de périphériques, pilotes, versions d’OpenVINO et politiques de repli sont des paramètres d’exécution. Relever les fournisseurs réellement chargés et les nœuds attribués avant toute comparaison.",
    aliases: ["OpenVINO EP", "Intel", "CPU", "GPU", "NPU", "AUTO", "oneDNN"],
    related: ["onnx-runtime", "tensorrt-cuda"],
    sources: [plugin, openvino, auto, devices, ep, io, profile],
  },
]

export const purposes: Record<string, Purpose> = {
  "onnx-runtime": {
    why: "Un fichier ONNX conserve les opérations et les poids appris. Par exemple, le même fichier peut servir de référence sur CPU avant de tester le calcul sur un GPU NVIDIA ou un accélérateur Intel. Lire ces frontières explique les copies et les opérateurs réellement exécutés.",
    use: "Commencer par vérifier le graphe et les fournisseurs de la session, puis profiler les sous-graphes et les transferts.",
    source: ep.id,
  },
  "tensorrt-cuda": {
    why: "TensorRT spécialise un engine à un matériel et à des profils de forme. Distinguer build, contexte et exécution évite d’attribuer le temps de construction à la latence.",
    use: "Comparer une forme min, opt et max dans un profil enregistré, puis contrôler le repli CUDA.",
    source: engine.id,
  },
  "onnx-intel": {
    why: "OpenVINO expose plusieurs cibles Intel sous le même fournisseur. Le nom AUTO décrit une politique de sélection, pas un périphérique garanti.",
    use: "Établir une référence CPU, choisir explicitement un périphérique, puis vérifier placement et valeurs.",
    source: openvino.id,
  },
}

export const guides: Record<string, VisualGuide> = {
  "onnx-runtime": {
    title: "Lire les frontières d’un graphe ONNX",
    source: ep,
    steps: [
      {
        label: "Le graphe",
        visual: graph,
        explanation:
          "Les boîtes sont des nœuds et les flèches des tenseurs. La forme accompagne la donnée afin de distinguer le contrat ONNX du périphérique qui l’exécutera.",
      },
      {
        label: "Les fournisseurs",
        visual: providers,
        explanation:
          "La matrice montre des affectations plausibles à titre pédagogique. Les deux lignes marquées « hypothèse » ne prédisent pas la partition d’une installation. Le placement de Add sur CPU est imposé dans la deuxième ligne pour faire apparaître les transferts. Une trace de la session renseigne sur les régions effectivement exécutées.",
      },
    ],
  },
  "tensorrt-cuda": {
    title: "De la forme au moteur TensorRT",
    source: shapes,
    steps: [
      {
        label: "Profil min/opt/max",
        visual: {
          kind: "matrix",
          title: "Une plage de batch autorisée",
          columns: ["MIN", "OPT", "MAX"],
          rows: [
            { label: "entrée X", cells: ["1×2", { text: "4×2", tone: "green" }, "8×2"] },
            { label: "rôle", cells: ["borne", { text: "auto-tuning", tone: "accent" }, "borne"] },
          ],
        },
        explanation:
          "Le point OPT guide le choix de noyau. Il ne rend pas les tailles voisines identiques en coût et il ne valide pas une taille hors bornes.",
      },
      {
        label: "Cycle de vie",
        visual: {
          kind: "timeline",
          title: "Construire, charger, mesurer",
          unit: "temps",
          end: 100,
          lanes: [
            { label: "builder", spans: [{ start: 0, end: 45, label: "build", tone: "amber" }] },
            {
              label: "runtime",
              spans: [
                { start: 45, end: 62, label: "load", tone: "muted" },
                { start: 62, end: 72, label: "warmup", tone: "accent" },
                { start: 72, end: 100, label: "stable", tone: "green" },
              ],
            },
          ],
        },
        explanation:
          "La longueur n’est pas une mesure et les proportions sont symboliques. Elle impose cependant de séparer les phases avant de calculer une médiane de latence.",
      },
    ],
  },
  "onnx-intel": {
    title: "Suivre une entrée vers un périphérique Intel",
    source: auto,
    steps: [
      {
        label: "Référence CPU",
        visual: {
          kind: "bars",
          title: "Référence de placement",
          unit: "nœuds",
          max: 3,
          bars: [
            { label: "CPU", value: 3, tone: "muted" },
            { label: "GPU", value: 0 },
            { label: "NPU", value: 0 },
          ],
        },
        explanation:
          "La référence ne dit pas quel chemin sera plus rapide. Elle fixe surtout les valeurs et la forme à comparer.",
      },
      {
        label: "AUTO",
        visual: {
          kind: "matrix",
          title: "Politique de sélection, résultat à vérifier",
          columns: ["CPU", "GPU", "NPU"],
          rows: [
            { label: "AUTO par défaut", cells: ["candidat", "si disponible", "exclu"] },
            { label: "AUTO:GPU,CPU", cells: ["candidat", "candidat", "exclu"] },
            { label: "AUTO:GPU,NPU", cells: ["hors liste", "candidat", "si compatible"] },
          ],
        },
        explanation:
          "La table décrit les candidats que la politique peut sélectionner sur une machine équipée et compatible. Un CPU auxiliaire peut aussi servir au démarrage si le repli est activé. Le plugin ORT v1.8.1 expose AUTO sous le nom OpenVINOExecutionProvider.AUTO.",
      },
    ],
  },
}

const baseCase = (
  title: string,
  setup: string,
  states: CaseStudy["states"],
  source: Citation,
): CaseStudy => ({
  simple: "Manipuler la variante pour relier placement, forme et coût de transfert.",
  real: {
    title: "Ce que la documentation permet d’affirmer",
    detail:
      "Les mécanismes sont documentés par les sources citées. Les affectations de cet atelier sont des hypothèses. Les traces CPU reproduites dans la fiche ONNX Runtime sont identifiées avec leur plateforme et leur version.",
    source,
  },
  title,
  setup,
  states,
  insight:
    "Une sortie correcte ne suffit pas à identifier le chemin matériel. Lire la partition, la forme et les copies dans la même observation.",
  challenge: {
    question: "Que vérifier avant de conclure qu’un EP accélère le modèle ?",
    answer:
      "Le fournisseur chargé, les nœuds affectés, la forme, la précision, les copies, le warmup et la fenêtre stable de mesure.",
  },
  source,
})

export const cases: Record<string, CaseStudy> = {
  "onnx-runtime": {
    ...baseCase(
      "Quel fournisseur reçoit Add ?",
      "Dans le graphe MatMul → Add → Relu, choisir une ligne de la matrice puis regarder les frontières.",
      [
        {
          label: "CUDA",
          visual: cudaPlacement,
          operation: "Dans cette hypothèse, les trois opérateurs sont attribués au fournisseur CUDA.",
          result: "Une seule chaîne limite les copies logiques.",
        },
        {
          label: "TensorRT",
          visual: mixedPlacement,
          operation: "On suppose que MatMul et Relu sont sur le GPU NVIDIA et que Add est placé sur CPU pour cet exercice.",
          result: "Le résultat de MatMul va au CPU. Celui de Add revient au GPU pour Relu. Les deux transferts intermédiaires portent chacun sur B × 2 valeurs FP32.",
        },
      ],
      ep,
    ),
    code: {
      title: "Créer et tester projection.onnx",
      language: "Python 3 · onnx · onnxruntime · NumPy",
      snippet: graphExamplePython,
      expected: "[[0.0, 4.0]]",
      why: "Le script construit le graphe X[B,2] → MatMul → Add → Relu, le vérifie avec onnx.checker, puis calcule la sortie sur CPU. Le résultat a été testé sur un Mac à processeur Apple avec Python 3.12.13, onnx 1.23.2, onnxruntime 1.32.0 et NumPy 2.5.5. Cela ne constitue pas un résultat Intel ou NVIDIA.",
      source: onnx,
    },
    terminal: {
      navTitle: "Lire la trace CPU",
      title: "Comparer les nœuds avant et après fusion",
      language: "Python 3 · onnxruntime",
      snippet: cpuProfilePython,
      expected:
        "ORT_DISABLE_ALL\nMatMul CPUExecutionProvider\nAdd CPUExecutionProvider\nRelu CPUExecutionProvider\nORT_ENABLE_ALL\nFusedGemm CPUExecutionProvider",
      why: "Cette expérience a été exécutée sur le CPU d’un Mac à processeur Apple avec ORT 1.32.0. Elle montre une fusion CPU documentée par le profilage local, sans extrapolation vers CUDA, TensorRT ou Intel.",
      source: profile,
    },
  },
  "tensorrt-cuda": {
    ...baseCase(
      "Une forme hors profil est-elle valide ?",
      "Le profil a pour bornes B = 1 et B = 8, avec opt B = 4.",
      [
        {
          label: "OPT",
          visual: guides["tensorrt-cuda"].steps[0].visual,
          operation: "La forme choisie correspond au point d’optimisation.",
          result: "Elle est dans la plage et sert de repère de build.",
        },
        {
          label: "HORS PLAGE",
          visual: {
            kind: "matrix",
            title: "Requête refusée par le profil",
            columns: ["B", "largeur"],
            rows: [
              { label: "requête", cells: [{ text: "9", tone: "red" }, "2"] },
              { label: "max", cells: ["8", "2"] },
            ],
          },
          operation: "B = 9 dépasse la borne max 8.",
          result:
            "Le moteur natif refuse cette forme. Avec un profil déduit des entrées, l’EP TensorRT d’ORT peut reconstruire un moteur pour élargir la plage. La trace d’une session permet de vérifier le chemin suivi.",
        },
      ],
      shapes,
    ),
    code: {
      title: "Exécuter la projection avec TensorRT depuis ONNX Runtime",
      language: "Python 3 · ONNX Runtime GPU et TensorRT",
      snippet: `import json
import numpy as np
import onnxruntime as ort

ordre = ["TensorrtExecutionProvider", "CUDAExecutionProvider", "CPUExecutionProvider"]
absents = set(ordre) - set(ort.get_available_providers())
if absents:
    raise RuntimeError(f"Fournisseurs manquants : {sorted(absents)}")

options = ort.SessionOptions()
options.enable_profiling = True
profil = {"trt_profile_min_shapes": "x:1x2", "trt_profile_opt_shapes": "x:4x2",
          "trt_profile_max_shapes": "x:8x2"}
fournisseurs = [(ordre[0], profil), *ordre[1:]]
session = ort.InferenceSession("projection.onnx", sess_options=options, providers=fournisseurs)
if session.get_providers()[:2] != ordre[:2]:
    raise RuntimeError("La session n’a pas chargé les fournisseurs NVIDIA demandés.")
x = np.array([[2, -1]], dtype=np.float32)
y = session.run(["y"], {"x": x})[0]
np.testing.assert_allclose(y, [[0, 4]], rtol=1e-4, atol=1e-5)
print(y.tolist())
fournisseurs_observes = set()
with open(session.end_profiling(), encoding="utf-8") as trace:
    for event in json.load(trace):
        args = event.get("args", {})
        if event.get("cat") == "Node" and args.get("provider"):
            fournisseurs_observes.add(args["provider"])
            print(args["op_name"], args["provider"])
if "TensorrtExecutionProvider" not in fournisseurs_observes:
    print("Aucune région TensorRT identifiée dans les événements de nœuds.")`,
      expected:
        "La sortie attendue est [[0.0, 4.0]]. Les lignes suivantes dépendent de la partition effective.",
      why: "Créer d’abord projection.onnx dans la fiche ONNX Runtime. Cet exemple demande un GPU NVIDIA et une distribution d’ORT compatible avec les bibliothèques CUDA, cuDNN et TensorRT installées. L’ordre enregistré donne la priorité à TensorRT. La trace indique ensuite le fournisseur qui a pris chaque région.",
      source: trtEp,
    },
    terminal: {
      navTitle: "Construire le plan natif",
      title: "Compiler pour des lots de une à huit lignes",
      language: "Shell · TensorRT et trtexec",
      snippet:
        "trtexec --onnx=projection.onnx --minShapes=x:1x2 --optShapes=x:4x2 --maxShapes=x:8x2 --saveEngine=projection.plan --skipInference",
      expected: "Si le graphe et le GPU sont pris en charge, le constructeur écrit projection.plan.",
      why: "Le profil autorise B de 1 à 8 et privilégie B = 4 lors du choix des tactiques. L’option --skipInference arrête trtexec après la construction. Le moteur natif se charge ensuite sur une cible compatible.",
      source: shapes,
    },
  },
  "onnx-intel": {
    ...baseCase(
      "AUTO a-t-il choisi le NPU ?",
      "Suivre un scénario de démarrage autorisant le CPU et le GPU. Le NPU reste hors de la liste de cet exemple.",
      [
        {
          label: "Hypothèse",
          visual: guides["onnx-intel"].steps[1].visual,
          operation: "La liste AUTO:GPU,CPU autorise le GPU et le CPU comme candidats.",
          result: "L’éligibilité ne prouve pas l’affectation.",
        },
        {
          label: "Deux requêtes",
          visual: {
            kind: "matrix",
            title: "Exemple fictif avec repli CPU au démarrage",
            columns: ["Requête entière", "État de la cible GPU"],
            rows: [
              { label: "Premier appel", cells: ["CPU", "compilation en cours"] },
              { label: "Appel ultérieur", cells: ["GPU", "modèle prêt"] },
            ],
          },
          operation: "Dans ce scénario, chaque requête traverse le modèle sur le périphérique indiqué.",
          result: "Pour un modèle compilé en mode AUTO, la propriété OpenVINO execution_devices renseigne sur les cibles d’exécution au moment où on la lit. Une ligne ORT qui nomme seulement le fournisseur OpenVINO ne suffit pas à identifier le périphérique.",
        },
      ],
      auto,
    ),
    code: {
      title: "Charger le plugin OpenVINO et comparer les sorties",
      language: "Python · onnxruntime + onnxruntime-ep-openvino",
      snippet: intelPluginPython,
      expected:
        "Sur une installation compatible, le script affiche les cibles disponibles, la sortie attendue [[0.0, 4.0]] et les fournisseurs des événements de nœuds.",
      why: "Sous Windows x64 ou Linux x86-64 compatible, installer onnxruntime et onnxruntime-ep-openvino, puis créer projection.onnx avec le premier exemple. L’exemple demande un GPU Intel énuméré par le plugin et compare sa sortie à la référence numérique. La trace ORT identifie le fournisseur de la région. Pour une sélection automatique, les outils OpenVINO doivent aussi confirmer le périphérique physique.",
      source: plugin,
    },
  },
}
