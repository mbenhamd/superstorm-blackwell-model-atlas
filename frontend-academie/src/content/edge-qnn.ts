import { ask, bars, cell, lanes, matrix, real, ref, state } from "../ateliers/hardware-visuals"
import type { CaseStudy } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"
import type { Lesson, Purpose } from "../types"

const npu = "npu"
const qnn = "qnn"
const partitions = "partitionnement-qnn"

const hexagon = ref("ACA-EDGE-QNN-HEXAGON", "Qualcomm, Snapdragon 8 Gen 2, section Micro tile inferencing. Accélérateurs scalaire, vectoriel et tensoriel et réutilisation des valeurs entre couches.")
const mobilenet = ref("ACA-EDGE-QNN-MOBILENET", "Qualcomm AI Hub Models v0.68.0, MobileNet-v2, appareil répertorié Samsung Galaxy S24, profils W8A8 jp1oz1175 (QNN DLC) et jprx3drkp (ONNX).")
const sdk = ref("ACA-EDGE-QNN-SDK", "Qualcomm AI Engine Direct SDK, API de bas niveau, accélérateurs Kryo, Adreno et Hexagon et définition du HTP.")
const release = ref("ACA-EDGE-QNN-RELEASE", "QNN EP v2.8.0, publication du 12 novembre 2026. Versions d’ONNX Runtime et de QAIRT associées au module.")
const ep = ref("ACA-EDGE-QNN-EP", "QNN EP v2.8.0. Configuration Options, Model requirements, exécution Python sur Windows ARM64, cache de contexte, mode multi-SoC et traces.")
const context = ref("ACA-EDGE-QNN-CONTEXT", "Qualcomm AI Hub Workbench, FAQ sur les formats AI Engine Direct, les hypothèses du compilateur Hexagon et les cibles matérielles.")
const qdq = ref("ACA-EDGE-QNN-QDQ", "ONNX v1.23.2, définitions de QuantizeLinear et DequantizeLinear à l’opset 13. Arrondi au pair, saturation UINT8 et reconstruction.")
const matmul = ref("ACA-EDGE-QNN-MATMUL", "QNN EP v2.8.0, matmul_test.cc. RunNarrowingOutputTest et MatMulOp_QDQ_U16ActivationU8Output_StaticWeight. Limite ARM64 de MatMulOp_QDQ.")
const pythonSession = ref("ACA-EDGE-QNN-PY-SESSION", "ONNX Runtime v1.29.0, InferenceSession et enable_fallback. Comportement de la couche Python lors de la création et de l’exécution.")
const placement = ref("ACA-EDGE-QNN-PLACEMENT", "QNN EP v2.8.0, QnnEp::GetSupportedNodes et GetCapabilityImpl. Validation des groupes, CreateSupportedPartitionNodeGroups et déclaration des partitions.")
const pool = ref("ACA-EDGE-QNN-POOL", "QNN EP v2.8.0, PoolOpBuilder::IsOpSupported, contrôles du rang, du nombre de sorties et de chaque dilation.")
const onnxPool = ref("ACA-EDGE-QNN-ONNX-POOL", "ONNX v1.23.2, test export_maxpool_2d_dilations. Entrée 1 × 1 × 4 × 4, fenêtre 2 × 2, dilatation 2, pas 1.")

