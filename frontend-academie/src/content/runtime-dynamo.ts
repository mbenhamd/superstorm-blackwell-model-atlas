import type { Lesson } from "../types"
import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"
import { bars, caseFrom, hi, lanes, matrix, python, ref, state } from "../ateliers/architecture-schema"

const arch = ref("ACA-EXEC-DYNAMO-ARCH", "Flux de requêtes, registre des points de service et plans de communication.")
const build = ref("ACA-EXEC-DYNAMO-BUILD", "Versions des images de base et des bibliothèques selon le moteur.")
const release = ref("ACA-EXEC-DYNAMO-RELEASE", "Dynamo 1.7.1, tableau des dépendances de chaque moteur.")
const front = ref("ACA-EXEC-DYNAMO-FRONT", "Options de routage de la façade, dont la distribution cyclique.")
const router = ref("ACA-EXEC-DYNAMO-ROUTING", "Coût du préremplissage, charge projetée du décodage et sélection.")
const score = ref("ACA-EXEC-DYNAMO-SCORE", "DefaultScorer, crédit du préfixe et calcul du coût en blocs.")
const replay = ref("ACA-EXEC-DYNAMO-REPLAY", "Trous dans la séquence des événements, rejeu et reconstruction par rang.")
const pd = ref("ACA-EXEC-DYNAMO-PD", "Passage des paramètres de transfert et coût de la séparation des phases.")
const connector = ref("ACA-EXEC-DYNAMO-CONNECTOR", "NixlConnectorProtocol et lecture des blocs par le consommateur.")
const bypass = ref("ACA-EXEC-DYNAMO-BYPASS", "Désagrégation conditionnelle expérimentale, calcul local sur D et limites par moteur.")
const layout = ref("ACA-EXEC-DYNAMO-NIXL-LAYOUT", "Conditions de compatibilité de NixlConnector dans vLLM 0.33.0.")
const vllm = ref("ACA-EXEC-DYNAMO-VLLM-HANDOFF", "PrefillWorkerHandler, limite de sortie à un token et paramètres transmis.")
const sgl = ref("ACA-EXEC-DYNAMO-SGL-HANDOFF", "PrefillWorkerHandler.generate, échantillonnage et réponse initiale d’amorçage.")
const plan = ref("ACA-EXEC-DYNAMO-PLAN", "Topologie, cible, dépendances et mode consultatif du planificateur.")
const fpm = ref("ACA-EXEC-DYNAMO-FPM", "Disponibilité des métriques par itération et limites en réduction de capacité.")
const budget = ref("ACA-EXEC-DYNAMO-BUDGET", "Ajustement des effectifs, démarrages en cours, minima et contraintes du budget.")
const k8sIntro = ref("D09-DYN-K8S-INTRO", "Guide Kubernetes NVIDIA Dynamo (dev) : installation, DGD, DGDR, Grove/LWS, RDMA et stockage.")
const dgdRef = ref("D09-DYN-DGD-REF", "Spécification nvidia.com/v1beta1 DynamoGraphDeployment (spec.components, podTemplate, Grove update strategy).")
const dgdrRef = ref("D09-DYN-DGDR-REF", "Spécification DynamoGraphDeploymentRequest (déploiement par intention et profilage SLA).")
const fullApi = ref("D09-DYN-FULL-API", "Référence API Kubernetes Dynamo (types v1beta1 : ComponentType, sharedMemorySize, injection 8Gi par défaut).")
const crdBases = ref("D09-DYN-CRD-BASES", "10 CRDs Namespaced nvidia.com en v1.7.1 (dont DynamoWorkerMetadata et LPXGraphDeployment généré ; OperatorConfiguration est un fichier --config).")
const disaggK8s = ref("D09-DYN-DISAGG-K8S", "Agrégé vs désagrégé, sharedMemorySize, piège PID/CUDA IPC même nœud (UCX 1.22/1.23), UCX_PROTO_INFO=y et opt-in hostPID+privileged.")
const installDyn = ref("D09-DYN-INSTALL", "Installation Dynamo Kubernetes : erreur bloquante en multi-nœuds si ni Grove ni LWS n’est disponible.")
const multinode = ref("D09-DYN-MULTINODE", "Orchestration multi-nœuds Grove + KAI Scheduler vs LeaderWorkerSet (LWS).")
const kvOffload = ref("D09-DYN-KV-OFFLOAD", "Déchargement KV hôte/stockage : LMCache, LMCache MP, FlexKV et SGLang HiCache (alternatives mutuellement exclusives).")
const lmcacheMp = ref("D09-DYN-LMCACHE-MP", "LMCacheEngine (lmcache.lmcache.ai/v1alpha1) DaemonSet par nœud, CUDA IPC inter-pods et prérequis hostIPC / runAsUser: 0 / sharedMemorySize: \"0\".")
const sglHicache = ref("D09-DYN-SGL-HICACHE", "HiCache SGLang : worker isolé (--hicache-storage-backend nixl) vs pool partagé Mooncake (--hicache-storage-backend mooncake + DYN_SHARED_CACHE_TYPE=hicache + DYN_MOONCAKE_KV_EVENTS_ENDPOINT).")
const nixlArch = ref("D09-DYN-NIXL-ARCH", "NIXL Transfer Agent : Memory Sections (VRAM, DRAM, File, NVMe-oF, Object) et plugins UCX / LIBFABRIC / GPUDirect Storage (GDS).")
const storageRef = ref("D09-DYN-STORAGE", "Stockage partagé RWX (Lustre, EFS) pour poids/compilations vs NVMe local éphémère.")
const rdmaRef = ref("D09-DYN-RDMA", "RDMA GPUDirect (InfiniBand, RoCE) et pénalité 200–500× du repli TCP.")
const efaAws = ref("D09-DYN-EFA-AWS", "AWS EFA sous Dynamo : opt-in explicite LIBFABRIC (image --make-efa) et privileged: true requis (UCX replie sur TCP).")
const nixlConn = ref("D09-DYN-NIXL-CONNECT", "API Python dynamo.nixl_connect (transferts dynamiques inter-modèles/multimodaux, distincts de NixlConnector P→D).")
const figPlans = {
  file: "figures/dynamo-architecture-plans.svg",
  caption: "CRDs Kubernetes Dynamo (v1beta1), quatre plans de communication séparés, hiérarchie mémoire G1→G4 et piège du repli TCP intra-nœud.",
  alt: "Schéma en quatre bandes : contrôle Kubernetes (DGDR, DGD, DCD, DGDSA), quatre plans (Découverte, Requêtes TCP/NATS, Événements ZMQ/NATS, Données NIXL), hiérarchie mémoire G1 HBM à G4 stockage partagé, et hiérarchie de transport NVLink, RDMA, EFA, TCP.",
  credit: "Schéma original établi d’après les spécifications NVIDIA Dynamo (v1.7.1 / dev) et NIXL.",
}

