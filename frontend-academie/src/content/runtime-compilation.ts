import type { Lesson } from "../types"
import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"

const compiler = "compilation-pytorch-triton"
const produit = "gemm-quantifie"

const capture = { id: "ACA-EXEC-TORCH-CAPTURE", at: "PyTorch 2.15.0, sections Dynamo Tracing, Graph Breaks, Guards, Recompilations et Dynamic Shapes." }
const options = { id: "ACA-EXEC-TORCH-OPTIONS", at: "PyTorch 2.15.0, fonction torch.compile, arguments backend, dynamic et fullgraph." }
const backend = { id: "ACA-EXEC-TORCH-BACKEND", at: "PyTorch 2.15.0, contrat du backend personnalisé recevant un GraphModule FX et renvoyant une fonction appelable." }
const inductor = { id: "ACA-EXEC-TORCH-INDUCTOR", at: "PyTorch 2.15.0, rôles de TorchDynamo et TorchInductor, génération de noyaux GPU avec Triton." }
const matmul = { id: "ACA-EXEC-TORCH-MM", at: "TorchInductor 2.15.0, tuned_mm, modèle triton_mm et choix externe aten_mm pour torch.mm." }
const triton = { id: "ACA-EXEC-TRITON-VECTOR", at: "Tutoriel Triton 3.4.0, fonction add_kernel, indices par bloc et masque des accès du dernier programme." }
const cuda = { id: "ACAD-CUDA-GRAPHS", at: "Guide CUDA, section 4.2, définition, instanciation et lancements répétés d’un graphe de travail GPU." }
const service = { id: "ACA-EXEC-DYNAMO-ARCH", at: "NVIDIA Dynamo, architecture du service, découverte des processus et choix des travailleurs de préremplissage et de décodage." }
const cute = { id: "ACA-EXEC-CUTE-GEMM", at: "Tutoriel CuTe de CUTLASS 4.9.0, local_tile projette le pavage sur A, B et la sortie. La boucle parcourt la dimension K." }
const scales = { id: "ACA-EXEC-CUTLASS-SCALES", at: "CUTLASS 4.9.0, équation du produit avec SFA et SFB, formats étroits et tableaux de granularité et d’alignement." }
const example72 = { id: "ACA-EXEC-CUTLASS-72A", at: "CUTLASS 4.9.0, exemple 72a, types ElementA/B/C/D, ElementAccumulator, MmaTileShape, alignements, can_implement et contrôles de main." }
const w4a16 = { id: "R20-V-FIFP4", at: "vLLM 0.34.0, FlashInferCuteDslNvFp4W4A16LinearKernel, préparation des poids et des échelles, entrée BF16 exigée dans apply_weights." }