export const lessons: Lesson[] = [
  {
    id: npu, chapter: "materiel", title: "NPU · suivre une tuile de calcul",
    question: "Entre deux couches, où vont les nombres que le processeur vient de calculer ?",
    definition: "Un NPU (Neural Processing Unit, ou processeur neuronal) est un accélérateur spécialisé dans les opérations des réseaux neuronaux. Sur une puce Snapdragon, le CPU hôte prépare des tenseurs et soumet du travail au matériel. Le NPU Hexagon du Snapdragon 8 Gen 2 associe calcul scalaire, vectoriel et tensoriel. Il peut traiter des fragments de tenseur, appelés tuiles, et enchaîner des opérations pendant que leurs valeurs restent près des unités de calcul.",
    steps: [
      { label: "Choisir les données", detail: "Une couche linéaire calcule Y = XW. Une ligne de X décrit une entrée, une colonne de W un canal de sortie. Pour produire une tuile de Y, il faut les fragments de X et W qui partagent la même dimension de réduction K.", lesson: "gemm" },
      { label: "Réutiliser les coefficients", detail: "Une activation chargée peut servir à plusieurs colonnes de poids. Un même poids peut servir à plusieurs lignes d’entrée. L’intérêt d’une mémoire locale est de permettre ces usages successifs sans réclamer chaque coefficient à la mémoire principale." },
      { label: "Accumuler puis transformer", detail: "Les produits s’ajoutent dans des sommes partielles. Une fois K parcouru, la couche suivante peut consommer ces sommes. Ici l’unité linéaire rectifiée (ReLU) remplace chaque valeur négative par zéro. Une exécution par tuiles peut lui transmettre directement les résultats si les opérations, leur disposition et la capacité locale s’y prêtent." },
      { label: "Observer le trajet complet", detail: "L’entrée provient par exemple d’une image préparée sur CPU et la sortie revient à l’application. Relever le placement des opérations, les accès aux tenseurs intermédiaires et le délai jusqu’à cette sortie. Un débit de crête en TOPS compte des milliers de milliards d’opérations par seconde sous les conventions du constructeur.", lesson: partitions },
    ],
    example: "Deux entrées à trois composantes et deux canaux de sortie demandent douze produits. La multiplication de l’atelier donne [[−3, 4], [3, 5]]. ReLU conserve les trois valeurs positives. Si les quatre sommes INT32 sont écrites en mémoire principale puis relues, cet intermédiaire représente 16 + 16 = 32 octets de trafic logique.",
    caveat: "La tuile 2 × 2 et les accumulateurs INT32 décrivent l’exercice. La taille des tuiles, les unités effectivement utilisées, les accès à la DRAM et l’énergie consommée dépendent de la puce, du graphe compilé et de sa mise en œuvre. Deux couches attribuées au même NPU peuvent encore échanger une valeur par la mémoire principale.",
    aliases: ["NPU", "Neural Processing Unit", "accélérateur neuronal", "processeur neuronal", "Qualcomm Hexagon", "Hexagon Tensor Processor", "HTP", "microtuile", "TOPS"],
    related: [qnn, partitions, "gemm", "bande-passante", "fusion-noyaux"], sources: [hexagon, sdk, mobilenet],
  },
  {
    id: qnn, chapter: "plateforme", title: "QNN · d’un modèle ONNX au NPU Hexagon",
    question: "Que faut-il entre un fichier ONNX et le NPU d’un appareil Snapdragon ?",
    definition: "ONNX (Open Neural Network Exchange) est un format de description du graphe d’un modèle. Qualcomm AI Engine Direct, aussi appelé Qualcomm Neural Network (QNN), fournit les interfaces et les bibliothèques qui préparent et exécutent des graphes sur des accélérateurs Qualcomm. Elles font partie du kit de développement Qualcomm AI Runtime (QAIRT). ONNX Runtime (ORT) les appelle via son fournisseur d’exécution QNN (QNN Execution Provider, ou QNN EP). Ce fournisseur traduit les régions ONNX prises en charge. La bibliothèque HTP (Hexagon Tensor Processor) choisie comme backend cible le NPU physique.",
    steps: [
      { label: "Identifier la cible", detail: "Relever le système sur puce (SoC) de l’appareil. Pour l’exemple Windows ARM64, la publication QNN EP 2.8.0 associe ONNX Runtime 1.29.0 et QAIRT 2.52.0. Le pilote doit exposer un Hexagon compatible. La bibliothèque QnnHtp.dll fournit le backend HTP. Le backend QNN CPU exécute des opérateurs QNN sur CPU et le fournisseur CPU d’ONNX Runtime possède ses propres noyaux.", lesson: npu },
      { label: "Décrire la précision", detail: "Un graphe QDQ représente les changements de précision par QuantizeLinear (Q) et DequantizeLinear (DQ). Pour UINT8, Q divise la valeur par l’échelle positive, arrondit à l’entier le plus proche avec égalités au pair, ajoute le point zéro puis borne le code entre 0 et 255. DQ soustrait le point zéro et remultiplie par l’échelle. Un calibrage après entraînement estime des échelles sur des entrées représentatives.", lesson: "ptq" },
      { label: "Préparer le graphe", detail: "La version 2.8.0 documente des formes fixes et un sous-ensemble des opérateurs ONNX. Selon le SoC et les opérateurs, HTP accepte des graphes quantifiés ou flottants. Le fournisseur peut reconnaître DQ → MatMul → Q et transmettre à QNN les paramètres de quantification. Le schéma ONNX décrit les valeurs à respecter, le nombre de lectures mémoire dépend de l’implémentation.", lesson: partitions },
      { label: "Conserver un contexte", detail: "À la création de session, QNN peut finaliser un graphe pour une cible puis le sérialiser. Avec ep.context_enable activé, ONNX Runtime peut produire un modèle contenant un nœud EPContext qui référence un binaire voisin ou l’embarque. Recharger ce contexte permet de réutiliser la préparation. Comparer les temps d’initialisation et d’inférence séparément.", lesson: "froid-chaud" },
    ],
    example: "Pour les activations x = [−1 ; 0,5 ; 1,5] et les poids w = [2 ; −1 ; 0,5], une échelle de 0,5 pour chaque opérande et un point zéro de 128 donnent les codes centrés [−2, 1, 3] et [4, −2, 1]. Les trois produits donnent −8 − 2 + 3 = −7. En appliquant 0,5 × 0,5 à cette somme, on retrouve la projection −1,75.",
    caveat: "Un contexte HTP ordinaire tient compte de l’architecture Hexagon et du SoC ciblés. Vérifier aussi la compatibilité des bibliothèques et du pilote. Le mode Flexible Context Binary de QNN EP 2.8.0 prépare sur hôte x86-64 plusieurs variantes désignées, avec QAIRT 2.48 ou ultérieur. Une extension .onnx peut donc désigner aussi bien un graphe d’opérateurs qu’une enveloppe de contexte spécialisée.",
    aliases: ["Qualcomm AI Engine Direct", "QNN SDK", "QNN EP", "QAIRT", "ONNX Runtime QNN Execution Provider", "QnnHtp", "QDQ", "EPContext", "contexte binaire", "SoC"],
    related: [npu, partitions, "ptq", "echelle", "froid-chaud"], sources: [sdk, release, ep, context, qdq, matmul, pythonSession],
  },
  {
    id: partitions, chapter: "plateforme", title: "Partitionnement QNN et repli sur CPU",
    question: "Comment un seul opérateur peut-il faire sortir deux tenseurs du chemin NPU ?",
    definition: "Dans le graphe orienté sans cycle de l’exemple, les nœuds sont des opérations et les arêtes portent les tenseurs dont elles dépendent. Lors de la préparation, ONNX Runtime interroge ses fournisseurs d’exécution. QNN EP examine les groupes d’opérateurs, leurs formes, leurs types et leurs attributs, puis propose des régions prises en charge. Si le repli est permis, le fournisseur CPU d’ONNX Runtime peut exécuter un nœud restant pour lequel il possède un noyau.",
    steps: [
      { label: "Vérifier l’opération précise", detail: "MaxPool calcule le maximum d’une fenêtre. La dilatation règle l’écart entre les valeurs échantillonnées dans cette fenêtre. Dans QNN EP 2.8.0, PoolOpBuilder vérifie que chaque dilatation vaut 1. Un MaxPool ONNX à dilatation [2, 2] échoue à ce contrôle alors que son nom figure dans les opérateurs du fournisseur." },
      { label: "Tracer les dépendances", detail: "Une convolution produit H, MaxPool reçoit H et produit P, puis Add combine P avec une deuxième entrée R. Si la convolution et Add sont placés sur HTP et le pooling sur CPU, le CPU doit pouvoir lire H achevé et le HTP doit pouvoir lire P achevé. Le calcul de R, s’il est disponible, peut être indépendant de la première branche.", lesson: qnn },
      { label: "Compter les frontières", detail: "Pour une mémoire système partagée par CPU et NPU, un tampon accessible des deux côtés peut éviter une copie. Il faut encore rendre les écritures visibles au consommateur et respecter leur ordre. Une allocation incompatible, une transposition ou un changement de type peut introduire une copie ou un nouveau tampon. Le mode de mémoire partagée HTP de QNN EP exige notamment la bibliothèque FastRPC correspondante.", lesson: "bande-passante" },
      { label: "Expliquer le placement observé", detail: "La trace de QNN EP 2.8.0 peut relier les opérations ONNX aux opérations QNN et indiquer les groupes refusés. L’option offload_graph_io_quantization vaut 1 par défaut et délègue au CPU la quantification ou déquantification des entrées et sorties du graphe. Cette politique peut expliquer une frontière supplémentaire même si l’opérateur central est accepté." },
    ],
    example: "Le test ONNX à dilatation 2 transforme une carte FP32 de 4 × 4 en une carte de 2 × 2. Dans le placement illustré, HTP → CPU met à disposition 16 valeurs, soit 64 octets. CPU → HTP en met à disposition 4, soit 16 octets. Les 80 octets comptent les deux tenseurs logiques à la frontière. Les copies physiques et leur durée demandent une observation sur la cible.",
    caveat: "Avec session.disable_cpu_ep_fallback = 1 et HTP seul sélectionné, un nœud restant qui exige le fournisseur CPU empêche la création de la session. Le CPU hôte participe toujours à l’application. Le graphe réellement optimisé et les conversions de disposition ou de précision peuvent modifier le nombre de partitions et la taille de leurs interfaces.",
    aliases: ["partitionnement", "repli CPU", "fallback", "sous-graphe délégué", "DAG", "GetCapability", "MaxPool dilaté", "mémoire unifiée", "FastRPC"],
    related: [qnn, npu, "bande-passante", "fusion-noyaux"], sources: [placement, pool, onnxPool, ep],
  },
]