export const lessons: Lesson[] = [
  {
    id: "nvidia-dynamo", chapter: "plateforme", title: "NVIDIA Dynamo",
    question: "Entre la conversation HTTP et le calcul sur GPU, qui choisit le moteur qui traitera la requête ?",
    definition: "NVIDIA Dynamo coordonne plusieurs processus d’inférence. Dans le parcours texte étudié, sa façade reçoit la conversation, prépare les identifiants de tokens et demande au routeur de choisir une instance du moteur. L’instance exécute le modèle et la façade retransmet progressivement sa réponse.",
    steps: [
      { label: "Découvrir les instances", detail: "Chaque processus de calcul, appelé worker, enregistre un point de service dans un espace de noms Dynamo. Le client interne observe les changements d’appartenance. Deux instances qui exposent la même opération generate peuvent donc devenir deux destinations pour un même modèle." },
      { label: "Distribuer le travail", detail: "Après validation et mise en forme de la conversation, le routeur intégré choisit une instance admissible. En distribution cyclique (round-robin), il alterne les destinations. En mode kv, il peut tenir compte du préfixe réutilisable et de la charge.", lesson: "dynamo-routage-kv" },
      { label: "Exécuter et répondre", detail: "Le moteur choisi ordonne son lot, calcule les activations et génère des identifiants. La façade du parcours texte les décode en texte pour le client. Les événements asynchrones qui décrivent le cache empruntent un plan de communication distinct du flux de réponse.", lesson: "vllm" },
      { label: "Identifier le composant", detail: "KServe gère le cycle de vie du service dans l’infrastructure de l’atlas. TorchDynamo est le composant de torch.compile qui capture les opérations d’un programme PyTorch en graphes FX. Choisir le destinataire d’une requête relève du routage de NVIDIA Dynamo.", lesson: "kserve" },
    ],
    example: "Quatre requêtes de 256, 16, 256 et 16 tokens, distribuées A, B, A, B, donnent deux requêtes à chaque moteur. A reçoit pourtant 512 tokens d’entrée et B seulement 32. Le compteur de requêtes suffit pour vérifier l’alternance. Un compteur de tokens décrit une autre dimension de la charge.",
    caveat: "Dynamo 1.7.1 référence vLLM 0.33.0, SGLang 0.5.23 et TensorRT-LLM 1.4.0rc2. La version installée de KServe, la ressource déclarée, l’image réellement lancée et la présence de Dynamo restent à établir dans l’infrastructure cible.",
    aliases: ["NVIDIA Dynamo", "Dynamo Frontend", "service discovery", "découverte de services", "round-robin"],
    related: ["vllm", "sglang", "kserve", "dynamo-routage-kv", "dynamo-transfert-kv", "dynamo-planificateur", "compilation-pytorch-triton", "requete-jusqu-au-gpu"],
    sources: [arch, front, build, release, ref("ACA-EXEC-TORCH-CAPTURE", "PyTorch, capture d’un programme par TorchDynamo."), ref("KEXP-TEMPLATE21", "Exemple de commande moteur dans le modèle de ressource KServe 0.21.0.")],
  },
  {
    id: "dynamo-routage-kv", chapter: "plateforme", title: "Routage selon le cache KV",
    question: "Pourquoi envoyer un prompt à l’instance qui en a moins en cache ?",
    definition: "Pour une requête et chaque worker admissible, le routeur KV estime le travail de préremplissage restant et la charge projetée. Un préfixe déjà en cache évite de recalculer certaines clés et valeurs. Un worker qui le possède peut cependant avoir beaucoup de travail en cours.",
    steps: [
      { label: "Repérer le préfixe", detail: "Des empreintes identifient les blocs successifs d’identifiants de tokens. Le routeur cherche une suite commune depuis le début de la requête dans son index par worker. Deux phrases visuellement proches peuvent avoir des identifiants ou un historique différents.", lesson: "cache-prefixe" },
      { label: "Déduire le travail réutilisable", detail: "Dans le cas simple d’un crédit unitaire en mémoire GPU, huit blocs d’entrée dont six réutilisables laissent deux blocs de préremplissage. « Six » mesure une longueur de préfixe annoncée pour ce worker." },
      { label: "Ajouter la charge et choisir", detail: "Le score peut intégrer le préremplissage en cours, le décodage projeté et un coût par requête active. À température de routage nulle, entre candidats équivalents sur les autres critères, on retient le coût le plus faible. Les poids règlent le compromis entre affinité du cache et attente." },
      { label: "Réconcilier l’index", detail: "Un bloc peut avoir été évincé avant que le routeur ne reçoive l’événement. Un trou dans les numéros déclenche une demande de rattrapage. Selon l’historique disponible, le worker renvoie les événements ou un instantané de son arbre. Pendant la reconstruction, le score peut s’appuyer sur une vue partielle." },
    ],
    example: "Un prompt compte 8 blocs. A en annonce 6 et B en annonce 2. À charges égales, il reste respectivement 2 et 6 blocs à calculer. Si 8 blocs de travail sont déjà affectés à A et aucun à B, les termes de préremplissage deviennent 10 et 6. À autres coûts égaux, B passe devant.",
    caveat: "Ces coûts sont exprimés en équivalents-blocs. Convertir leur différence en millisecondes demande un profil de l’exécution. Le calcul présenté fixe les poids et la température et ignore le cache hôte, le disque et les transferts.",
    aliases: ["KV-aware routing", "prefix overlap", "cache-aware routing", "Dynamo KV router"],
    related: ["cache-prefixe", "cache-kv", "nvidia-dynamo", "dynamo-transfert-kv"], sources: [router, score, replay],
  },
  {
    id: "dynamo-transfert-kv", chapter: "plateforme", title: "Transfert KV entre préremplissage et décodage",
    question: "Quels octets le processus de décodage doit-il recevoir pour reprendre la génération ?",
    definition: "Avec la séparation du préremplissage et du décodage (P/D), P traite les tokens d’entrée et produit des états d’attention. D obtient les états compatibles et poursuit la génération. Le routeur transmet les informations de rendez-vous. Dans le chemin vLLM avec NixlConnector étudié, D utilise ces informations pour lire les blocs de P.",
    steps: [
      { label: "Calculer les états", detail: "Pour une attention dense, une position contribue des clés et des valeurs pour chaque couche et chaque tête KV. Le nombre d’octets dépend aussi de la dimension de tête et du type numérique. Une architecture hybride ou une attention latente appelle un autre calcul.", lesson: "cache-kv" },
      { label: "Préparer le rendez-vous", detail: "Le contenu de disaggregated_params dépend du moteur. Dans le chemin vLLM avec NixlConnector, les paramètres permettent à D de retrouver les blocs distants. Dans le chemin SGLang, un hôte, un port et un identifiant de session permettent aux deux moteurs d’associer leurs opérations." },
      { label: "Valider puis transférer", detail: "NIXL (NVIDIA Inference Xfer Library) fournit les primitives de transfert. Le connecteur du moteur vérifie la compatibilité des deux côtés. Par exemple, NixlConnector dans vLLM 0.33.0 exige des types de cache KV concordants. La taille des blocs et la répartition des têtes entre GPU imposent d’autres conditions." },
      { label: "Localiser le premier token", detail: "Le gestionnaire vLLM de préremplissage étudié limite sa génération à un token et retourne des identifiants avec les métadonnées. SGLang peut aussi échantillonner le premier token côté P, alors que son premier message au routeur contient seulement le rendez-vous. Dans le mode conditionnel expérimental de vLLM, le routeur peut contourner P et confier à D le préremplissage local ainsi que le premier token. Ce contournement reste indisponible pour SGLang dans la version étudiée.", lesson: "prefill" },
    ],
    example: "Pour 1 024 positions, 32 couches, 8 têtes KV, 128 valeurs par tête et 2 octets par valeur, copier toutes les clés et valeurs représente 128 Mio. À 16 Gio/s de débit utile constant, la copie seule prend 7,8125 ms. Si le service utilisait le même worker pour P et D, ce transfert entre workers disparaîtrait.",
    caveat: "Un lien rapide ne résout pas une différence de représentation du cache. Les restrictions changent avec le connecteur, le modèle et le parallélisme. Le débit, le volume effectivement absent sur D, les files et le recouvrement doivent être mesurés pour situer cette copie sur le chemin critique.",
    aliases: ["NIXL", "P/D", "disaggregated serving", "KV transfer", "bootstrap"],
    related: ["nvidia-dynamo", "prefill", "decode", "cache-kv", "rdma-gpudirect", "dynamo-planificateur"], sources: [pd, vllm, sgl, bypass, connector, layout],
  },
  {
    id: "dynamo-planificateur", chapter: "plateforme", title: "Dimensionnement des groupes de workers",
    question: "Que peut décider le planificateur si la file de préremplissage s’allonge ou si le cache du décodage se remplit ?",
    definition: "Le Planner de NVIDIA Dynamo est un composant facultatif qui calcule des effectifs de workers. Selon son mode, il dimensionne un groupe agrégé ou les groupes de préremplissage et de décodage séparément. Le mode consultatif, advisory, publie ses recommandations pendant que les effectifs restent fixes.",
    steps: [
      { label: "Choisir l’objectif", detail: "La cible load utilise des seuils explicites de tokens en file pour le préremplissage et d’utilisation du cache pour le décodage. La cible sla vise des délais donnés pour le premier token (TTFT) et entre tokens successifs (ITL). Elle dépend d’un modèle de performance et des métriques requises." },
      { label: "Lire les signaux du moteur", detail: "Les ForwardPassMetrics (FPM) sont des observations par itération du moteur. La méthode fondée sur la charge consomme leurs données via le plan d’événements. Pour interpréter une occupation de cache, il faut aussi connaître la capacité du worker. Cette méthode accepte plusieurs stratégies de routage." },
      { label: "Vérifier la place disponible", detail: "Une recommandation de réplique doit respecter les effectifs minimaux et le budget de GPU. Si le groupe D utilise deux GPU par réplique, un GPU libre ne suffit pas pour l’agrandir. Une demande de création, son acceptation par le contrôleur et la disponibilité du moteur sont trois événements distincts." },
      { label: "Identifier le contrôleur", detail: "L’environnement Kubernetes documenté par Dynamo agit sur une ressource DynamoGraphDeployment. Dans le périmètre de l’atlas, KServe est obligatoire. Il faut identifier le contrôleur qui possède réellement les effectifs avant d’interpréter une recommandation du Planner comme une capacité disponible.", lesson: "kserve" },
    ],
    example: "Avec 2 workers P à 1 GPU et 2 workers D à 2 GPU, 6 GPU sont affectés. Un troisième D porterait le total à 8. Un budget de 8 rend ce changement arithmétiquement possible. Un budget de 7 laisse un GPU inutilisable pour cette réplique entière.",
    caveat: "La pression du cache n’est pas à elle seule une mesure du délai entre tokens. Un retrait peut aussi interrompre des requêtes en cours. Les FPM disponibles, les seuils, le temps de démarrage et le propriétaire des répliques conditionnent l’interprétation du calcul.",
    aliases: ["Dynamo Planner", "autoscaling", "ForwardPassMetrics", "dimensionnement dynamique", "advisory"],
    related: ["nvidia-dynamo", "dynamo-transfert-kv", "kserve", "file-attente", "dynamo-kubernetes-crd"], sources: [plan, fpm, budget],
  },
  {
    id: "dynamo-kubernetes-crd", chapter: "plateforme", title: "CRDs Dynamo (YAML) · agrégé vs désagrégé",
    question: "Quel objet YAML (kind) déclarer sur Kubernetes pour servir en agrégé ou en désagrégé sans conflit avec KServe ?",
    definition: "L’opérateur Kubernetes de NVIDIA Dynamo définit une famille de ressources personnalisées (CRDs) sous nvidia.com/v1beta1 (courante) et v1alpha1/v1beta2. DynamoGraphDeployment (dgd) est le graphe vivant (agrégé : un pool worker ; désagrégé : deux pools prefill et decode). DynamoGraphDeploymentRequest (dgdr) génère un DGD depuis des objectifs TTFT/ITL. DynamoComponentDeployment (dcd) porte un composant, et DynamoGraphDeploymentScalingAdapter (dgdsa) expose /scale pour HPA, KEDA ou le Planner.",
    steps: [
      { label: "Distinguer les 10 CRDs YAML", detail: "En v1.7.1, 10 CRDs Namespaced sous nvidia.com : DGD (nvidia.com/v1beta1, spec.components + podTemplate, remplaçant v1alpha1 spec.services), DGDR (profilage/AIConfigurator), DCD (un rôle), DGDSA (/scale), DynamoWorkerMetadata (découverte avec EndpointSlice), DynamoModel, DynamoPoolRelay, Candidate/Run (v1beta2) et LPXGraphDeployment (généré par l’opérateur). OperatorConfiguration est un fichier --config/ConfigMap, pas une CRD." },
      { label: "Choisir agrégé ou désagrégé", detail: "En agrégé (type: worker), un seul pool exécute préremplissage et décodage : zéro transfert KV, aucun RDMA requis. En désagrégé v1beta1, type: prefill et type: decode sont des types natifs (subComponentType était l’ancien contournement v1alpha1). Sous vLLM v1.7.1, --disaggregation-mode exige en plus --kv-transfer-config explicite (NixlConnector kv_producer / kv_consumer), sinon le démarrage lève ValueError." },
      { label: "Ordonnancer le multi-nœuds", detail: "Si un worker dépasse un nœud, l’opérateur exige Grove (par défaut, générant des PodCliqueSet avec KAI Scheduler pour le gang scheduling et les stratégies RollingRecreate, Coherent ou OnDelete) ou LeaderWorkerSet (LWS). Sans l’un des deux, l’opérateur renvoie une erreur bloquante." },
      { label: "Respecter la frontière KServe", detail: "Dans notre infrastructure, KServe (InferenceService / LLMInferenceService) est obligatoire. Ne jamais laisser KServe et l’opérateur Dynamo réconcilier en parallèle les mêmes effectifs de pods : clarifier quel contrôleur possède le cycle de vie des workers.", lesson: "kserve" },
    ],
    example: "Passer d’un DGD v1beta1 agrégé à un DGD désagrégé remplace type: worker par deux composants (type: prefill et type: decode) portant le même --model, le même dtype KV, --disaggregation-mode et — sous vLLM v1.7.1 — --kv-transfer-config explicite (kv_producer / kv_consumer). L’opérateur injecte déjà 8Gi de /dev/shm par défaut, relevables via sharedMemorySize: 16Gi.",
    caveat: "Vérifier les versions CRD réellement installées (kubectl get crd dynamographdeployments.nvidia.com) : v1beta1 utilise spec.components[].type et sharedMemorySize (scalaire), alors que l’ancien v1alpha1 utilisait spec.services, subComponentType et sharedMemory.size (la forme sharedMemory: 16Gi est invalide dans les deux).",
    figures: [figPlans],
    aliases: ["DynamoGraphDeployment", "DGD", "DGDR", "DCD", "DGDSA", "Grove", "LeaderWorkerSet", "agrégé", "désagrégé"],
    related: ["nvidia-dynamo", "kserve", "ressource-kserve", "dynamo-planificateur", "dynamo-protocoles-reseau", "dynamo-memoire-stockage"],
    sources: [k8sIntro, dgdRef, dgdrRef, fullApi, crdBases, disaggK8s, installDyn, multinode],
  },
  {
    id: "dynamo-memoire-stockage", chapter: "plateforme", title: "RAM directe, stockage direct (GDS) et KV offloading",
    question: "Comment étendre le cache KV au-delà de la HBM GPU sans saturer le CPU ni le réseau ?",
    definition: "Dans la terminologie KVBM (KV Block Manager) de Dynamo, les préfixes débordant la HBM GPU (G1) peuvent être déchargés vers la RAM hôte épinglée (G2, dite L1 sous LMCache ou CPU_PINNED sous HiCache), le NVMe local ou GPUDirect Storage (G3) et le stockage partagé ou objet (G4). NIXL unifie VRAM, DRAM, fichiers, blocs NVMe-oF et objets S3 derrière une seule API asynchrone.",
    steps: [
      { label: "RAM directe (G2) : choisir un seul connecteur", detail: "LMCacheConnectorV1 (vLLM) décharge dans la RAM locale du pod (limits.memory). LMCacheMPConnector partage un pool RAM par nœud avec un DaemonSet LMCacheEngine via CUDA IPC inter-pods, mais impose hostIPC: true, securityContext.runAsUser: 0, sharedMemorySize: \"0\" et cert-manager. SGLang HiCache isolé utilise --hicache-storage-backend nixl ; FlexKV (expérimental) couvre RAM/SSD. Ces connecteurs sont mutuellement exclusifs par worker." },
      { label: "Stockage direct (G3) : GPUDirect Storage et io_uring", detail: "Avec GPUDirect Storage (GDS / cuFile), le contrôleur NVMe ou le système de fichiers parallèle (Lustre, WEKA) transfère les blocs directement vers la HBM GPU par DMA, sans passer par le cache de pages OS ni les tampons CPU. Dans NIXL, une paire VRAM ↔ fichier/PFS sélectionne le plugin GDS ; sans pilote nvidia-fs, le transfert repasse par POSIX/CPU ou io_uring (FlexKV)." },
      { label: "Stockage partagé (G4) : Mooncake et poids RWX", detail: "Pour le routage sensible aux niveaux sur pool partagé Mooncake avec SGLang HiCache, les workers doivent utiliser --hicache-storage-backend mooncake (+ --hicache-storage-backend-extra-config) et la façade DYN_SHARED_CACHE_TYPE=hicache + DYN_MOONCAKE_KV_EVENTS_ENDPOINT (nixl ne sert qu’en mono-worker). Séparément, poids modèles et compilations reposent sur des PVC ReadWriteMany rapides (Lustre, EFS)." },
      { label: "Arbitrer lecture distante vs recalcul", detail: "Décharger un bloc n’est rentable que si le temps de lecture (G2 PCIe/C2C, G3 NVMe/GDS ou G4 réseau) reste nettement inférieur au temps de préremplissage évité sur GPU, compte tenu de la contention multi-réplicas.", lesson: "taille-cache-kv" },
    ],
    example: "Sur un worker vLLM avec 20 Go de cache CPU LMCache (lmcache.max_local_cpu_size: 20), le pod Kubernetes doit réserver au moins 30 à 40 Gio de limits.memory pour héberger le pool KV hôte plus l’empreinte normale du moteur et de Python.",
    caveat: "Empiler deux connecteurs KV sur un même worker n’est pas supporté. Avec LMCache MP, le tag serveur LMCacheEngine doit correspondre exactement au protocole filaire de l’image vLLM, et les relâchements de sécurité (hostIPC: true, runAsUser: 0, sharedMemorySize: \"0\") doivent être approuvés par l’exploitant du cluster.",
    figures: [figPlans],
    aliases: ["Direct RAM", "Direct Storage", "GPUDirect Storage", "GDS", "KVBM", "LMCache", "LMCache MP", "HiCache", "FlexKV", "CUDA IPC"],
    related: ["nvidia-dynamo", "dynamo-transfert-kv", "dynamo-routage-kv", "dynamo-protocoles-reseau", "hbm", "cache-prefixe", "volume-persistant"],
    sources: [kvOffload, lmcacheMp, sglHicache, nixlArch, storageRef],
  },
  {
    id: "dynamo-protocoles-reseau", chapter: "plateforme", title: "Plans de communication et protocoles réseau Dynamo",
    question: "Pourquoi deux pods P et D sur le même nœud 8×GPU peuvent-ils chuter de 200 à 500× sur TCP sans aucune erreur NIXL ?",
    definition: "NVIDIA Dynamo sépare quatre plans indépendants : Découverte (DynamoWorkerMetadata + EndpointSlice sur Kubernetes, ou etcd), Requêtes RPC (TCP direct par défaut ou NATS, encodage msgpack/json), Événements asynchrones (ZeroMQ par défaut ou NATS pour les blocs KV et métriques FPM) et Données KV haute vitesse via NIXL (UCX par défaut : NVLink/IMEX → InfiniBand/RoCE RDMA → TCP ; ou backend LIBFABRIC explicite pour AWS EFA).",
    steps: [
      { label: "Séparer contrôle, événements et données", detail: "Les métadonnées de rendez-vous NIXL (descripteurs de blocs) circulent sur le plan Requêtes (DYN_REQUEST_PLANE=tcp|nats). Les mises à jour de cache KV et métriques FPM empruntent le plan Événements (DYN_EVENT_PLANE=zmq|nats). Les tenseurs KV volumineux circulent point-à-point sur le plan Données via les connecteurs moteur (NixlConnector, distinct de l’API Python dynamo.nixl_connect pour embeddings multimodaux)." },
      { label: "Hiérarchie UCX vs opt-in AWS EFA", detail: "Sous le backend UCX par défaut, NIXL choisit NVLink/MNNVL (cuda_ipc ou handles IMEX), puis GPUDirect RDMA sur InfiniBand/RoCEv2 (rc_mlx5 + GDRCopy), puis TCP (tcp/eth0 : 200–500× plus lent, ~98 s contre 200–500 ms). AWS EFA n’est PAS auto-sélectionné par UCX (qui replierait sur TCP ~100 s) : il exige une image construite pour EFA (--make-efa), un opt-in explicite LIBFABRIC, FI_PROVIDER=efa et privileged: true (IPC_LOCK seul échoue en EFAULT)." },
      { label: "Déjouer le piège Kubernetes intra-nœud", detail: "Par défaut, deux pods distincts sur le même nœud n’ont ni le même espace PID ni la visibilité sur le GPU pair : CUDA IPC échoue déjà sous UCX 1.22.0 (broché par Dynamo v1.7.1) et UCX 1.23 (openucx/ucx#11514) formalise ce blocage hors handles IMEX. Côté /dev/shm, un pod K8s/KServe nu est plafonné à 64 Mio (échec d’init NIXL sans emptyDir) ; l’opérateur Dynamo injecte 8Gi par défaut, relevables via sharedMemorySize: 16Gi." },
      { label: "Vérifier le transport effectif", detail: "Sous UCX, activer temporairement UCX_PROTO_INFO=y sur decode : cuda_ipc confirme NVLink/PCIe, rc_mlx5 confirme IB/RoCE RDMA, tcp/eth0 trahit un repli TCP. En IB/RoCE multi-nœuds, prévoir la ressource RDMA, nvidia-peermem/dma-buf et IPC_LOCK (inutile si containerd/kubelet fixe LimitMEMLOCK=infinity). Sous AWS EFA, vérifier « Backend LIBFABRIC was instantiated » et la télémétrie NIXL plutôt que UCX_PROTO_INFO.", lesson: "rdma-gpudirect" },
    ],
    example: "Sur deux pods par défaut placés sur un même nœud 8×GPU sans RDMA ni opt-in hostPID+privileged, le journal UCX_PROTO_INFO=y affiche « intra-node ... software emulation | tcp/eth0 » : le transfert KV passe par Ethernet logiciel malgré le NVLink physique.",
    caveat: "L’opt-in NVLink inter-pods intra-nœud (et AWS EFA via LIBFABRIC) exige privileged: true (plus hostPID: true et un initContainer réépinglant CUDA_VISIBLE_DEVICES pour NVLink). Ce compromis de sécurité doit être validé par l’administrateur du cluster ; en multi-nœuds, seul RDMA, EFA/LIBFABRIC ou MNNVL/IMEX fonctionne.",
    figures: [figPlans],
    aliases: ["NIXL", "UCX", "libfabric", "InfiniBand", "RoCE", "AWS EFA", "ZMQ", "NATS", "etcd", "UCX_PROTO_INFO", "sharedMemorySize"],
    related: ["nvidia-dynamo", "dynamo-transfert-kv", "dynamo-kubernetes-crd", "dynamo-memoire-stockage", "infiniband-nvidia", "rdma-gpudirect", "nvlink"],
    sources: [arch, disaggK8s, rdmaRef, efaAws, nixlConn, nixlArch],
  },
]