export const lessons: Lesson[] = [
  {
    id: compiler, chapter: "materiel", title: "De PyTorch au noyau Triton",
    question: "Que peut réutiliser le compilateur quand un lot passe de six à dix éléments ?",
    definition: "Au premier appel d’une fonction enveloppée par torch.compile, TorchDynamo parcourt les instructions Python et extrait les opérations sur les tenseurs. Il construit un graphe FX des opérations et de leurs dépendances, puis le confie à un backend chargé de les mettre en œuvre. TorchDynamo associe à la version capturée des conditions de réutilisation, appelées gardes. TorchInductor, le backend par défaut de PyTorch 2.15.0, peut produire du code GPU avec Triton ou appeler un opérateur de bibliothèque.",
    steps: [
      { label: "Tracer les opérateurs", detail: "Dans y = relu(x + 1), l’addition produit le tenseur consommé par la rectification ReLU, qui remplace les valeurs négatives par zéro. La dépendance entre les deux opérateurs est connue avant de choisir combien de noyaux les exécuteront." },
      { label: "Vérifier les gardes", detail: "Au prochain appel, la garde peut tester la forme, le type numérique et le périphérique. Modifier les valeurs d’un tenseur de même forme permet ici de réutiliser le graphe. Avec dynamic=False, une taille inédite demande une autre spécialisation. Avec dynamic=True, la dimension peut rester symbolique si les opérateurs le permettent." },
      { label: "Choisir une implémentation", detail: "Ces deux opérations élément par élément peuvent partager un noyau. Un programme Triton calcule les indices d’un bloc et peut conserver la somme intermédiaire sur la puce. Pour un produit matriciel, Inductor envisage aussi des implémentations externes, dont ATen, la bibliothèque d’opérateurs de PyTorch. Le choix dépend notamment des formes, des types, du matériel et des options.", lesson: "noyau-gpu" },
      { label: "Localiser une rupture", detail: "Si une branche Python dépend de la somme des valeurs de x, le chemin à suivre dépend des données. En cas de rupture de graphe, le mode ordinaire peut compiler le préfixe, revenir à Python, puis capturer la suite. Avec fullgraph=True, une rupture nécessaire déclenche une erreur. Une garde de taille qui échoue entre deux appels est un autre événement." },
    ],
    example: "Pour x = [−2, −1, 0, 1, 2, 3], le résultat est [0, 0, 1, 2, 3, 4]. Un plan qui matérialise x + 1 écrit puis relit six nombres FP32 de quatre octets. Une fusion peut éviter ces deux accès, soit 48 octets de trafic logique intermédiaire pour cet exemple.",
    caveat: "Une capture FX décrit du calcul PyTorch. Un graphe CUDA instancié rejoue des opérations GPU, dont des lancements de noyaux. NVIDIA Dynamo, de son côté, route des requêtes vers des travailleurs d’inférence. Dans le service sous KServe, identifier le moteur, sa version, ses réglages et le code exécuté pour attribuer un effet à la compilation. L’intégration installée reste inconnue.",
    aliases: ["torch.compile", "TorchDynamo", "TorchInductor", "Triton", "graphe FX", "rupture de graphe", "spécialisation des formes", "fusion de noyaux"],
    related: ["noyau-gpu", "cuda-graph", "froid-chaud", produit], sources: [capture, options, backend, inductor, matmul, triton, cuda, service],
  },
  {
    id: produit, chapter: "materiel", title: "GEMM quantifié, de l’échelle au Tensor Core",
    question: "Comment additionner des produits dont les poids ont des échelles différentes ?",
    definition: "Dans une projection, une activation X de forme M × K et des poids W rangés par canal de sortie, de forme N × K, produisent Y = XWᵀ de forme M × N. Un GEMM est une multiplication matricielle générale. Pour chaque case de Y, un noyau à quantification par blocs doit associer aux codes de chaque tranche de K les facteurs d’échelle correspondants avant de réunir leurs contributions.",
    steps: [
      { label: "Découper le produit", detail: "Une tuile de sortie couvre plusieurs jetons sur M et plusieurs canaux sur N. Pour la calculer, on parcourt K par tranches. Chaque valeur d’activation sert à plusieurs canaux et chaque poids à plusieurs jetons. CuTe décrit les formes, les dispositions en mémoire et les portions de tenseur affectées aux copies et aux multiplications.", lesson: "gemm" },
      { label: "Associer valeurs et échelles", detail: "Si une activation est représentée par sX × qX et un poids par sW × qW, un bloc à échelles constantes contribue (sX × sW) × somme(qX × qW). Lorsque l’un des facteurs change le long de K, il faut pondérer chaque somme partielle séparément. La déquantification désigne la reconstruction de la valeur représentée. Un calcul à échelles intégrées peut l’exprimer sans écrire une copie déquantifiée entière en mémoire.", lesson: "echelle" },
      { label: "Accumuler puis convertir", detail: "CUTLASS fournit des composants CUDA qui organisent chargements, boucle de calcul et écriture. Les Tensor Cores sont les unités matérielles qui effectuent des multiplications et accumulations matricielles (MMA). Dans l’exemple 72a, les deux opérandes sont en NVFP4, l’accumulateur est en FP32 et l’épilogue, dernière phase du noyau, écrit en BF16. La largeur des poids, celle des sommes et celle de la sortie sont trois choix distincts." },
      { label: "Vérifier le noyau concret", detail: "L’exemple 72a de CUTLASS 4.9.0 fixe une tuile MMA 256 × 256 × 256. A est en ordre ligne, B en ordre colonne et les alignements A/B valent 32 éléments de quatre bits, soit 16 octets. L’exemple exige CUDA Toolkit 12.8 ou ultérieur, filtre les capacités de calcul 10.0, 10.1 ou 10.3, puis vérifie la forme et les arguments avec can_implement. Ces conditions portent sur cet exemple.", lesson: "nvfp4" },
    ],
    example: "Pour x = [2, −1, 1, 3] et w = [0,5, −1, 3, 2], le produit scalaire de référence vaut 11. Avec les codes entiers de poids [1, −2 | 3, 2], les sommes brutes des deux groupes valent 4 et 9. Les échelles de poids 0,5 et 1 donnent 4 × 0,5 + 9 × 1 = 11. Additionner les deux sommes brutes donnerait 13.",
    caveat: "L’exercice utilise des codes entiers et deux positions par groupe. Le format dense NVFP4 emploie des flottants E2M1 (un bit de signe, deux d’exposant et un de fraction) et une échelle locale sur huit bits pour 16 valeurs. Dans un moteur, vérifier aussi les facteurs globaux de l’export, la précision des activations et le chemin sélectionné. Ainsi, le chemin W4A16 de FlashInfer cité dans vLLM 0.34.0 utilise des poids de quatre bits et exige des activations BF16 de seize bits et prépare les poids et leurs échelles.",
    aliases: ["CUTLASS", "CuTe", "Tensor Core", "produit scalaire quantifié", "NVFP4", "MMA", "W4A16", "W4A4", "déquantification"],
    related: ["gemm", "echelle", "int4", "nvfp4", "bf16-fp16", compiler], sources: [cute, scales, example72, w4a16],
  },
]