export const purposes = {
  [npu]: {
    why: "Dans un classifieur d’images embarqué, une couche peut passer autant de temps à attendre ses entrées qu’à multiplier leurs valeurs. Suivre une tuile permet d’identifier les poids partagés entre plusieurs pixels et les intermédiaires que l’accélérateur peut conserver sur la puce.",
    use: "Face à un profil qui place tout MobileNet-v2 sur le NPU, examiner ensuite quelles couches échangent de grandes cartes et combien de temps prend la préparation de l’image côté application.",
    source: hexagon.id,
  },
  [qnn]: {
    why: "Un fichier ONNX décrit les calculs du modèle. Pour les exécuter sur un Snapdragon précis, il faut traduire les opérations utiles, charger la bibliothèque du processeur visé et choisir une représentation numérique qu’il accepte.",
    use: "Préparer une minuscule projection QDQ, en conserver le résultat de référence, puis charger ce même fichier sur une cible HTP avec le repli CPU désactivé. On peut alors examiner séparément la prise en charge du graphe et l’écart numérique.",
    source: ep.id,
  },
  [partitions]: {
    why: "Un opérateur peu coûteux sur CPU peut obliger deux processeurs à s’attendre pour échanger une grande activation. Le nom du fournisseur actif et le pourcentage de nœuds délégués renseignent peu sur la taille de cette activation.",
    use: "Lorsqu’une trace montre une coupure, retrouver le producteur, le consommateur et les attributs du nœud refusé. Les formes et les types donnent le volume logique à la frontière. Une trace sur l’appareil indique ensuite le coût réel du repli.",
    source: placement.id,
  },
} satisfies Record<string, Purpose>