const affectation = (titre: string, destinations: string[], entrees: string[]): Visual =>
  lanes(titre, [["Requête", "R1", "R2", "R3", "R4"], ["Entrée (tokens)", ...entrees], ["Destination", ...destinations]])

const cout = (chargeA: number, creditA: number): Visual =>
  matrix("Score projeté pour 8 blocs entrants", ["Actifs P", "Préfixe crédité", "Coût P", "Coût D", "Total"], [
    ["Worker A", String(chargeA), String(creditA), String(chargeA + 8 - creditA), "8", hi(String(chargeA + 16 - creditA))],
    ["Worker B", "0", "2", "6", "8", hi("14")],
  ])

const tempsCopie = (debit: number): Visual => {
  const ms = 125 / debit
  return { kind: "timeline", title: "Copie bloquante dans le modèle pédagogique", unit: "ms", end: 22,
    lanes: [
      { label: "P · calcul", spans: [{ start: 0, end: 4, label: "KV prêt", tone: "accent" }] },
      { label: "Lien", spans: [{ start: 4, end: 4 + ms, label: "128 Mio", tone: "amber" }] },
      { label: "D · calcul", spans: [{ start: 4 + ms, end: 6 + ms, label: "Pas D", tone: "green" }] },
    ] }
}

const places = (plafond: number): Visual =>
  matrix("GPU affectés avant et après l’ajout envisagé", ["Groupe P", "Groupe D", "Total", "Marge"], [
    ["2 P + 2 D", "2 × 1", "2 × 2", "6 GPU", String(plafond - 6) + " GPU"],
    ["2 P + 3 D", "2 × 1", "3 × 2", "8 GPU", hi(plafond === 8 ? "0 GPU" : "−1 GPU", plafond === 8 ? "green" : "red")],
  ])