function capturesParAppel(symbolique: boolean): Visual {
  return {
    kind: "matrix", title: symbolique ? "Une dimension n symbolique couvre les deux longueurs" : "Deux longueurs, deux versions à taille fixe",
    columns: ["Appel 1", "Appel 2", "Appel 3", "Appel 4"],
    rows: [
      { label: "Longueur n", cells: ["6", "6", "10", "6"] },
      { label: "Première valeur de x", cells: ["−2", "−1", "−2", "−2"] },
      { label: "Somme de y", cells: ["10", "15", "36", "10"] },
      { label: "Version utilisée", cells: symbolique ? ["V(n)", "V(n)", "V(n)", "V(n)"] : ["V(6)", "V(6)", { text: "V(10)", tone: "amber" }, "V(6)"] },
      { label: "Captures cumulées", cells: symbolique ? ["1", "1", "1", "1"] : ["1", "1", { text: "2", tone: "amber" }, "2"] },
    ],
  }
}

function poidsEtProduits(parGroupe: boolean): Visual {
  return { kind: "matrix", title: parGroupe ? "Deux échelles gardent le demi-poids" : "Une échelle commune arrondit le demi-poids à zéro",
    columns: ["k = 0", "k = 1", "k = 2", "k = 3"], rows: [
      { label: "Activation x", cells: ["2", "−1", "1", "3"] },
      { label: "Poids w", cells: ["0,5", "−1", "3", "2"] },
      { label: "Échelle du poids", cells: parGroupe ? ["0,5", "0,5", "1", "1"] : ["1", "1", "1", "1"] },
      { label: "Code entier q", cells: parGroupe ? ["1", "−2", "3", "2"] : ["0", "−1", "3", "2"] },
      { label: "Poids reconstruit s × q", cells: parGroupe ? ["0,5", "−1", "3", "2"] : [{ text: "0", tone: "amber" }, "−1", "3", "2"] },
      { label: "Contribution x × s × q", cells: parGroupe ? ["1", "1", "3", "6"] : ["0", "1", "3", "6"] },
    ] }
}