export const cases: Record<string, CaseStudy> = {
  [npu]: {
    simple: "On calcule deux scores par entrée, puis on ramène les scores négatifs à zéro. Le choix à examiner est l’endroit où attendent les quatre sommes entre ces deux opérations.",
    real: real("MobileNet-v2 sur le Galaxy S24 de Qualcomm AI Hub",
      "Le profil publié par Qualcomm pour MobileNet-v2 W8A8 (poids et activations sur huit bits) utilise un conteneur de modèle QNN DLC (Deep Learning Container) et QAIRT 2.50.0.260828221209. Il attribue au NPU 104 des 104 couches comptées. Les accès intermédiaires à la DRAM et la préparation de l’image par l’application demandent d’autres observations.", mobilenet),
    title: "Faut-il ressortir quatre scores avant d’appliquer ReLU ?",
    setup: "X contient 2 lignes de 3 activations INT8 et W contient 3 lignes de 2 poids INT8. Les quatre sommes C puis la sortie Y sont des entiers sur 32 bits. Dans les deux plans construits, on compte une seule lecture externe de X et de W et une seule écriture finale de Y. On ignore alignement et caches.",
    states: [
      state("Intermédiaire en mémoire principale",
        bars("60 octets dans le plan avec matérialisation", "octets logiques", 60,
          ["Lecture de X et W", 12], ["Écriture puis lecture de C", 32, "amber"], ["Écriture de Y", 16], ["Total", 60, "accent"]),
        "La multiplication écrit C = [[−3, 4], [3, 5]]. La rectification relit ces quatre entiers avant de produire Y = [[0, 4], [3, 5]].",
        "Quatre entiers sur quatre octets occupent 16 octets. Le trajet aller-retour de C compte pour 32 des 60 octets logiques."),
      state("Intermédiaire conservé sur la puce",
        bars("28 octets dans le plan avec réutilisation locale", "octets logiques", 60,
          ["Lecture de X et W", 12], ["Écriture puis lecture externe de C", 0], ["Écriture de Y", 16], ["Total", 28, "green"]),
        "Chaque somme est rectifiée dès qu’elle est complète. La valeur −3 devient 0 avant la dernière écriture. ReLU reçoit directement les quatre sommes produites par la multiplication.",
        "Les mêmes douze produits donnent le même Y. Le compte analytique passe de 60 à 28 octets. Le stockage local et ses accès restent nécessaires."),
    ],
    insight: "Le bénéfice attendu porte ici sur les déplacements de données. Le comparer sur un téléphone exige les mêmes entrées et le même modèle, le placement des opérateurs, la précision, les modes d’alimentation et le périmètre du chronométrage.",
    challenge: ask("Que change un deuxième consommateur qui doit conserver C avant la rectification ?", "Si ce consommateur s’exécute plus tard et que C ne tient plus en mémoire locale, le programme peut devoir l’écrire ou le recalculer. Les 32 octets évitables dépendaient de l’usage unique par ReLU et de la capacité à enchaîner les opérations."),
    source: hexagon,
    code: {
      title: "Calculer les quatre scores et les octets intermédiaires", language: "Python 3 · bibliothèque standard",
      snippet: `x = [[2, -1, 3], [0, 2, 1]]
w = [[1, -2], [2, 1], [-1, 3]]
c = [[sum(a * b for a, b in zip(ligne, colonne))
      for colonne in zip(*w)] for ligne in x]
y = [[max(0, score) for score in ligne] for ligne in c]
octets_x_w = 2 * 3 + 3 * 2
octets_c = octets_y = 2 * 2 * 4
print(c)
print(y)
print(octets_x_w + 2 * octets_c + octets_y, octets_x_w + octets_y)`,
      expected: "[[-3, 4], [3, 5]]\n[[0, 4], [3, 5]]\n60 28",
      why: "zip(*w) forme les colonnes des poids. Le calcul Python utilise des entiers ordinaires. Le comptage d’octets applique les types annoncés à l’exercice. Les deux derniers nombres représentent des volumes logiques selon deux plans possibles.",
    },
  },
  [qnn]: {
    simple: "Le point zéro permet de coder des nombres négatifs dans un octet non signé. Pour comprendre ce que reçoit le calcul, on reconstruit les valeurs représentées et on vérifie une projection avec deux échelles d’entrée.",
    real: real("Une conversion visible dans un test du fournisseur HTP",
      "Dans QNN EP 2.8.0, le test MatMulOp_QDQ_U16ActivationU8Output_StaticWeight construit un tenseur d’activations 2 × 16 et des poids fixes 16 × 8. Il prévoit l’affectation des nœuds au fournisseur et recherche une conversion vers UINT8 en sortie. Un autre test de la même suite, MatMulOp_QDQ, est écarté sur ARM64 après des écarts hors tolérance sur v79 et v81. Ces informations proviennent du code des tests.", matmul),
    title: "Une même projection avec deux échelles d’activation",
    setup: "L’entrée x = [−1 ; 0,5 ; 1,5] est projetée sur la colonne de poids w = [2 ; −1 ; 0,5]. Le calcul flottant de référence donne −1,75. Tous les codes sont en UINT8 avec un point zéro de 128. L’échelle des poids reste 0,5 et celle de la sortie 0,25. Seule l’échelle de l’entrée change.",
    states: [
      state("Échelle d’entrée 0,5",
        matrix("Les trois activations sont représentées exactement", ["k = 0", "k = 1", "k = 2"],
          ["Code d’entrée", "126", "129", "131"], ["Code centré qx − 128", "−2", "1", "3"],
          ["Poids centré qw − 128", "4", "−2", "1"], ["Produit des codes centrés", "−8", "−2", "3"]),
        "La somme des produits centrés vaut −7. La multiplication par les deux échelles d’opérandes donne −7 × 0,5 × 0,5 = −1,75.",
        "La sortie utilise le code 121, car (121 − 128) × 0,25 = −1,75. Les valeurs d’entrée, les poids et la sortie tombent sur leurs grilles respectives."),
      state("Échelle d’entrée 1",
        matrix("Deux égalités à mi-distance déplacent le résultat", ["k = 0", "k = 1", "k = 2"],
          ["Code d’entrée", "127", "128", "130"], ["Entrée reconstruite", "−1", cell("0", "amber"), cell("2", "amber")],
          ["Poids centré qw − 128", "4", "−2", "1"], ["Produit des codes centrés", "−4", "0", "2"]),
        "Pour une échelle de 1, 0,5 s’arrondit à 0 et 1,5 à 2. La somme centrée vaut −2. Avec les échelles 1 et 0,5, la projection devient −1.",
        "La sortie utilise le code 124 et l’écart signé avec la référence vaut +0,75. Changer les échelles demande ensuite de vérifier la qualité sur les entrées de la tâche."),
    ],
    insight: "Un premier contrôle compare le modèle flottant et le modèle QDQ de référence sur les mêmes données. Un deuxième compare ce QDQ sur CPU et sur HTP. On peut ainsi attribuer séparément une erreur à la représentation exportée et un écart supplémentaire à l’exécution sur cible.",
    challenge: ask("Un graphe constitué de nœuds Q, DQ et MatMul exécute-t-il forcément autant de noyaux que de nœuds ?", "Le fournisseur peut regrouper les nœuds autour du produit et transmettre leurs échelles à une opération QNN. Les conversions situées aux entrées et sorties peuvent aussi être déléguées au CPU. La trace d’opérateurs et le profil de la cible indiquent ce qui a réellement été exécuté."),
    source: qdq,
    code: {
      title: "Construire le modèle QDQ et calculer sa réponse sur CPU", language: "Python 3.11 · onnx 1.23.2, onnxruntime 1.29.0 et NumPy", source: qdq,
      snippet: `import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, helper, numpy_helper

def projection(sx):
    def constante(nom, valeur, type_):
        return numpy_helper.from_array(np.array(valeur, dtype=type_), nom)

    noeud = helper.make_node
    noeuds = [
        noeud("QuantizeLinear", ["x", "sx", "z"], ["x8"]),
        noeud("DequantizeLinear", ["x8", "sx", "z"], ["xf"]),
        noeud("DequantizeLinear", ["w8", "sw", "z"], ["wf"]),
        noeud("MatMul", ["xf", "wf"], ["produit"]),
        noeud("QuantizeLinear", ["produit", "sy", "z"], ["y8"]),
        noeud("DequantizeLinear", ["y8", "sy", "z"], ["y"]),
    ]
    constantes = [
        constante("sx", sx, np.float32), constante("sw", 0.5, np.float32),
        constante("sy", 0.25, np.float32), constante("z", 128, np.uint8),
        constante("w8", [[132], [126], [129]], np.uint8),
    ]
    entree = helper.make_tensor_value_info("x", TensorProto.FLOAT, [1, 3])
    sortie = helper.make_tensor_value_info("y", TensorProto.FLOAT, [1, 1])
    graphe = helper.make_graph(noeuds, "projection", [entree], [sortie], constantes)
    modele = helper.make_model(graphe, ir_version=8,
                              opset_imports=[helper.make_opsetid("", 13)])
    onnx.checker.check_model(modele)
    return onnx.shape_inference.infer_shapes(modele)

x = np.array([[-1, 0.5, 1.5]], dtype=np.float32)
for sx in (0.5, 1.0):
    modele = projection(sx)
    cpu = ort.InferenceSession(modele.SerializeToString(),
                               providers=["CPUExecutionProvider"])
    y = cpu.run(None, {"x": x})[0]
    print(sx, y.item())
    if sx == 0.5:
        onnx.save(modele, "projection.qdq.onnx")`,
      expected: "0.5 -1.75\n1.0 -1.0",
      why: "Lancer l’exemple dans un dossier de travail vide. ONNX vérifie le modèle et ONNX Runtime exécute les deux variantes avec son fournisseur CPU. Le fichier projection.qdq.onnx contient la première variante avec son poids, ses échelles, son nom d’entrée et ses formes fixes. Il sert directement à l’essai sur appareil.",
    },
    terminal: {
      navTitle: "Session sur Snapdragon", title: "Exécuter le même fichier avec le fournisseur QNN", language: "Python 3.11 ARM64 · Windows sur Snapdragon", source: ep,
      snippet: `import numpy as np
import onnxruntime as ort
import onnxruntime_qnn as qnn

nom = "QNNExecutionProvider"
ort.register_execution_provider_library(nom, qnn.get_library_path())
npus = [d for d in ort.get_ep_devices()
        if d.ep_name == nom and d.device.type == ort.OrtHardwareDeviceType.NPU]
if not npus:
    raise RuntimeError("Aucun NPU Qualcomm détecté")

options = ort.SessionOptions()
options.add_session_config_entry("session.disable_cpu_ep_fallback", "1")
options.add_provider_for_devices([npus[0]], {
    "backend_path": qnn.get_qnn_htp_path(),
    "offload_graph_io_quantization": "0",
})
session = ort.InferenceSession("projection.qdq.onnx", sess_options=options,
                               enable_fallback=False)
x = np.array([[-1, 0.5, 1.5]], dtype=np.float32)
y = session.run(["y"], {"x": x})[0]
assert y.shape == (1, 1) and abs(y.item() + 1.75) <= 0.25, y
print("Projection conforme", y.shape)
del session
ort.unregister_execution_provider_library(nom)`,
      expected: "Si le graphe est pris en charge et le contrôle numérique satisfait, le programme affiche « Projection conforme (1, 1) ».",
      why: "Sur un Snapdragon Windows ARM64 avec NPU et pilote compatibles, utiliser NumPy et la combinaison publiée onnxruntime==1.29.0 / onnxruntime-qnn==2.8.0 (QAIRT 2.52.0). Copier projection.qdq.onnx dans le dossier d’exécution de l’appareil. HTP garde les Q/DQ d’entrée et de sortie. enable_fallback=False écarte aussi la nouvelle tentative automatique de la couche Python en cas d’erreur. Le seuil de 0,25 correspond à un pas de sortie choisi pour l’exercice. Le résultat sur matériel reste à observer.",
    },
  },
  [partitions]: {
    simple: "Une opération de pooling comprise par ONNX peut avoir un attribut que le fournisseur QNN refuse. On suit le même graphe avec deux politiques de repli.",
    real: real("Une fenêtre permise par ONNX et refusée par le constructeur QNN",
      "Le test officiel ONNX export_maxpool_2d_dilations fixe précisément les 16 entrées et les 4 sorties de l’atelier. Dans QNN EP 2.8.0, PoolOpBuilder::IsOpSupported exige des dilatations égales à 1. Ces deux sources permettent de prédire le refus du pooling sans reproduire une exécution Snapdragon.", pool),
    title: "Une convolution, un MaxPool dilaté et une addition",
    setup: "Une convolution 1 × 1 produit H = [[1, 2, 3, 4], …, [13, 14, 15, 16]]. Le pooling garde les maxima d’une fenêtre de 2 × 2 points espacés de 2, sans remplissage et au pas de 1. Add ajoute ensuite R = [[1, −1], [0, 2]]. On suppose la convolution et Add admis par le HTP. H et P sont en FP32 aux frontières dans cet exemple.",
    states: [
      state("Repli CPU autorisé",
        lanes("Trois régions et deux dépendances à franchir",
          ["Région 1", cell("HTP · Conv", "accent"), "H · 4 × 4"],
          ["Région 2", cell("CPU · MaxPool", "amber"), "P · 2 × 2"],
          ["Région 3", cell("HTP · Add", "green"), "P + R"]),
        "Si le fournisseur CPU accepte le MaxPool restant, il consomme H et rend P = [[11, 12], [15, 16]] accessible à Add. Les deux régions HTP peuvent être préparées séparément.",
        "La sortie vaut [[12, 11], [15, 18]]. Le CPU reçoit logiquement 64 octets de H et le HTP reçoit 16 octets de P. Le délai dépend des attentes, conversions et transferts effectivement réalisés."),
      state("Repli CPU désactivé",
        matrix("Le refus intervient pendant la préparation de la session", ["Vérification", "Conséquence"],
          ["Conv", "Hypothèse de prise en charge HTP", "Région candidate"],
          ["MaxPool", cell("Dilatation 2 requise", "amber"), cell("QNN refuse", "red")],
          ["Session HTP stricte", "Un nœud exige le CPU", "Création en échec"]),
        "Avec HTP comme seul fournisseur choisi et session.disable_cpu_ep_fallback = 1, le partitionneur rencontre un nœud sans affectation admise par la politique.",
        "La session ne fournit aucune sortie. Le refus pointe vers un attribut précis à examiner dans l’export. Désactiver le repli sert ici à détecter cette dépendance avant l’inférence."),
    ],
    insight: "Pour décider si le repli est acceptable, mesurer la chaîne complète avec les entrées de l’application. Pour supprimer une frontière, vérifier sur des entrées variées qu’une réécriture préserve les valeurs, puis examiner à nouveau placements et temps sur le même appareil.",
    challenge: ask("Peut-on mettre la dilatation à 1 pour satisfaire le HTP ?", "La première fenêtre lirait 1, 2, 5 et 6, avec un maximum de 6. Le graphe d’origine lit 1, 3, 9 et 11, avec un maximum de 11. Même la forme de sortie passerait ici de 2 × 2 à 3 × 3. Il faudrait une réécriture mathématiquement équivalente."),
    source: placement,
    code: {
      title: "Retrouver les quatre maxima et la taille des interfaces", language: "Python 3 · bibliothèque standard", source: onnxPool,
      snippet: `h = [[1, 2, 3, 4], [5, 6, 7, 8],
     [9, 10, 11, 12], [13, 14, 15, 16]]
r = [[1, -1], [0, 2]]
def fenetre(i, j):
    return [h[i + di][j + dj] for di in (0, 2) for dj in (0, 2)]

p = [[max(fenetre(i, j)) for j in range(2)] for i in range(2)]
y = [[v + d for v, d in zip(ligne, delta)] for ligne, delta in zip(p, r)]
assert p == [[11, 12], [15, 16]]
print(fenetre(0, 0))
print(p, y)
print("octets", 4 * sum(map(len, h)), 4 * sum(map(len, p)))`,
      expected: "[1, 3, 9, 11]\n[[11, 12], [15, 16]] [[12, 11], [15, 18]]\noctets 64 16",
      why: "Le calcul reprend les entrées et la sortie de référence du test ONNX. L’addition finale et les frontières HTP/CPU sont ajoutées à l’exercice. Quatre octets par nombre FP32 donnent le volume logique de chaque interface.",
    },
  },
}