export const cases: Record<string, CaseStudy> = {
  "nvidia-dynamo": caseFrom(arch, {
    title: "Compter les requêtes puis les tokens par instance",
    simple: "Deux moteurs reçoivent chacun deux conversations. L’un peut néanmoins traiter beaucoup plus de texte.",
    application: ["Distribution cyclique dans la façade", "Le mode round-robin distribue les requêtes entre les instances admissibles. Une arrivée de longs prompts aux mêmes positions dans le cycle peut concentrer les tokens sur une instance."],
    realSource: front,
    setup: "Scénario construit. A et B servent le même modèle en mode agrégé. On fixe le premier tour à A et on compte les tokens de quatre entrées. Les requêtes ne sont ni divisées ni répétées. Les durées de calcul et les sorties restent inconnues.",
    states: [
      state("Long, court, long, court", affectation("Même nombre de requêtes", ["A", "B", "A", "B"], ["256", "16", "256", "16"]), "Additionner les colonnes affectées au même destinataire.", "A reçoit 512 tokens et B 32, soit seize fois moins. Chaque worker reçoit exactement deux requêtes."),
      state("Ordre d’arrivée modifié", affectation("Les tailles changent de place", ["A", "B", "A", "B"], ["256", "16", "16", "256"]), "Permuter R3 et R4 sans changer les longueurs présentes dans le lot ni la règle de routage.", "A et B reçoivent 272 tokens chacun. Une différence de deux positions dans la trace supprime ici le déséquilibre d’entrée."),
      state("Seul A est admissible", affectation("Après retrait confirmé de B", ["A", "A", "A", "A"], ["256", "16", "16", "256"]), "Reprendre la seconde trace après que la découverte a signalé le retrait de B, avant l’arrivée de R1.", "A reçoit les quatre requêtes et les 544 tokens. Une politique de distribution travaille sur les destinations effectivement admissibles."),
    ],
    insight: "Pour interpréter une distribution par worker, conserver la liste des instances au moment de la décision, les longueurs et l’ordre des arrivées. Les temps d’attente et les vitesses d’exécution demandent d’autres observations.",
    transfer: ["Le bilan 272 contre 272 établit-il que les utilisateurs obtiennent le premier token au même moment ?", "Il reste à connaître les préfixes réutilisés, les files, les tailles des lots et le calcul de chaque requête. Deux sommes d’entrée identiques ne donnent pas deux chronologies identiques."],
    terminal: { navTitle: "Options de la façade", title: "Lire les options de la façade Dynamo", language: "Shell",
      snippet: "python3 -m dynamo.frontend --help", expected: "Dans un environnement contenant la façade Dynamo 1.7.1 et ses dépendances, l’aide décrit notamment --router-mode.",
      why: "Le module construit l’analyseur d’arguments de la façade avec FrontendArgGroup. La commande affiche l’aide. Elle permet de vérifier les noms d’options dans l’environnement effectivement installé.", source: ref("ACA-EXEC-DYNAMO-CLI", "parse_args, construction de l’analyseur argparse.") },
  }),
  "dynamo-routage-kv": caseFrom(score, {
    title: "Quel worker gagne si six blocs sont réutilisables sur A ?",
    simple: "B doit recalculer plus de tokens que A, mais sa file peut être suffisamment courte pour obtenir un meilleur score.",
    application: ["DefaultScorer dans le routeur de Dynamo", "La branche ordinaire additionne préremplissage pondéré, décodage projeté et éventuel coût par requête. Le calcul ci-dessous fixe les coefficients pour suivre la décision sans profiler de GPU."],
    setup: "Deux workers admissibles, même modèle, blocs de 16 tokens, entrée de 128 tokens. Coefficient de préremplissage et crédit des blocs GPU égaux à 1, aucun crédit hôte ou disque, aucune pénalité supplémentaire. On suppose le coût de décodage projeté égal à 8 pour les deux et la température de sélection nulle.",
    states: [
      state("A disponible", cout(0, 6), "A peut éviter 6 × 16 = 96 tokens, B seulement 2 × 16 = 32. Soustraire les préfixes des huit blocs entrants, puis ajouter le terme commun de décodage.", "A obtient 10 et B 14. Le routeur préfère A dans ces hypothèses."),
      state("A déjà chargé", cout(8, 6), "Ajouter 8 blocs de préremplissage actif à A. Le même préfixe reste en cache et B conserve son score.", "A monte à 18, B reste à 14. L’affinité pour un long préfixe peut céder devant la charge existante."),
      state("Éviction reconnue", cout(0, 1), "Revenir à des files vides. Le moteur A a évincé cinq des six blocs de ce préfixe et l’index vient de se mettre à jour.", "Avec un seul bloc encore réutilisable, A atteint 15 contre 14 pour B. Avant l’événement, l’ancien score de 10 pouvait orienter la requête vers A."),
    ],
    insight: "Le point d’égalité se situe à quatre blocs de charge supplémentaire sur A si le reste est identique. Au-delà, B gagne. Un préfixe annoncé constitue un crédit estimé dont une éviction peut changer la valeur.",
    transfer: ["Si cinq blocs ont été évincés mais que l’événement manque, combien de tokens supplémentaires A pourrait-il devoir traiter ?", "Le routeur accorde six blocs alors qu’un seul est encore disponible. À 16 tokens par bloc complet, cela représente 5 × 16 = 80 tokens supplémentaires dans l’exercice."],
    code: python("Recalculer les trois décisions sur CPU", `def cout(actifs, prefixe):
    return max(0, actifs + 8 - prefixe) + 8

for actifs_a, prefixe_a in [(0, 6), (8, 6), (0, 1)]:
    scores = {"A": cout(actifs_a, prefixe_a), "B": cout(0, 2)}
    print(scores["A"], scores["B"], min(scores, key=scores.get))`, "10 14 A\n18 14 B\n15 14 B", "Le script applique les coefficients de l’exercice. La version amont traite aussi d’autres types de cache, les filtres d’admission et la charge de décodage propre à chaque candidat."),
  }),
  "dynamo-transfert-kv": caseFrom(pd, {
    title: "Chronométrer sur le papier la copie de 128 Mio",
    simple: "Une désignation de bloc tient dans un message. Le bloc lui-même peut contenir des millions de valeurs que le processus de décodage doit lire.",
    application: ["Reprise d’une requête avec le connecteur NIXL de vLLM", "Le producteur fournit les paramètres des blocs et le consommateur engage la lecture. Le volume à transférer dépend des parties absentes sur le récepteur et du format effectif du cache."],
    realSource: connector,
    setup: "Trajet fictif sans recouvrement, toutes les données manquent sur D. Les 1 024 positions occupent 128 Mio de KV dense en BF16. À l’origine du diagramme, P commence son calcul de 4 ms. La lecture commence ensuite. Le pas de D prend 2 ms après la copie. Ces deux durées sont imposées pour tracer le chemin critique.",
    states: [
      state("Lien utile à 16 Gio/s", tempsCopie(16), "Convertir 128 Mio en 0,125 Gio puis diviser par 16 Gio/s. Ajouter les 4 ms du calcul P et les 2 ms du pas D.", "La lecture dure 7,8125 ms. Le pas D se termine à 13,8125 ms depuis l’origine choisie."),
      state("Lien utile à 8 Gio/s", tempsCopie(8), "Garder le volume et les temps de calcul. Diviser le débit effectif du transfert par deux.", "La lecture dure 15,625 ms et le pas D se termine à 21,625 ms. Le pas D se termine 7,8125 ms plus tard pour cette requête fictive."),
    ],
    insight: "Si le moteur peut chevaucher une lecture avec du calcul indépendant, la durée de la lecture et sa contribution à la latence peuvent diverger. Il faut aussi un horodatage côté client pour mesurer le délai jusqu’au premier token visible.",
    transfer: ["Si la source stocke le KV en BF16 et que la destination attend du FP8, doubler le débit du lien résout-il la reprise ?", "Le connecteur NIXL étudié dans vLLM 0.33.0 exige le même cache_dtype sur P et D. Un transfert plus rapide ne rend pas les représentations compatibles."],
    code: python("Dériver le volume et le temps de lecture sur CPU", `positions, couches, tetes_kv, dimension = 1024, 32, 8, 128
octets = positions * couches * 2 * tetes_kv * dimension * 2
print(octets // 2**20, "Mio")
for gib_par_s in (16, 8):
    print(1000 * octets / (gib_par_s * 2**30), "ms")`, "128 Mio\n7.8125 ms\n15.625 ms", "Le premier facteur deux compte K et V. Le dernier compte les octets par valeur BF16. La division utilise des unités binaires de bout en bout."),
  }),
  "dynamo-planificateur": caseFrom(plan, {
    title: "Un troisième worker D tient-il dans le budget ?",
    simple: "Un worker D mobilise ici deux GPU ensemble. Après avoir servi le groupe P, le reste du budget doit pouvoir contenir des répliques D entières.",
    application: ["Planificateur en mode consultatif", "Le Planner peut calculer puis publier un effectif recommandé. Ses données de charge et ses contraintes d’allocation permettent d’expliquer un écart entre pression observée, effectif souhaité et effectif disponible."],
    setup: "Exercice de faisabilité. On suppose que le signal du groupe D motive l’étude d’une réplique supplémentaire. L’origine exacte de la proposition est hors du calcul. Deux P occupent chacun 1 GPU et doivent rester disponibles. Chacun des deux D actuels utilise 2 GPU. Les workers sont homogènes au sein de leur groupe.",
    states: [
      state("Budget de huit GPU", places(8), "Soustraire les deux GPU réservés à P. Avec six GPU pour D, diviser par deux puis prendre la partie entière.", "La limite arithmétique est trois D. Le passage de deux à trois est compatible avec ce budget. La disponibilité réelle dépend encore du placement et du démarrage."),
      state("Budget de sept GPU", places(7), "Après les deux P il reste cinq GPU. Deux répliques D en occupent quatre et la troisième demanderait un sixième GPU dans le groupe D.", "La limite arithmétique reste deux D. Le GPU restant ne forme pas une réplique. Le mode consultatif permet d’examiner cet écart sans changer les effectifs."),
    ],
    insight: "Les effectifs et les largeurs de parallélisme doivent être lus ensemble. Une mémoire KV occupée à 90 % invite à examiner la pression du groupe D. Elle n’alloue aucune ressource à elle seule.",
    transfer: ["Le budget passe de 7 à 8 GPU, mais les horodatages du client restent identiques. Quelles observations manquent ?", "Vérifier le mode consultatif, l’effectif effectivement demandé, le rapprochement par le contrôleur, le placement, le chargement du modèle et la date à laquelle le routeur a vu le nouveau point de service."],
    code: python("Calculer la borne du groupe D sur CPU", `for plafond in (8, 7):
    gpu_apres_prefill = plafond - 2
    replique_max, reste = divmod(gpu_apres_prefill, 2)
    print(plafond, replique_max, reste)`, "8 3 0\n7 2 1", "La sortie donne le budget, le nombre maximal de D et les GPU restants. C’est une borne arithmétique à groupe P fixé, distincte de l’algorithme de décision du Planner."),
  }),
  "dynamo-kubernetes-crd": caseFrom(dgdRef, {
    title: "Comparer un graphe agrégé et un graphe désagrégé sur 8 GPU",
    simple: "Un même budget de 8 GPU peut servir soit 8 répliques agrégées indépendantes, soit deux pools séparés P et D. Les champs YAML changent peu, mais les contraintes réseau et de mémoire partagée changent radicalement.",
    application: ["DynamoGraphDeployment (nvidia.com/v1beta1) sur Kubernetes", "Chaque entrée de spec.components décrit un rôle (frontend, worker agrégé, ou prefill + decode). L’opérateur réconcilie en DCD, Pods ou Grove PodCliqueSet."],
    realSource: disaggK8s,
    setup: "Nœud de 8 GPU B300, modèle de taille 1 GPU (TP1). On compare un DGD agrégé (8 workers) à un DGD désagrégé (3 prefill + 5 decode). On examine les prérequis d’infrastructure de chaque topologie.",
    states: [
      state("Agrégé · 1 pool worker", matrix("DGD agrégé · 8× TP1", ["Composants", "Transfert KV inter-pods", "RDMA / hostPID", "sharedMemorySize"], [
        ["Frontend + worker (×8)", "1 rôle (type: worker)", hi("Aucun", "green"), hi("Non requis", "green"), "8Gi défaut op."],
      ]), "Un même worker traite le prompt puis génère les tokens sur sa propre HBM.", "Topologie la plus simple : pas de copie KV inter-pods, aucun risque de repli TCP."),
      state("Désagrégé · pools P + D", matrix("DGD désagrégé · 3 P + 5 D", ["Composants", "Transfert KV inter-pods", "RDMA / hostPID", "sharedMemorySize"], [
        ["Frontend + prefill (×3) + decode (×5)", "type: prefill / decode + --kv-transfer-config", hi("Obligatoire (NIXL)", "amber"), hi("RDMA ou opt-in NVLink", "amber"), hi("8Gi défaut · 16Gi marge", "amber")],
      ]), "Séparer P et D isole l’ITL des rafales de longs prompts, au prix d’un lien KV rapide.", "Sous vLLM v1.7.1, omettre --kv-transfer-config lève ValueError ; sans RDMA ni opt-in NVLink, le repli TCP détruit le gain."),
    ],
    insight: "Ne désagréger que lorsque les longs prompts dégradent l’ITL de décodage et qu’un tissu RDMA (IB/RoCE/EFA) ou MNNVL/IMEX est vérifié. Sous KServe, clarifier quel contrôleur possède les effectifs.",
    transfer: ["Pourquoi créer un DynamoGraphDeploymentScalingAdapter (DGDSA) au lieu de pointer HPA directement sur le DGD ?", "Parce qu’un DGD contient plusieurs pools (frontend, prefill, decode) : chaque DGDSA expose un sous-recours /scale ciblant un composant précis sans réécrire tout le graphe."],
    terminal: { navTitle: "Inspecter les CRDs Dynamo", title: "Vérifier les versions CRD et les graphes DGD actifs", language: "Shell",
      snippet: "kubectl get crd | grep nvidia.com\nkubectl get dgd,dgdr,dcd,dgdsa -A",
      expected: "Liste les CRDs installés (dynamographdeployments.nvidia.com, etc.) et l’état des graphes, requêtes d’intention, composants et adaptateurs de mise à l’échelle.",
      why: "Permet de confirmer si le cluster sert nvidia.com/v1beta1 ou l’ancien v1alpha1, et si KServe ou l’opérateur Dynamo possède les workloads actifs.", source: fullApi },
  }),
  "dynamo-memoire-stockage": caseFrom(kvOffload, {
    title: "Dimensionner la RAM hôte et comparer le débit des niveaux G1 → G4",
    simple: "Chaque niveau de la hiérarchie mémoire offre plus de capacité mais une bande passante plus faible. Un déchargement n’accélère le TTFT que si le temps de lecture du bloc évité bat son temps de recalcul sur GPU.",
    application: ["Hiérarchie G1 HBM → G2 RAM directe → G3 NVMe/GDS → G4 Stockage partagé", "NIXL sélectionne UCX entre VRAM et DRAM, et GPUDirect Storage (GDS) entre VRAM et NVMe/PFS pour éviter les copies CPU."],
    realSource: nixlArch,
    setup: "Un préfixe réutilisable pèse 512 Mio de KV cache (0,5 Gio). On compare son temps de transfert théorique selon le niveau où il réside (sans recouvrement ni contention) face à un préremplissage GPU de 80 ms.",
    states: [
      state("G2 · RAM hôte directe (PCIe / C2C)", bars("Durée de lecture de 512 Mio selon le débit effectif", "ms", 100, [
        ["G2 RAM épinglée (40 Gio/s)", 12.5, "green"], ["Recalcul prefill GPU (référence)", 80, "amber"],
      ]), "Diviser 0,5 Gio par 40 Gio/s : 12,5 ms de DMA direct contre 80 ms de recalcul.", "Net gain de TTFT, à condition de provisionner limits.memory = moteur + cache hôte."),
      state("G3 NVMe/GDS vs G4 réseau lent", bars("Durée de lecture de 512 Mio depuis le stockage", "ms", 260, [
        ["G3 NVMe local via GDS (12 Gio/s)", 41.7, "green"], ["Recalcul prefill GPU (référence)", 80], ["G4 stockage saturé (2 Gio/s)", 250, "red"],
      ]), "Comparer 0,5 / 12 = 41,7 ms (GDS direct) à 0,5 / 2 = 250 ms (stockage saturé).", "Sous un stockage partagé saturé à 2 Gio/s, recharger le KV est 3× plus lent que recalculer le prompt."),
    ],
    insight: "Un grand cache disque ne garantit jamais une baisse de TTFT : il faut que la bande passante par requête du niveau G2/G3/G4 dépasse le rapport (octets KV / temps de préremplissage économisé).",
    transfer: ["Peut-on activer LMCacheConnectorV1 et FlexKVConnectorV1 en même temps sur un worker vLLM pour cumuler RAM et SSD ?", "Non : la documentation Dynamo précise explicitement que LMCache, LMCache MP, FlexKV et SGLang HiCache sont des alternatives par worker, pas des couches à empiler."],
    code: python("Calculer le seuil de rentabilité d’un niveau mémoire", `kv_gib = 0.5  # 512 Mio de préfixe KV
prefill_ms = 80.0
seuil_gib_s = kv_gib / (prefill_ms / 1000.0)
print(f"Débit minimal rentable : {seuil_gib_s:.2f} Gio/s")
for nom, debit in [("G2 RAM (40)", 40.0), ("G3 GDS (12)", 12.0), ("G4 lent (2)", 2.0)]:
    ms = 1000.0 * kv_gib / debit
    print(f"{nom}: {ms:.1f} ms -> {'gain' if ms < prefill_ms else 'perte'}")`,
      "Débit minimal rentable : 6.25 Gio/s\nG2 RAM (40): 12.5 ms -> gain\nG3 GDS (12): 41.7 ms -> gain\nG4 lent (2): 250.0 ms -> perte",
      "Donne la règle de décision quantitative : tout niveau sous 6,25 Gio/s utiles par requête coûte ici plus cher que le recalcul GPU."),
  }),
  "dynamo-protocoles-reseau": caseFrom(rdmaRef, {
    title: "Diagnostiquer un repli TCP silencieux entre pods P et D",
    simple: "NIXL ne renvoie pas d’erreur si l’isolation Kubernetes bloque CUDA IPC et qu’aucune ressource RDMA n’est demandée : il bascule silencieusement sur TCP, multipliant le TTFT par 200 à 500.",
    application: ["Sélection de transport UCX / NIXL sur Kubernetes", "Activer UCX_PROTO_INFO=y dans les workers révèle immédiatement si la lecture KV utilise cuda_ipc (NVLink/PCIe), rc_mlx5 (IB/RoCE RDMA) ou tcp/eth0 (repli logiciel)."],
    realSource: disaggK8s,
    setup: "Transfert d’un préfixe long de 2 Gio de KV cache entre un pod prefill et un pod decode. On compare les trois transports observables dans les journaux UCX_PROTO_INFO=y.",
    states: [
      state("Chemin nominal · NVLink ou RDMA", bars("Temps de copie pur de 2 Gio selon le transport NIXL", "ms", 100, [
        ["NVLink / MNNVL (cuda_ipc · 200 Gio/s)", 10, "green"], ["InfiniBand / RoCE (rc_mlx5 · 40 Gio/s)", 50, "green"],
      ]), "2 Gio à 200 Gio/s prennent 10 ms ; sur un rail IB 400 Gb/s utile (~40 Gio/s), 50 ms sans copier par le CPU.", "La désagrégation P/D reste largement sous les budgets TTFT interactifs."),
      state("Repli silencieux · tcp/eth0", bars("Même 2 Gio après repli TCP (sans RDMA ni hostPID)", "ms", 2200, [
        ["RDMA rc_mlx5 (40 Gio/s)", 50, "green"], ["Repli tcp/eth0 (~1 Gio/s)", 2000, "red"],
      ]), "Deux pods par défaut sur un même nœud sans IMEX ni RDMA basculent sur tcp/eth0 : la copie bondit à 2 000 ms (et dépasse souvent le timeout KV).", "Sans vérification UCX_PROTO_INFO=y, on croit mesurer NVLink alors qu’on mesure Ethernet TCP."),
    ],
    insight: "En Kubernetes, la colocalisation sur le même nœud ne donne pas automatiquement NVLink entre pods (CUDA IPC échoue déjà sous UCX 1.22.0 entre espaces PID isolés et GPU masqués ; UCX 1.23 formalise ce contrôle hors IMEX). Vérifier le transport réel avant tout benchmark P/D.",
    transfer: ["Si je fixe UCX_TLS=cuda_ipc sur deux pods par défaut sans hostPID ni IMEX, la copie passe-t-elle sur NVLink ?", "Non : la documentation Dynamo précise explicitement que forcer UCX_TLS ne contourne ni l’isolation PID ni la visibilité GPU ; il faut RDMA (avec IPC_LOCK), IMEX/MNNVL, ou l’opt-in hostPID+privileged."],
    terminal: { navTitle: "Diagnostiquer le transport UCX", title: "Vérifier cuda_ipc vs rc_mlx5 vs tcp/eth0 sur le pod decode", language: "Shell",
      snippet: "kubectl logs <decode-worker-pod> | grep -E \"intra-node|inter-node|cuda_ipc|tcp/|rc_mlx5\"",
      expected: "Avec UCX_PROTO_INFO=y temporairement activé, affiche le protocole effectivement retenu pour la lecture KV : cuda_ipc (NVLink/PCIe), rc_mlx5 (RDMA) ou tcp/eth0 (repli lent à corriger).",
      why: "Commande exacte du guide de désagrégation NVIDIA Dynamo ; retirer UCX_PROTO_INFO=y après diagnostic pour éviter le surcoût de journalisation.", source: disaggK8s },
  }),
}