export const cases: Record<string, CaseStudy> = {
  [compiler]: {
    simple: "Donner au même calcul une nouvelle valeur et une nouvelle longueur permet d’observer ce qui déclenche une capture. On compte les appels au backend et on contrôle le résultat numérique de chaque exécution.",
    real: { title: "Intercepter un graphe FX dans PyTorch 2.15.0", detail: "L’API de backend personnalisé reçoit le GraphModule créé par TorchDynamo et des exemples d’entrées. Renvoyer graphe.forward permet d’exécuter ses opérateurs sur CPU et d’isoler la capture. Remplacer ce backend par Inductor introduirait la compilation de bas niveau.", source: backend },
    title: "Quatre appels, combien de captures ?", setup: "Dans un processus neuf, on applique relu(x + 1) à des vecteurs FP32 contigus sur CPU. Les longueurs successives sont 6, 6, 10 et 6. Au deuxième appel seulement, on ajoute 1 à toutes les entrées. Le compteur part de zéro pour chacune des deux politiques.",
    states: [
      { label: "Tailles spécialisées", visual: capturesParAppel(false), operation: "Avec dynamic=False, le premier appel produit une version pour six valeurs. Le deuxième en change le contenu. Au troisième, aucune version en cache ne couvre dix valeurs, donc le backend reçoit un nouveau graphe.", result: "Deux captures. Au quatrième appel la version pour six valeurs est encore utilisable. La somme de la sortie revient à 10." },
      { label: "Dimension symbolique", visual: capturesParAppel(true), operation: "Avec dynamic=True, le même calcul élément par élément peut conserver n comme dimension symbolique. Six et dix satisfont les contraintes du graphe obtenu dans cet exercice.", result: "Une capture pour les quatre appels. Les sommes de sortie sont identiques à celles du mode statique. Le compteur renseigne sur les spécialisations, sans chronométrer le calcul." },
    ],
    insight: "Pour diagnostiquer une application, examiner la cause des recompilations, puis vérifier si les formes reviennent suffisamment souvent pour amortir la spécialisation. Le réglage ordinaire dynamic=None peut généraliser une dimension après un changement de taille. Une opération qui exige une taille particulière peut conserver une garde plus stricte.",
    challenge: { question: "Si deux opérateurs figurent dans le même graphe FX, combien de noyaux GPU partent au lancement ?", answer: "La capture seule ne fixe aucun nombre. Le backend peut fusionner ces opérateurs, les laisser distincts ou appeler une bibliothèque. Il faut examiner le code généré et les lancements sur le périphérique visé. Dans l’exercice CPU, le backend renvoie directement la fonction FX." }, source: capture,
    code: { title: "Compter les versions sur CPU", language: "Python 3.12 · PyTorch 2.15.0", source: backend,
      snippet: `import torch

def seuil(x):
    return torch.relu(x + 1)

def observer(dynamique):
    captures = []
    def backend(graphe, entrees):
        captures.append(graphe)
        return graphe.forward
    f = torch.compile(seuil, backend=backend, dynamic=dynamique, fullgraph=True)
    for n, decalage in [(6, 0), (6, 1), (10, 0), (6, 0)]:
        x = torch.arange(n, dtype=torch.float32) - 2 + decalage
        y = f(x)
        assert torch.equal(y, seuil(x))
        print(n, int(y.sum()), len(captures))

for dynamique in (False, True):
    torch.compiler.reset()
    print('dynamique', dynamique)
    observer(dynamique)`,
      expected: "dynamique False\n6 10 1\n6 15 1\n10 36 2\n6 10 2\ndynamique True\n6 10 1\n6 15 1\n10 36 1\n6 10 1",
      why: "Les trois colonnes donnent la longueur, la somme de la sortie et le nombre cumulé de graphes reçus. L’assertion contrôle chaque élément face à la fonction PyTorch exécutée directement. La remise à zéro du cache de compilation isole les deux séries. Pour lire la garde qui échoue, enregistrer le script sous lecture.py et lancer TORCH_LOGS=recompiles,graph_breaks python lecture.py dans un terminal Unix avec PyTorch 2.15.0 sur CPU. Le journal signale une longueur attendue de 6 et reçue de 10.",
    },
  },
  [produit]: {
    simple: "Une petite valeur peut disparaître quand elle partage son échelle avec un poids plus grand. On garde le vecteur d’entrée et les quatre poids fixes pour mesurer exactement l’erreur introduite dans une sortie.",
    real: { title: "Les facteurs SFA et SFB du GEMM Blackwell", detail: "Dans CUTLASS, les facteurs associés à A et B s’appliquent le long de K. L’exemple dense 72a prépare deux tenseurs d’échelles à disposition entrelacée et les passe au noyau. Dans l’atelier, l’échelle des activations vaut toujours 1 et seules les échelles des poids varient.", source: example72 },
    title: "Une échelle pour quatre poids, ou deux échelles pour deux paires ?", setup: "On calcule une projection avec x = [2, −1, 1, 3] et w = [0,5, −1, 3, 2]. Référence en précision ordinaire, 11. Pour isoler le rôle des échelles, on fixe une grille pédagogique d’entiers de −3 à 3. Le code est l’entier le plus proche de w / s, borné à la grille. Les égalités à mi-distance vont à l’entier pair.",
    states: [
      { label: "Une échelle de 1", visual: poidsEtProduits(false), operation: "Le poids 0,5 est à mi-chemin entre 0 et 1. L’arrondi au pair sélectionne 0. Les quatre contributions deviennent 0, 1, 3 et 6.", result: "La somme vaut 10, soit une erreur signée de −1 par rapport à 11. Le poids perdu valait 0,5 et l’activation correspondante valait 2." },
      { label: "Échelles de 0,5 et 1", visual: poidsEtProduits(true), operation: "Dans la première paire, les codes 1 et −2 représentent 0,5 et −1. Dans la seconde, les codes 3 et 2 gardent leur échelle de 1. On additionne les contributions de chaque paire après application de son propre facteur.", result: "La somme vaut 11. Ce choix stocke deux facteurs pour quatre poids au lieu d’un. Le gain de précision est exact pour ces valeurs construites et dépend de la distribution des poids et des activations." },
    ],
    insight: "Dans un format par blocs, les codes et les facteurs occupent de la place. Pour le NVFP4 dense de cet exemple CUTLASS, 16 codes de 4 bits et un facteur local de 8 bits représentent 72 bits, soit 4,5 bits par valeur avant facteurs globaux, alignement, remplissage et espace de travail. Lire moins d’octets peut aider un calcul limité par la mémoire, au prix de la gestion des échelles et d’une erreur numérique à vérifier sur la tâche.",
    challenge: { question: "Peut-on multiplier la somme brute 4 + 9 par la première échelle de 0,5 ?", answer: "On obtiendrait 6,5. Ce calcul applique 0,5 aussi à la seconde paire, dont l’échelle vaut 1. Le résultat correct est 0,5 × 4 + 1 × 9 = 11. Une seule multiplication après la somme suffit si le produit des deux échelles est constant pour toutes les tranches." }, source: scales,
    code: { title: "Vérifier l’équivalence entre poids reconstruits et sommes par bloc", language: "Python 3 · bibliothèque standard", source: scales,
      snippet: `x = [2, -1, 1, 3]
w = [0.5, -1, 3, 2]
reference = sum(a * b for a, b in zip(x, w))

def calcul(bloc, echelles):
    reconstruits, contributions = [], []
    for g, s in enumerate(echelles):
        i = g * bloc
        q = [max(-3, min(3, round(v / s))) for v in w[i:i + bloc]]
        reconstruits.extend(s * v for v in q)
        brut = sum(a * b for a, b in zip(x[i:i + bloc], q))
        contributions.append(s * brut)
    y = sum(contributions)
    assert y == sum(a * b for a, b in zip(x, reconstruits))
    print(contributions, y, y - reference)

calcul(4, [1.0])
calcul(2, [0.5, 1.0])`,
      expected: "[10.0] 10.0 -1.0\n[2.0, 9.0] 11.0 0.0",
      why: "Chaque ligne donne les sommes pondérées des blocs, leur total et l’erreur signée. Les multiples de 0,5 sont représentables exactement ici. Le code évalue l’algèbre sur CPU. Pour émuler un matériel, il faudrait aussi reproduire les formats, les arrondis et l’ordre de réduction de son noyau.",
    },
  },
}