export const guides: Record<string, VisualGuide> = {
  [npu]: {
    title: "Du coefficient chargé au score conservé sur la puce", source: hexagon,
    steps: [
      { label: "Rassembler les deux entrées", visual: {
        kind: "graph", title: "Les activations et les poids alimentent les mêmes quatre sommes",
        nodes: [
          { id: "x", label: "X · 2 × 3 activations", column: 0, row: 0, tone: "accent" },
          { id: "w", label: "W · 3 × 2 poids", column: 0, row: 1, tone: "amber" },
          { id: "tile", label: "Tuile locale de X et W", column: 1, row: 0 },
          { id: "c", label: "C · quatre sommes", column: 2, row: 0 },
          { id: "y", label: "Y · scores après ReLU", column: 3, row: 0, tone: "green" },
        ],
        edges: [{ from: "x", to: "tile" }, { from: "w", to: "tile" }, { from: "tile", to: "c" }, { from: "c", to: "y" }],
      }, explanation: "Les six activations et les six poids sont ici assez petits pour figurer sur une seule tuile pédagogique. Pour produire C[0,1], il faut la première ligne de X et la seconde colonne de W. Un graphe réel peut découper également la longueur K et conserver plusieurs sommes partielles entre deux chargements." },
      { label: "Former les quatre sommes", visual:
        matrix("Chaque ligne du tableau produit une case de C", ["k = 0", "k = 1", "k = 2", "Somme"],
          ["C[0,0]", "2 × 1", "−1 × 2", "3 × (−1)", cell("−3", "amber")],
          ["C[0,1]", "2 × (−2)", "−1 × 1", "3 × 3", "4"],
          ["C[1,0]", "0 × 1", "2 × 2", "1 × (−1)", "3"],
          ["C[1,1]", "0 × (−2)", "2 × 1", "1 × 3", "5"]),
        explanation: "Pour k = 2, l’activation 3 de la première ligne de X contribue à la fois −3 au premier canal et +9 au second. Le poids −1 du premier canal sert aussi à la seconde ligne d’entrée. Regrouper ces calculs peut amortir le chargement d’une valeur sur plusieurs produits." },
      { label: "Repérer les valeurs à conserver", visual:
        lanes("Une sortie change lors de la rectification", ["Case", "0,0", "0,1", "1,0", "1,1"],
          ["Somme C en INT32", cell("−3", "amber"), "4", "3", "5"],
          ["ReLU(C) en INT32", cell("0", "green"), "4", "3", "5"]),
        explanation: "ReLU peut émettre le zéro dès que la somme −3 est complète. L’appliquer plus tôt modifierait le calcul général. Par exemple, pour C[0,1], les deux premiers produits donnent −5, puis le dernier ajoute 9. Écrêter −5 entre les deux étapes donnerait 9 au lieu de 4." },
      { label: "Lire un profil réel", visual:
        matrix("MobileNet-v2 W8A8 · Samsung Galaxy S24, relevés publiés par Qualcomm", ["Format du profil", "Couches NPU / total"],
          ["jp1oz1175", "QNN DLC", "104 / 104"],
          ["jprx3drkp", "ONNX", "105 / 105"]),
        explanation: "Les deux profils de la révision v0.68.0 utilisent QAIRT 2.50.0.260828221209. Le profil ONNX indique aussi ONNX Runtime 1.30.0. Les deux compteurs couvrent des graphes transformés selon leur format. Ils donnent le placement des couches comptées. Pour établir une économie de trafic, il faut encore des événements ou des compteurs de mémoire sur l’appareil." },
    ],
  },
  [qnn]: {
    title: "Suivre un modèle de sa représentation QDQ à son contexte HTP", source: ep,
    steps: [
      { label: "Placer chaque composant", visual: {
        kind: "graph", title: "Le chemin emprunté par projection.qdq.onnx sur Windows ARM64",
        nodes: [
          { id: "app", label: "Application et graphe ONNX", column: 0, row: 0 },
          { id: "ort", label: "ORT et QNN EP", column: 1, row: 0, tone: "accent" },
          { id: "api", label: "API QNN et QnnHtp.dll", column: 2, row: 0, tone: "amber" },
          { id: "npu", label: "Appareil · NPU Hexagon", column: 3, row: 0, tone: "green" },
        ],
        edges: [
          { from: "app", to: "ort", label: "Créer une session pour le graphe ONNX." },
          { from: "ort", to: "api", label: "Construire puis finaliser les opérations QNN acceptées." },
          { from: "api", to: "npu", label: "Soumettre du travail au HTP de l’appareil." },
        ],
      }, explanation: "Le SDK définit l’interface de programmation, le fournisseur l’utilise depuis ONNX Runtime et le backend HTP vise l’unité matérielle. Une application qui construit directement un graphe avec l’API QNN rejoint le parcours au niveau de cette API. La présence d’une bibliothèque dans l’application appelle encore une vérification du périphérique et du placement." },
      { label: "Voir où la quantification sature", visual:
        matrix("UINT8 avec échelle 0,5 et point zéro 128", ["−70", "−1", "0", "1", "80"],
          ["Entier après arrondi + 128", "−12", "126", "128", "130", "288"],
          ["Code après bornage", cell("0", "amber"), "126", "128", "130", cell("255", "amber")],
          ["Valeur reconstruite", "−64", "−1", "0", "1", "63,5"]),
        explanation: "Les entrées −70 et 80 excèdent l’intervalle [−64, 63,5]. Une échelle plus grande peut couvrir des valeurs plus éloignées de zéro, au prix d’un écart accru entre deux niveaux voisins. L’atelier chiffre l’effet de cette seconde situation au voisinage de 0,5." },
      { label: "Retrouver les fichiers préparés", visual:
        lanes("Deux ouvertures successives d’une projection", ["Première création", "projection.qdq.onnx", "Finaliser pour HTP", "Sérialiser"],
          ["Fichiers en mode externe", cell("Modèle *_ctx.onnx", "accent"), cell("Binaire QNN voisin", "amber")],
          ["Création suivante", "Lire EPContext", "Ouvrir son binaire", "Soumettre l’entrée"]),
        explanation: "Avec ep.context_enable activé, la création de session suffit à produire le contexte. Par défaut, le nœud EPContext conserve une référence vers un fichier .bin à garder avec l’enveloppe. Le mode embarqué stocke le contenu dans le fichier ONNX. Cet artefact évite de répéter une partie du travail de préparation lors d’une ouverture ultérieure." },
      { label: "Changer de puce", visual:
        matrix("Quelle préparation peut accompagner l’application ?", ["Contenu", "Contrôle sur la nouvelle cible"],
          ["Graphe ONNX QDQ", "Opérations, poids, échelles et formes", "Le fournisseur accepte-t-il ce graphe ?"],
          ["Contexte HTP", "Graphe préparé avec des hypothèses sur la puce", "Le SoC et le runtime sont-ils compatibles ?"],
          ["Contexte multi-SoC", "Variantes préparées pour les cibles désignées", "Une variante compatible est-elle incluse ?"]),
        explanation: "La FAQ de Qualcomm précise qu’un contexte prévu pour un ancien HTP peut parfois fonctionner sur une puce plus récente et y être sous-optimal. Le mode multi-SoC du fournisseur 2.8.0 prépare ses variantes hors appareil sur x86-64. Il faut relever la liste des cibles, le modèle, les versions et vérifier le chargement ainsi que les sorties sur chacune des plateformes retenues." },
    ],
  },
  [partitions]: {
    title: "Suivre le MaxPool qui sépare deux régions HTP", source: pool,
    steps: [
      { label: "Retrouver les producteurs", visual: {
        kind: "graph", title: "Add attend le maximum et son autre entrée R",
        nodes: [
          { id: "conv", label: "HTP · Conv 1 × 1", column: 0, row: 0, tone: "accent" },
          { id: "pool", label: "CPU · MaxPool dilaté", column: 1, row: 0, tone: "amber" },
          { id: "r", label: "R · entrée 2 × 2", column: 1, row: 1 },
          { id: "add", label: "HTP · Add", column: 2, row: 0, tone: "accent" },
          { id: "y", label: "Y · sortie 2 × 2", column: 3, row: 0, tone: "green" },
        ],
        edges: [
          { from: "conv", to: "pool", label: "H en FP32, 4 × 4." },
          { from: "pool", to: "add", label: "P en FP32, 2 × 2." },
          { from: "r", to: "add", label: "Entrée indépendante R." },
          { from: "add", to: "y" },
        ],
      }, explanation: "Le placement dessiné suppose que les deux opérations voisines sont admises par HTP. Même si R est disponible au début, Add dépend aussi des maxima calculés sur CPU. Les frontières chiffrées ici sont celles créées autour de MaxPool. Les entrées de l’application et la restitution de Y ont leur propre trajet." },
      { label: "Glisser la fenêtre dilatée", visual:
        matrix("Quatre points espacés de 2 dans chaque fenêtre", ["Quatre valeurs lues", "P", "R", "Y = P + R"],
          ["Position (0,0)", "1, 3, 9, 11", "11", "+1", cell("12", "green")],
          ["Position (0,1)", "2, 4, 10, 12", "12", "−1", "11"],
          ["Position (1,0)", "5, 7, 13, 15", "15", "0", "15"],
          ["Position (1,1)", "6, 8, 14, 16", "16", "+2", "18"]),
        explanation: "Une fenêtre de deux positions avec dilatation 2 couvre trois cases sur chaque axe. Sans remplissage et au pas de 1, sa position de départ peut valoir 0 ou 1 dans une dimension de longueur 4. Le test ONNX fournit P. La dernière colonne montre la somme que doit recevoir l’application dans notre prolongement du test." },
      { label: "Compter les octets exposés", visual:
        bars("Volumes aux frontières internes pour cette disposition FP32", "octets logiques", 80,
          ["H · HTP → CPU", 64, "amber"], ["P · CPU → HTP", 16, "accent"], ["Deux interfaces", 80, "green"]),
        explanation: "Si le producteur et le consommateur peuvent utiliser le même tampon, une interface de 64 octets peut être franchie sans copie distincte. Un tampon imposant une autre disposition peut au contraire être relu et réécrit. Ces 80 octets renseignent sur la taille exposée. Synchronisations, caches et conversions déterminent le trafic physique et le temps d’attente." },
      { label: "Examiner une réécriture équivalente", visual:
        matrix("Quatre vues de H couvrent les positions d’une fenêtre", ["Valeurs pour P[0,0]", "Valeurs pour P[1,1]"],
          ["H[0:2, 0:2]", "1", "6"], ["H[0:2, 2:4]", "3", "8"],
          ["H[2:4, 0:2]", "9", "14"], ["H[2:4, 2:4]", "11", "16"],
          ["Maximum entre les vues", cell("11", "green"), cell("16", "green")]),
        explanation: "Pour une entrée 4 × 4, prendre le maximum élément par élément de ces quatre tranches de taille 2 × 2 reproduit le pooling spécifié, y compris si l’ordre des valeurs change. Cette réécriture est une piste pour ce couple forme/fenêtre. Il faut contrôler le traitement des cas particuliers numériques, la prise en charge des tranches et du maximum, leurs éventuels tampons et la durée sur la cible." },
    ],
  },
}