export const guides: Record<string, VisualGuide> = {
  "nvidia-dynamo": {
    title: "Suivre une requête depuis la découverte de A et B", source: arch,
    steps: [
      { label: "Découvrir", visual: matrix("État du registre à deux instants fictifs", ["Même modèle", "Opération", "Avant R1", "Après retrait"], [
        ["Instance A", "M", "generate", hi("présente", "green"), hi("présente", "green")],
        ["Instance B", "M", "generate", hi("présente", "green"), hi("retirée", "muted")],
      ]), explanation: "La découverte décrit les instances qui exposent l’opération du modèle M dans l’espace de noms observé. L’appartenance au registre peut changer entre deux requêtes. Le contenu des caches de A et B relève d’autres événements." },
      { label: "Choisir la destination", visual: affectation("Quatre décisions lorsque A et B sont admissibles", ["A", "B", "A", "B"], ["256", "16", "256", "16"]),
        explanation: "La façade prépare les identifiants de tokens. Le routeur cyclique de l’exercice a pour prochain destinataire A. Il affecte toute la première entrée à A, puis toute la deuxième à B. C’est le moteur choisi qui ordonne le calcul de ses requêtes sur GPU." },
      { label: "Suivre le retour", visual: lanes("Une sortie de R1, valeurs illustratives", [
        ["Instance A", "produit ID 42", "produit ID 17", hi("fin", "green")],
        ["Façade", "décode 42", "décode 17", "clôt le flux"],
        ["Client", "fragment de texte", "suite du texte", "réponse complète"],
      ]), explanation: "Les trois lignes suivent les données de génération dans le chemin texte choisi. Un fragment reçu peut regrouper plusieurs tokens. Le diagramme montre la circulation des données et n’impose aucune correspondance générale entre fragment HTTP et token." },
      { label: "Vérifier la répartition", visual: bars("Tokens d’entrée distribués pendant les quatre arrivées", "tokens", 544, [["Worker A", 512], ["Worker B", 32, "amber"]]),
        explanation: "Les compteurs 512 et 32 décrivent l’entrée distribuée. Pour expliquer le temps de calcul, il faudrait encore connaître le partage des préfixes, les lots, la durée de génération et le temps passé en file." },
    ],
  },
  "dynamo-routage-kv": {
    title: "Du préfixe annoncé au choix d’un worker", source: router,
    steps: [
      { label: "Aligner les blocs", visual: lanes("Un symbole représente un bloc complet de 16 tokens", [
        ["Entrée", "a", "b", "c", "d", "e", "f", "g", "h"],
        ["Préfixe de A", hi("a"), hi("b"), hi("c"), hi("d"), hi("e"), hi("f"), "·", "·"],
        ["Préfixe de B", hi("a"), hi("b"), "·", "·", "·", "·", "·", "·"],
      ]), explanation: "Les huit blocs appartiennent à une seule suite. Les six premiers sont annoncés sur A et les deux premiers sur B. Une position commune située après une divergence ne prolonge plus le préfixe réutilisable de cette requête." },
      { label: "Comptabiliser le travail", visual: cout(8, 6), explanation: "Avec huit blocs actifs sur A, son terme de préremplissage vaut 8 + 8 − 6 = 10. Sur B, il vaut 0 + 8 − 2 = 6. Le terme de décodage identique ajoute huit à chaque score. B obtient le plus faible total." },
      { label: "Trouver le seuil", visual: matrix("Scores à différents niveaux de préremplissage déjà affecté à A", ["0 bloc", "3 blocs", "4 blocs", "5 blocs", "8 blocs"], [
        ["A", "10", "13", "14", "15", "18"], ["B", "14", "14", "14", "14", "14"],
        ["Minimum", hi("A"), hi("A"), "égalité", hi("B", "green"), hi("B", "green")],
      ]), explanation: "Quatre blocs d’affinité supplémentaires sur A compensent exactement quatre blocs de travail supplémentaire au coefficient choisi. À égalité, ce calcul ne départage personne. Augmenter le crédit unitaire du préfixe favoriserait A. Un coût de décodage supérieur sur A favoriserait B." },
      { label: "Retrouver une éviction", visual: lanes("Récupération d’un événement manquant, scénario par rang", [
        ["Worker A", "n° 40 · ajout", "n° 41 · éviction", "n° 42 · ajout", "historique du rang"],
        ["Routeur", "admet 40", hi("41 manquant", "amber"), "repère le trou", hi("reprend depuis 41", "green")],
      ]), explanation: "L’événement 42 révèle le trou dans les numéros. Le routeur peut demander la suite depuis 41. Si l’historique a expiré, le worker peut fournir un instantané. Une reprise incomplète peut laisser des indications périmées, donc un crédit de réutilisation trop élevé ou trop faible." },
    ],
  },
  "dynamo-transfert-kv": {
    title: "Du tenseur de cache au premier token observable", source: pd,
    steps: [
      { label: "Compter les valeurs", visual: matrix("Attention dense de l’exercice", ["Composition", "Nombre d’octets"], [
        ["Une tête, un token, une couche", "K et V × 128 × BF16", "512"],
        ["Toutes les têtes de la couche", "8 × 512", "4 096"],
        ["Toutes les couches, un token", "32 × 4 096", "131 072"],
        ["1 024 positions", "1 024 × 131 072", hi("134 217 728")],
      ]), explanation: "En BF16, chaque scalaire occupe deux octets. On somme ici toutes les têtes KV et toutes les couches, une seule fois. Le rang qui déplace telle partie du tenseur dépend du partage réel du modèle." },
      { label: "Distinguer les messages", visual: lanes("Transport de la requête et lecture du cache dans le chemin vLLM/NIXL", [
        ["Routeur", "envoie l’entrée à P", "reçoit les paramètres", "les transmet à D"],
        ["Processus P", "calcule le cache", "publie les emplacements", "garde les blocs accessibles"],
        ["Processus D", "attend le rendez-vous", "reçoit les paramètres", hi("lit les blocs", "green")],
      ]), explanation: "Le routeur relaie la description de la reprise. D peut alors utiliser son connecteur pour lire le contenu distant. Le sens de l’initiation de la copie et les informations échangées appartiennent au protocole choisi." },
      { label: "Chiffrer le lien", visual: bars("Temps de lecture si la totalité des 128 Mio manque sur D", "ms", 16, [["16 Gio/s utiles", 7.8125], ["8 Gio/s utiles", 15.625, "amber"]]),
        explanation: "À débit constant, le temps de lecture est volume ÷ débit. L’allocation de blocs, la préparation des descripteurs, la contention et le temps du modèle peuvent allonger le trajet. Le worker de décodage peut commencer quand les KV et ses autres entrées sont prêts. Pour repérer l’attente due à la copie, comparer son heure de fin à celle des autres prérequis du décodage." },
      { label: "Identifier le premier message", visual: matrix("Retour de P au routeur dans deux gestionnaires Dynamo 1.7.1", ["Génération dans P", "Retour initial sur le chemin étudié"], [
        ["vLLM (mode tokens)", "sortie plafonnée à 1", "identifiants produits et paramètres"],
        ["SGLang (chemin normal)", "premier token échantillonné dans P", hi("liste vide et rendez-vous")],
      ]), explanation: "Dans SGLang, le consommateur peut se préparer pendant que le travail P se poursuit. L’amorçage ne signifie pas que les KV sont déjà utilisables. Il faut distinguer l’échantillonnage, le signal interne et la réception du premier fragment de sortie côté client." },
    ],
  },
  "dynamo-planificateur": {
    title: "Du signal de charge à un effectif réalisable", source: plan,
    steps: [
      { label: "Identifier la pression", visual: matrix("Deux fenêtres illustratives pour les mêmes groupes", ["Fenêtre I", "Fenêtre II", "Unité"], [
        ["File de P", hi("4 096", "amber"), "256", "tokens d’entrée en attente"],
        ["Blocs occupés chez D", "400 / 1 000", hi("900 / 1 000", "amber"), "blocs occupés / capacité"],
      ]), explanation: "Un grand nombre de tokens en file concerne le préremplissage. Dans la deuxième fenêtre, 90 % des blocs sont occupés chez D. En mode load, la signification de ces observations dépend des seuils configurés et des signaux du moteur. Les deux valeurs sont illustratives." },
      { label: "Lire la bonne politique", visual: matrix("Deux configurations documentées du Planner", ["Signaux", "Résultat interprétable"], [
        ["Cible load", "file en tokens et utilisation KV", "décision à partir des seuils"],
        ["Cible sla", "délais cibles, métriques et modèle de performance", "recommandation visant TTFT et ITL"],
        ["Mode advisory", "politique choisie ci-dessus", hi("recommandation publiée")],
      ]), explanation: "La cible d’optimisation et l’exécution de la recommandation sont deux choix distincts. Un routeur KV n’est pas requis pour consommer les FPM des moteurs. Un SLA, ou engagement de niveau de service, apporte des cibles de délais à un modèle de performance dont la disponibilité reste à vérifier." },
      { label: "Réserver les GPU", visual: places(7), explanation: "À budget sept et groupe P fixé, cinq GPU restent pour D. La largeur de deux GPU par D autorise deux répliques, avec un GPU résiduel. Cette borne ne tient pas encore compte de la topologie des GPU restants." },
      { label: "Observer l’effectif servi", visual: lanes("Exemple après relèvement du budget à huit GPU", [
        ["Consultatif", "2 D disponibles", "3 D proposés", "2 D disponibles"],
        ["Changement appliqué", "2 D disponibles", "3ᵉ D en démarrage", hi("3 D si prêt et découvert", "green")],
      ]), explanation: "Le calcul de capacité, le démarrage du modèle et la découverte du worker ont des instants distincts. Pour attribuer une réduction de file à la nouvelle réplique, relever quand elle a effectivement commencé à recevoir des requêtes." },
    ],
  },
  "dynamo-kubernetes-crd": {
    title: "De l’intention DGDR au pod Kubernetes orchestré par Grove", source: dgdRef,
    steps: [
      { label: "Identifier le kind", visual: matrix("Objets clés de l’API nvidia.com/v1beta1 (et v1alpha1)", ["Rôle", "Nom court"], [
        ["DynamoGraphDeployment", "Graphe complet (frontend + workers)", hi("dgd")],
        ["DynamoGraphDeploymentRequest", "Intention SLA → Profiler → DGD", "dgdr"],
        ["DynamoComponentDeployment", "Un composant réconcilié en pods", "dcd"],
        ["DynamoGraphDeploymentScalingAdapter", "Pont /scale pour HPA, KEDA, Planner", "dgdsa"],
        ["DynamoWorkerMetadata (v1alpha1)", "Découverte K8s avec EndpointSlice", "dwm"],
      ]), explanation: "Le DGD est la ressource vivante qui sert le trafic. En v1beta1, spec.components utilise un PodTemplateSpec Kubernetes standard." },
      { label: "Agrégé vs désagrégé", visual: lanes("Deux architectures dans le même kind DGD (v1beta1)", [
        ["Agrégé", "Frontend", hi("type: worker (P+D)", "green"), "zéro copie KV"],
        ["Désagrégé", "Frontend", hi("type: prefill", "amber"), "NIXL (--kv-transfer-config)", hi("type: decode", "green")],
      ]), explanation: "En nvidia.com/v1beta1, type: prefill et type: decode sont des types de premier niveau (subComponentType était l’ancien v1alpha1) ; sous vLLM v1.7.1, --kv-transfer-config explicite est obligatoire en plus de --disaggregation-mode." },
      { label: "Multi-nœuds & KServe", visual: matrix("Orchestration multi-nœuds et propriété des répliques", ["Usage", "Point de vigilance"], [
        ["Grove + KAI Scheduler", "Gang scheduling par PodCliqueSet (défaut)", "Stratégies RollingRecreate / Coherent / OnDelete"],
        ["LeaderWorkerSet (LWS)", "Alternative multi-nœuds", "Erreur opérateur si ni Grove ni LWS"],
        ["KServe (obligatoire ici)", "Contrôleur de service de l’atlas", hi("Éviter double réconciliation", "amber")],
      ]), explanation: "Toujours établir quel contrôleur possède les pods avant de combiner KServe et les opérateurs Dynamo." },
    ],
  },
  "dynamo-memoire-stockage": {
    title: "Suivre un bloc KV évincé de la HBM vers G2, G3 et G4", source: kvOffload,
    steps: [
      { label: "Déborder vers G2 (RAM)", visual: matrix("Connecteurs de RAM hôte directe (mutuellement exclusifs)", ["Moteur", "Mécanisme et prérequis"], [
        ["LMCacheConnectorV1", "vLLM", "RAM locale du pod (limits.memory)"],
        ["LMCacheMPConnector", "vLLM", hi("DaemonSet · hostIPC + runAsUser:0 + shm:\"0\"", "green")],
        ["SGLang HiCache", "SGLang", "nixl (local) ou mooncake (pool partagé)"],
        ["FlexKVConnectorV1", "vLLM (exp.)", "RAM + SSD io_uring + cloud"],
      ]), explanation: "LMCache MP partage un cache RAM par nœud entre pods via CUDA IPC, au prix de hostIPC: true, runAsUser: 0 et sharedMemorySize: \"0\" (plus cert-manager)." },
      { label: "Passer en stockage direct (G3)", visual: lanes("Deux chemins entre NVMe/PFS et HBM GPU", [
        ["Chemin classique (POSIX)", "NVMe", "Cache pages OS", "RAM CPU", "HBM GPU"],
        ["GPUDirect Storage (GDS)", "NVMe / Lustre", hi("DMA direct (cuFile / nvidia-fs)", "green"), "HBM GPU"],
      ]), explanation: "Dans NIXL, le plugin GDS élimine les rebonds par la mémoire CPU pour les échanges VRAM ↔ stockage parallèle." },
      { label: "Séparer poids et KV (G4)", visual: matrix("Deux usages distincts du stockage persistant", ["Type de volume", "Objectif"], [
        ["Poids modèles & kernels", "PVC ReadWriteMany (Lustre, EFS)", "Réduire le démarrage à froid multi-pods"],
        ["Cache KV partagé", "Mooncake / L2 LMCache / S3", "Préremplir une fois, relire si débit > recalcul"],
      ]), explanation: "Valider le débit réel sous montée en charge multi-pods : un stockage lent annule le bénéfice du cache." },
    ],
  },
  "dynamo-protocoles-reseau": {
    title: "Séparer les quatre plans pour ne pas saturer le transfert KV", source: rdmaRef,
    steps: [
      { label: "Isoler les quatre plans", visual: matrix("Transport par plan dans Dynamo 1.7.1", ["Variable / Protocole", "Données transportées"], [
        ["1 · Découverte", "K8s (DWM+EndpointSlice) ou etcd", "Présence et santé des workers"],
        ["2 · Requêtes RPC", "TCP direct (défaut) ou NATS (msgpack/json)", "Tokens, disaggregated_params"],
        ["3 · Événements", "ZMQ (défaut) ou NATS", "Blocs KV (séquencés), métriques FPM"],
        ["4 · Données NIXL", hi("NVLink / IB / RoCE / EFA", "green"), "Tenseurs KV point-à-point zéro-copie"],
      ]), explanation: "Le routeur relaie uniquement les descripteurs sur le plan 2 ; les centaines de Mio de tenseurs circulent directement de worker à worker sur le plan 4." },
      { label: "Éviter le repli TCP", visual: lanes("Conditions pour NVLink CUDA IPC entre deux pods (UCX 1.22 / 1.23)", [
        ["Pod par défaut", "PID isolé", "1 GPU visible", hi("Repli RDMA ou tcp/eth0 (200–500× lent)", "red")],
        ["NVLink / IMEX", "IMEX (NVL72) ou hostPID+privileged", "GPU pair visible", hi("cuda_ipc sur NVLink", "green")],
      ]), explanation: "Les pods par défaut sur un même nœud sans IMEX ne parlent pas CUDA IPC. En multi-nœuds : IB/RoCE (plugin RDMA, IPC_LOCK ou LimitMEMLOCK=infinity, sharedMemorySize: 16Gi) ou AWS EFA (image --make-efa, opt-in LIBFABRIC et privileged: true)." },
      { label: "Prouver le transport", visual: matrix("Lecture des journaux avec UCX_PROTO_INFO=y", ["Symbole observé", "Signification"], [
        ["NVLink / PCIe", hi("cuda_ipc", "green"), "Confirmer NV# via nvidia-smi topo -m"],
        ["InfiniBand / RoCE", hi("rc_mlx5", "green"), "GPUDirect RDMA zéro-copie actif"],
        ["Ethernet logiciel", hi("tcp/eth0", "red"), "Repli lent : vérifier RDMA / IPC_LOCK / shm"],
      ]), explanation: "Retirer UCX_PROTO_INFO=y après vérification pour ne pas alourdir les journaux en production." },
    ],
  },
}