export const guides: Record<string, VisualGuide> = {
  [compiler]: {
    title: "Suivre six valeurs du graphe FX au dernier indice Triton", source: inductor,
    steps: [
      { label: "Tracer les valeurs", visual: {
        kind: "matrix", title: "Chaque position suit les mêmes deux opérateurs", columns: ["0", "1", "2", "3", "4", "5"],
        rows: [
          { label: "Entrée x[i]", cells: ["−2", "−1", "0", "1", "2", "3"] },
          { label: "u[i] = x[i] + 1", cells: ["−1", "0", "1", "2", "3", "4"] },
          { label: "y[i] = max(0, u[i])", cells: [{ text: "0", tone: "green" }, "0", "1", "2", "3", "4"] },
        ] }, explanation: "Aucun élément de y ne dépend de son voisin. Chaque cellule de sortie dépend seulement de la cellule x du même indice. Cette propriété permet d’envisager la fusion de l’addition et de la rectification. Elle laisse au backend le choix du découpage." },
      { label: "Examiner la fusion", visual: {
        kind: "bars", title: "Trafic logique de deux plans possibles pour six valeurs FP32", unit: "octets", max: 96,
        bars: [{ label: "Deux noyaux avec u écrit et relu", value: 96, tone: "amber" }, { label: "Un noyau avec u local", value: 48, tone: "green" }] },
        explanation: "Les deux plans lisent x (24 octets) et écrivent y (24 octets). Si deux noyaux échangent le tenseur u en mémoire, il faut aussi l’écrire et le relire (24 + 24). Dans le plan fusionné, le résultat de l’addition peut alimenter immédiatement la rectification. Ce décompte analytique ignore caches, transactions physiques et coûts de lancement." },
      { label: "Masquer la fin du vecteur", visual: {
        kind: "tokens", title: "Six indices valides pour deux programmes de quatre positions", lanes: [
          { label: "Programme 0 · indices", cells: ["0", "1", "2", "3"] },
          { label: "Programme 0 · y écrit", cells: ["0", "0", "1", "2"] },
          { label: "Programme 1 · indices", cells: ["4", "5", { text: "6", tone: "amber" }, { text: "7", tone: "amber" }] },
          { label: "Programme 1 · y écrit", cells: ["3", "4", { text: "masqué", tone: "muted" }, { text: "masqué", tone: "muted" }] },
        ] }, explanation: "Le tutoriel Triton construit les indices à partir du numéro du programme, de la taille du bloc et du rang dans ce bloc. Ici, on choisit quatre positions pour rendre visibles les deux accès de bord. Le prédicat i < 6 protège les lectures et écritures. Le tutoriel officiel utilise un autre bloc pour une addition de vecteurs. Le pavage illustré est un choix pédagogique, à distinguer du code qu’Inductor produirait réellement." },
      { label: "Distinguer les captures", visual: {
        kind: "matrix", title: "Quelle information observe chaque mécanisme ?", columns: ["Objet examiné", "Décision observable"], rows: [
          { label: "Garde TorchDynamo", cells: ["Prochain x de longueur 10", "Réutiliser ou retracer"] },
          { label: "Rupture de graphe", cells: ["Branche Python selon x.sum() > 0", "Quitter la région capturée"] },
          { label: "Graphe CUDA", cells: ["Travail GPU déjà instancié", "Relancer la séquence"] },
          { label: "NVIDIA Dynamo", cells: ["Requête et travailleurs disponibles", "Choisir un destinataire"] },
        ] }, explanation: "Si une longueur change entre deux appels, examiner les gardes. Si la capture s’arrête au milieu d’un appel, examiner le code Python à cette frontière. Un profil de lancements GPU renseigne sur la répétition des noyaux et le rejeu CUDA. Le routage vers un travailleur se lit dans le service d’inférence distribuée." },
    ],
  },
  [produit]: {
    title: "Accumuler les quatre cases d’une tuile de projection", source: cute,
    steps: [
      { label: "Repérer les axes", visual: {
        kind: "matrix", title: "Deux jetons et deux canaux partagent les mêmes quatre coordonnées K", columns: ["k = 0", "k = 1", "k = 2", "k = 3"], rows: [
          { label: "X · jeton 0", cells: ["2", "−1", "1", "3"] },
          { label: "X · jeton 1", cells: ["0", "2", "−1", "1"] },
          { label: "W · canal 0", cells: ["0,5", "−1", "3", "2"] },
          { label: "W · canal 1", cells: ["−0,5", "1", "0", "1"] },
        ] }, explanation: "Dans X, chaque ligne appartient à un jeton. Dans W, une ligne contient les poids d’un canal de sortie. Pour Y[0,1], on multiplie la première ligne de X par les poids du deuxième canal. Les quatre produits couvrent K, puis leur somme occupe une seule case de Y." },
      { label: "Suivre les deux tranches", visual: {
        kind: "image", title: "Deux produits partiels de taille 2 × 2", file: "figures/ateliers/gemm-quantifie-tranches.svg", alt: "Deux jetons par deux canaux. Les tranches k 0–1 et k 2–3 produisent respectivement les matrices [2, −2 ; −2, 2] et [9, 3 ; −1, 1]. Leur somme donne [11, 1 ; −3, 3]." },
        explanation: "Les deux lignes de calcul utilisent les poids reconstruits à leur échelle pour rendre les nombres lisibles. Dans la première tranche, l’activation 2 du jeton 0 multiplie à la fois 0,5 pour le canal 0 et −0,5 pour le canal 1. La même tranche des poids sert également au jeton 1. Cette réutilisation est la raison du pavage en M et N. La taille 2 × 2 est celle du dessin." },
      { label: "Retrouver une case depuis les codes", visual: {
        kind: "matrix", title: "Jeton 0, canal 0 · garder l’échelle de chaque tranche", columns: ["Produits des codes", "Somme brute", "Échelle", "Contribution"], rows: [
          { label: "k = 0 et 1", cells: ["2 × 1 et (−1) × (−2)", "4", "0,5", { text: "2", tone: "green" }] },
          { label: "k = 2 et 3", cells: ["1 × 3 et 3 × 2", "9", "1", { text: "9", tone: "accent" }] },
        ] }, explanation: "Additionner directement les produits des codes entiers ferait perdre l’association avec l’échelle. Pondérer les sommes 4 et 9 donne 2 + 9 = 11. Pour ces activations entières, sX vaut 1. Avec des activations aussi quantifiées, chaque terme de bloc porterait le produit de son échelle d’activation et de son échelle de poids." },
      { label: "Lire l’exemple matériel", visual: {
        kind: "matrix", title: "Du bloc de quantification à la tuile CUTLASS 72a", columns: ["Valeur dans 72a ou son format", "Rôle"], rows: [
          { label: "Échelle locale dense", cells: ["16 valeurs le long de K", "Partager un facteur de huit bits"] },
          { label: "Alignement A et B", cells: ["32 éléments, soit 16 octets", "Accéder aux opérandes compactés"] },
          { label: "Tuile MMA · M × N × K", cells: ["256 × 256 × 256", "Organiser le calcul matriciel"] },
          { label: "Accumulateur → sortie", cells: ["FP32 → BF16", "Réduire puis convertir"] },
        ] }, explanation: "Dans 256 positions contiguës sur K tiennent 16 groupes locaux de 16 valeurs pour une ligne de A ou un canal de B. La taille de tuile règle le calcul, la taille du groupe règle la représentation. Une configuration de vLLM ou de SGLang sous KServe doit encore établir quel noyau l’image contient et sélectionne pour le modèle, le GPU et les formes réellement servis." },
    ],
  },
}
