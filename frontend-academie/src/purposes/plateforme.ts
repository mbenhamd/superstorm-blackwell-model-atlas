import type { Purpose } from '../types'

export const purposes = {
  vllm: {
    why: "Des conversations arrivent pendant que d’autres génèrent encore du texte. À chaque tour, l’ordonnanceur de vLLM choisit les positions qui peuvent avancer ensemble, compte tenu du travail prévu et de la mémoire disponible.",
    use: "Si le premier token tarde, repérer l’arrivée du prompt dans vLLM puis son admission dans un lot. L’intervalle entre les deux révèle une attente dans le moteur.",
    source: "AC-VLLM-ARCH",
  },
  sglang: {
    why: "À chaque tour de dialogue, le client renvoie souvent les messages précédents. SGLang peut reprendre le calcul après le plus long préfixe de tokens dont les clés et valeurs d’attention sont encore disponibles et réutilisables sur cette réplique.",
    use: "Pour deux questions sur le même document, comparer les identifiants de tokens depuis le début. Leur première divergence borne la longueur du préfixe que le cache peut fournir.",
    source: "AC-SGL-PAPER",
  },
  kserve: {
    why: "Disposer des poids et de l’image du moteur laisse deux questions ouvertes. Où lancer le processus et quand pourra-t-il recevoir du trafic ? KServe organise les ressources nécessaires et publie leur état.",
    use: "Dans le tutoriel Qwen, relever la condition Ready de qwen-llm, puis envoyer la question à l’adresse publiée. La première observation renseigne sur le déploiement, la réponse confirme le trajet du client jusqu’au moteur.",
    source: "AC-KSERVE-QWEN-TUTORIAL",
  },
  openshift: {
    why: "Pour servir un modèle, il faut héberger le processus et pouvoir le joindre. OpenShift place les pods sur les nœuds du cluster et fournit les objets réseau qui acheminent les requêtes.",
    use: "Si un pod répond dans le cluster mais que le nom public échoue, repérer le mécanisme d’entrée installé. Dans un déploiement utilisant une Route, on peut suivre sa cible jusqu’au Service.",
    source: "AC-OCP-ARCH",
  },
  argocd: {
    why: "Un dépôt peut contenir plusieurs révisions d’un même service. En comparant les manifestes issus de la révision cible avec les objets du cluster, Argo CD situe l’écart à appliquer.",
    use: "Dans l’exemple guestbook, l’Application indique OutOfSync et le Deployment et le Service apparaissent Missing. La révision a bien été trouvée, mais ses objets restent à créer dans le cluster.",
    source: "AC-ARGO-GUESTBOOK",
  },
  pytorch: {
    why: "Une couche doit pouvoir appliquer les mêmes poids à des entrées différentes et exposer ces poids pour l’apprentissage ou la sauvegarde. Un module PyTorch associe les paramètres au calcul qui les utilise.",
    use: "Pour une projection de 384 vers 128 composantes, suivre la dernière dimension d’une entrée de forme [2, 4, 384]. La sortie attendue [2, 4, 128] conserve les deux premiers axes.",
    source: "AC-TORCH-MODULE",
  },
  checkpoint: {
    why: "Après une interruption d’entraînement, les poids permettent de retrouver les prédictions du modèle, mais le prochain ajustement dépend aussi de l’état de l’optimiseur. Un checkpoint peut conserver les deux.",
    use: "Pour reprendre à la fin d’une époque, retrouver dans la sauvegarde le numéro de l’époque et les états du modèle et de l’optimiseur. Cela précise d’où repartir et quelles valeurs restaurer.",
    source: "AC-TORCH-SAVE",
  },
  "configuration-modele": {
    why: "Avant de charger les poids, il faut savoir quelles projections d’attention construire. La configuration du modèle donne les dimensions attendues, parfois dans une section propre à la partie texte.",
    use: "Dans la configuration Qwen de l’atelier, text_config indique 24 têtes de requête et 4 têtes de clés et valeurs. Leur rapport donne six têtes de requête par tête KV pour l’attention groupée concernée.",
    source: "qwen3.8-27b-CFG",
  },
  "revision-modele": {
    why: "Si une branche évolue entre deux téléchargements, le modèle et son tokenizer peuvent provenir d’états différents du dépôt. Un identifiant de commit complet permet de retrouver les fichiers choisis.",
    use: "Retrouver le tokenizer et le gabarit à partir du dépôt, du commit et des chemins. Pour un même dialogue et avec les mêmes options de gabarit, comparer ensuite les identifiants transmis aux deux moteurs.",
    source: "AC-HF-REV",
  },
  safetensors: {
    why: "Un fichier de poids peut contenir des milliers de tenseurs. L’en-tête Safetensors associe chaque nom à une forme, un type et un intervalle d’octets, ce qui permet d’accéder directement aux valeurs voulues.",
    use: "Pour douze valeurs BF16, vérifier que les deux bornes diffèrent de 24 octets. Pour lire ces octets, compter le déplacement à partir du début de la zone de données, après l’en-tête.",
    source: "AC-SAFETENSORS",
  },
  runtime: {
    why: "Un service KServe a besoin d’un programme qui charge les poids et comprenne les appels du client. L’image et les arguments du runtime déterminent notamment le moteur lancé et le nom de modèle exposé.",
    use: "Dans le tutoriel, le dépôt se nomme Qwen/Qwen2.5-0.5B-Instruct, le service qwen-llm et le client demande qwen. Pour retrouver le dernier nom, lire la valeur de l’argument model_name.",
    source: "AC-KSERVE-QWEN-TUTORIAL",
  },
  "digest-image": {
    why: "Deux démarrages espacés peuvent résoudre le même tag vers des contenus différents. Le digest identifie le manifeste ou l’index d’images effectivement désigné, même si le tag change ensuite.",
    use: "Pour comparer deux conteneurs lancés depuis une image multiarchitecture, relever le digest de l’index, la plateforme de chaque nœud et le manifeste sélectionné. Cela établit quelle variante chacun a reçue.",
    source: "AC-K8S-IMAGE",
  },
  kubernetes: {
    why: "Pendant le remplacement de pods, le nombre de répliques demandé peut dépasser celui qui sert effectivement des clients. Kubernetes conserve la cible déclarée et publie l’avancement du déploiement.",
    use: "Un Deployment demande trois répliques et en signale deux disponibles. Lire aussi le nombre de répliques mises à jour pour savoir si la nouvelle version a déjà commencé à remplacer l’ancienne.",
    source: "AC-K8S-DEPLOY",
  },
  reconciliation: {
    why: "Appliquer une déclaration ne rend pas instantanément ses dépendances disponibles. Chaque contrôleur observe certaines ressources et peut en créer d’autres par l’API pour rapprocher l’état du cluster de la demande.",
    use: "Si le service KServe existe et que son pod attend encore un nœud, consulter les événements de placement du pod. La création a déjà eu lieu et le blocage se situe à l’étape suivante.",
    source: "AC-K8S-CONTROL",
  },
  "ressource-kserve": {
    why: "Pour interpréter les champs d’un service de modèle, il faut connaître le contrat accepté par le cluster. Une définition de ressource personnalisée étend l’API Kubernetes avec un type et ses versions.",
    use: "Dans un manifeste, lire apiVersion et kind avant metadata.name. On peut ainsi vérifier le schéma applicable à un objet nommé sklearn-iris et retrouver cet objet dans son espace de noms.",
    source: "AC-K8S-CRD",
  },
  "noeud-gpu": {
    why: "Le total de GPU libres dans un cluster ne dit pas où placer un pod. L’ordonnanceur doit trouver un nœud qui satisfasse simultanément sa demande de GPU et ses contraintes de placement.",
    use: "Un pod demande huit GPU entiers. S’il en reste quatre sur chacun de deux nœuds, aucun ne convient. Examiner les réservations nœud par nœud explique pourquoi le pod attend.",
    source: "AC-K8S-GPU",
  },
  pod: {
    why: "Un moteur et son conteneur auxiliaire peuvent avoir besoin de communiquer sur la même machine. Les regrouper dans un pod leur donne une adresse IP commune et un espace de ports partagé.",
    use: "Si le second conteneur échoue au démarrage avec un port déjà occupé, vérifier l’adresse et le port d’écoute du premier. Choisir deux ports distincts permet aux deux processus d’écouter dans ce pod.",
    source: "AC-K8S-POD",
  },
  "service-kubernetes": {
    why: "Un client doit pouvoir retrouver le moteur quand un pod est remplacé et change d’adresse. Un Service à sélecteur conserve une destination stable et associe ses ports aux pods dont les étiquettes correspondent.",
    use: "Dans l’exemple Kubernetes, le client vise le port 80 et les pods écoutent sur 9376. Si les bonnes adresses figurent dans les endpoints, vérifier que targetPort mène bien à 9376.",
    source: "AC-K8S-SERVICE",
  },
  "route-openshift": {
    why: "Plusieurs applications peuvent partager un point d’entrée externe. Une Route OpenShift associe un nom d’hôte à un Service et, lorsque le routeur peut lire la requête HTTP, peut aussi sélectionner le chemin.",
    use: "Pour envoyer /test et /docs à des Services différents sur le même hôte, vérifier où TLS se termine. En mode passthrough, le chemin reste chiffré au passage dans le routeur.",
    source: "AC-OCP-ROUTE",
  },
  "sonde-readiness": {
    why: "Un processus peut accepter une connexion alors qu’il charge encore ses poids. Une sonde de readiness reliée à l’état du modèle permet au Service d’attendre qu’il puisse traiter une nouvelle requête.",
    use: "Si une réplique tourne sans recevoir de trafic, vérifier le résultat de sa sonde. Une fois le chargement terminé et le seuil de réussite atteint, elle peut rejoindre les destinations prêtes.",
    source: "AC-K8S-PROBE",
  },
  "sonde-liveness": {
    why: "Un moteur bloqué peut rester présent en mémoire sans jamais progresser. Une sonde de liveness peut détecter cette situation et conduire le kubelet à redémarrer le conteneur selon sa politique.",
    use: "Si des relances surviennent pendant les pics de charge, comparer les échecs de sonde avec les événements de terminaison. Un test qui expire durant un travail normal peut interrompre des requêtes en cours.",
    source: "AC-K8S-PROBE",
  },
  "sonde-demarrage": {
    why: "Charger un grand modèle peut prendre beaucoup plus longtemps que répondre à un test de santé en régime normal. Une startup probe donne un délai à cette initialisation avant d’activer les autres sondes.",
    use: "Si les poids recommencent à se charger à chaque relance, placer les échecs de la sonde sur la chronologie du chargement. On voit alors si le seuil interrompt un démarrage qui progressait.",
    source: "AC-K8S-PROBE",
  },
  "synchro-argo": {
    why: "Une modification dans Git, une suppression dans Git et une modification manuelle sur le cluster appellent des décisions différentes. La politique de synchronisation Argo CD précise quelles corrections automatiser.",
    use: "Un objet retiré du dépôt existe encore après une synchronisation automatique. Examiner l’option prune pour expliquer sa conservation. L’option selfHeal concerne la correction de modifications apportées aux objets sur le cluster.",
    source: "AC-ARGO-SYNC",
  },
  "volume-persistant": {
    why: "Recréer un pod peut obliger à récupérer de nouveau de gros fichiers de poids. Un volume persistant conserve les fichiers indépendamment du pod et une demande de volume, ou PVC, permet de les monter.",
    use: "Lors du remplacement du runtime, retrouver le PVC monté par le nouveau pod, puis vérifier l’empreinte des fichiers. On sait ainsi quel stockage a été réutilisé et quels poids il contient.",
    source: "AC-K8S-VOLUME",
  },
  "requete-jusqu-au-gpu": {
    why: "Le client peut attendre son premier token pendant le routage, dans la file du moteur ou pendant le calcul du prompt. Suivre la même requête à chaque étape permet d’attribuer ce délai.",
    use: "Deux requêtes présentent le même délai total. Si l’une entre tard dans son premier lot et l’autre aussitôt, examiner la file de la première et le temps de calcul de la seconde.",
    source: "AC-DISTSERVE",
  },
  "vllm-engine-core": {
    why: "Deux clients peuvent partager un lot GPU tout en attendant des réponses de longueurs différentes. vLLM conserve un état par requête pour remettre à chacun sa sortie selon le mode de publication choisi.",
    use: "Un client demande uniquement la réponse finale. Si la trace du moteur montre déjà des tokens pour sa requête, le silence côté client peut s’expliquer par ce mode de publication.",
    source: "ACA-EXEC-VLLM-OUTPUT",
  },
  "vllm-budget-iteration": {
    why: "Un prompt peut attendre alors qu’un tour de calcul semble avoir de la place. vLLM limite à la fois le nombre de positions traitées et le nombre de séquences admises.",
    use: "Avec huit positions par tour et deux places déjà prises par deux décodages, six positions restent libres. Augmenter seulement le budget de positions laisserait le nouveau prompt en attente d’une place.",
    source: "ACA-EXEC-VLLM-SCHED",
  },
  "vllm-blocs-kv": {
    why: "Quand deux conversations partagent un début déjà calculé, recopier ses clés et valeurs occuperait inutilement la mémoire. Leurs tables peuvent référencer les mêmes blocs complets du cache et garder des blocs distincts pour leurs suites.",
    use: "Quand la première conversation se termine, son bloc de fin peut être libéré. Un bloc commun garde encore une référence active et la seconde conversation continue à le lire.",
    source: "ACA-EXEC-VLLM-POOL",
  },
  "sglang-processus": {
    why: "Les clients échangent du texte, tandis que le GPU traite des lots de tokens. SGLang sépare la conversion du texte, la composition des lots et la reconstruction des réponses pour faire avancer plusieurs conversations ensemble.",
    use: "Si B termine avant A, suivre son identifiant de requête, le rid, dans le message de sortie. Il permet de restituer le texte de B au bon client.",
    source: "ACA-EXEC-SGL-TOKENIZER",
  },
  "sglang-radixattention": {
    why: "Deux historiques peuvent commencer de la même façon, diverger, puis contenir de nouveau les mêmes mots. L’arbre radix retrouve la suite initiale de tokens dont l’état d’attention reste valable dans les deux historiques.",
    use: "Dans le test SGLang, une recherche retrouve quatre positions avant le premier écart. La branche est scindée à cet endroit sans ajouter de positions en cache, car les quatre états existent déjà.",
    source: "ACA-EXEC-SGL-RADIX-TEST",
  },
  "sglang-chevauchement": {
    why: "Entre deux passages du modèle, la préparation du prochain lot sur CPU peut laisser le GPU inoccupé. SGLang peut avancer une partie de cette préparation pendant que le GPU termine le lot précédent.",
    use: "Sur une trace, repérer la préparation du lot suivant. Mesurer quelle partie se déroule pendant le calcul en cours et combien de temps le GPU attend encore entre les deux lots.",
    source: "ACA-EXEC-SGL-LOOPS",
  },
  "nvidia-dynamo": {
    why: "Lorsque plusieurs instances d’un moteur peuvent traiter le même prompt, il faut décider laquelle le recevra. Si Dynamo fait partie du déploiement, son routeur effectue ce choix avant que l’instance ne compose ses lots.",
    use: "Distribuer alternativement des prompts de 256, 16, 256 et 16 tokens entre deux instances. Chacune reçoit deux requêtes, mais leurs totaux de 512 et 32 tokens révèlent une charge d’entrée inégale.",
    source: "ACA-EXEC-DYNAMO-FRONT",
  },
  "dynamo-routage-kv": {
    why: "L’instance qui possède le début d’un prompt peut déjà avoir une longue file. Pour choisir une destination, le routeur de Dynamo tient compte du préremplissage restant et de la charge prévue.",
    use: "Sur huit blocs, A en possède six et B deux. Si huit blocs attendent déjà sur A et aucun sur B, il reste dix blocs à traiter sur A, six sur B. À coûts égaux par ailleurs, B passe devant.",
    source: "ACA-EXEC-DYNAMO-SCORE",
  },
  "dynamo-transfert-kv": {
    why: "Si deux instances se partagent le traitement du prompt et la génération, la seconde doit récupérer l’état d’attention nécessaire. Le connecteur utilise les informations de rendez-vous pour transférer les blocs entre les instances.",
    use: "Dans le parcours vLLM avec NIXL, repérer la réponse de préremplissage qui décrit les blocs, puis la lecture déclenchée côté décodage. Ces deux événements distinguent l’annonce de l’état et sa récupération effective.",
    source: "ACA-EXEC-DYNAMO-CONNECTOR",
  },
  "dynamo-planificateur": {
    why: "Une file de prompts qui grossit et un cache de décodage qui se remplit sollicitent des groupes différents. Le planificateur facultatif de Dynamo peut proposer un effectif pour chacun à partir de la charge.",
    use: "En mode consultatif, trois instances de décodage recommandées pour deux instances prêtes signalent un besoin supplémentaire estimé. Le groupe continue de servir les requêtes à deux.",
    source: "ACA-EXEC-DYNAMO-PLAN",
  },
  "dynamo-kubernetes-crd": {
    why: "Entre un manifeste écrit à la main, une cible de latence automatisée et l’autoscaling d’un seul pool, Dynamo sépare les responsabilités en plusieurs kinds Kubernetes (DGD, DGDR, DCD, DGDSA) qui diffèrent selon l’architecture agrégée ou désagrégée.",
    use: "Vérifier l’apiVersion servie par le cluster (nvidia.com/v1beta1 vs v1alpha1), la présence de Grove/LWS en multi-nœuds, et la frontière de réconciliation avec KServe avant d’appliquer un YAML.",
    source: "D09-DYN-DGD-REF",
  },
  "dynamo-memoire-stockage": {
    why: "Quand un contexte long ou des préfixes partagés dépassent la HBM GPU, décharger les blocs KV vers la RAM hôte directe (G2), le NVMe/GDS (G3) ou un stockage partagé (G4) évite de tout recalculer — à condition que la lecture reste plus rapide que le préremplissage.",
    use: "Choisir un seul connecteur par worker (LMCache, LMCache MP, HiCache ou FlexKV), additionner le cache RAM hôte dans limits.memory et calculer le débit utile minimal rentable par requête.",
    source: "D09-DYN-KV-OFFLOAD",
  },
  "dynamo-protocoles-reseau": {
    why: "Dans une architecture désagrégée sur Kubernetes, le plan de contrôle (TCP/ZMQ/NATS) et le plan de données KV (NIXL) n’ont pas du tout les mêmes exigences : un repli silencieux vers tcp/eth0 multiplie le TTFT par 200 à 500 sans lever d’erreur.",
    use: "Provisionner sharedMemorySize: 16Gi en v1beta1 (8Gi défaut opérateur ; emptyDir explicite sur pod KServe nu), les ressources RDMA (IPC_LOCK ou LimitMEMLOCK=infinity sur IB/RoCE ; opt-in LIBFABRIC et privileged: true sur AWS EFA), puis vérifier cuda_ipc / rc_mlx5 via UCX_PROTO_INFO=y ou la télémétrie LIBFABRIC.",
    source: "D09-DYN-DISAGG-K8S",
  },
  "ibm-cloud-containers": {
    why: "Une image publiée dans le registre IBM doit encore trouver une machine pour s’exécuter. Dans un cluster OpenShift géré sur IBM Cloud, ce sont les nœuds de travail qui hébergent les pods du service KServe.",
    use: "Un pod attend un nœud alors que son image est publiée. Examiner sa demande de GPU et les réservations sur chaque nœud explique si une place lui est accessible.",
    source: "ACA-IBM-ROKS",
  },
  "ibm-cloud-container-registry": {
    why: "Une image créée et étiquetée sur un poste y reste locale. La publier dans IBM Cloud Container Registry rend son manifeste et ses couches accessibles aux machines autorisées à la récupérer.",
    use: "Après le push, chercher le dépôt, le tag et le digest dans l’inventaire du registre régional. Le worker dispose alors d’une référence distante précise à demander au lancement du conteneur.",
    source: "ACA-IBM-ICR-START",
  },
  "icr-namespace": {
    why: "Une même image peut être utilisée dans plusieurs projets OpenShift. L’espace de noms du registre situe son dépôt distant, tandis que le projet du pod détermine où chercher le secret d’authentification au registre.",
    use: "Si l’image fonctionne dans le projet de test et échoue en production, garder la même référence d’image et vérifier le secret utilisé par le compte de service dans le projet de production.",
    source: "ACA-IBM-ROKS-PULL",
  },
  "icr-iam": {
    why: "La chaîne de construction publie une image et le worker la télécharge sous une identité qui peut être différente. IBM Cloud IAM permet d’accorder à chacune les actions nécessaires sur le dépôt visé.",
    use: "Après un push réussi suivi d’un refus de pull, retrouver l’identité présentée au registre par le worker. Vérifier si son rôle Reader couvre l’espace de noms et la région de l’image demandée.",
    source: "ACA-IBM-ICR-IAM",
  },
  "icr-image-pull": {
    why: "Dans l’état ImagePullBackOff, le kubelet espace ses tentatives après un échec de récupération de l’image. À ce stade, le conteneur concerné attend encore de pouvoir lancer le moteur.",
    use: "Lire l’événement qui précède ImagePullBackOff. Si le manifeste est introuvable, vérifier la référence demandée. En cas de refus d’accès, examiner les identifiants utilisés pour télécharger l’image et leurs droits sur le registre.",
    source: "AC-K8S-IMAGE",
  },
} satisfies Record<string, Purpose>
