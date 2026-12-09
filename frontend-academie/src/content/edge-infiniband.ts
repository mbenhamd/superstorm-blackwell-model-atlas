import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"
import type { Lesson, Purpose } from "../types"

const infiniband = "infiniband-nvidia"
const gpudirect = "rdma-gpudirect"

const connectx = { id: "ACA-EDGE-IB-CONNECTX7", at: "Manuel ConnectX-7, §9.1, p. 65 du PDF. Port OSFP unique de la MCX75310AAC-NEAT et mode NDR à quatre voies de 100 Gbit/s." }
const fabric = { id: "ACA-EDGE-IB-SUPERPOD", at: "Architecture de référence DGX SuperPOD B300 RA-11339-001 V01, §2.4 et §4.1, figure 4.2. Réseaux de calcul et de stockage, rails et passage par les commutateurs centraux." }
const roce = { id: "ACA-EDGE-IB-ROCE", at: "NVIDIA DOCA 3.6.0, Key Considerations for RoCE et RoCE Modes. Couche Ethernet, adressage et encapsulation UDP/IP de RoCE v2." }
const rails = { id: "ACA-EDGE-IB-NCCL", at: "NCCL 2.29.7, NCCL_CROSS_NIC, NCCL_IB_HCA, NCCL_NET et NCCL_NET_GDR_READ. Sélection des interfaces selon la topologie et coût de lecture du GPU à l’émission." }
const ranks = { id: "ACA-EDGE-IB-NCCL-RANKS", at: "NCCL 2.29.7, Creating a Communicator. Attribution des rangs aux périphériques CUDA et cas où un processus possède plusieurs rangs." }
const ports = { id: "ACA-EDGE-IB-SYSFS", at: "ABI Linux v6.14, sysfs-class-infiniband. Attributs en lecture seule link_layer, state, rate et compteurs de port." }
const collectives = { id: "ACAD-NCCL", at: "NVIDIA NCCL, Collective Operations, section AllReduce. Contributions des rangs et résultat rendu à chacun." }
const verbs = { id: "ACA-EDGE-RDMA-VERBS", at: "NVIDIA DOCA 3.6.0, RDMA Architecture Overview, Available Communication Operations et Key Concepts. Gestionnaire de sous-réseau, régions mémoire, paires de files, écritures et notifications." }
const cuda = { id: "ACA-EDGE-RDMA-CUDA", at: "Guide GPUDirect RDMA de CUDA 13.0, §1.1–1.3, §3.1–3.4 et §3.7. Chemin PCIe, durée de vie de l’allocation, coût de l’enregistrement et ordre entre DMA et calcul CUDA." }
const visibility = { id: "ACA-EDGE-RDMA-FLUSH", at: "API pilote de CUDA 13.0, cuFlushGPUDirectRDMAWrites. Conditions de prise en charge, contexte cible et portée de visibilité des écritures." }
const stack = { id: "ACA-EDGE-RDMA-OPERATOR", at: "NVIDIA GPU Operator 25.3.0, Common Prerequisites et Platform Support. Conditions Linux pour DMA-BUF et nvidia-peermem, pilotes réseau et exposition aux charges Kubernetes." }
const journal = { id: "ACA-EDGE-RDMA-NCCL-NET", at: "NCCL v2.29.7-1, src/transport/net.cc, lignes 303 à 365. sendSetup et recvSetup journalisent leur décision GDRDMA séparément." }
const disaggregation = { id: "ACA-EXEC-DYNAMO-PD", at: "NVIDIA Dynamo v1.7.1, Disaggregated Serving, sections sur le transfert KV et le chemin de contrôle de vLLM. NIXL coordonne le transfert selon les transports disponibles." }

export const lessons: Lesson[] = [
  {
    id: infiniband, chapter: "materiel", title: "InfiniBand NVIDIA, du port au rail",
    question: "Deux flux quittent deux GPU. Ont-ils chacun les 400 Gbit/s indiqués sur leur port ?",
    definition: "InfiniBand est une architecture réseau qui permet à des serveurs d’échanger des données au moyen d’adaptateurs et de commutateurs. L’ensemble des ports, liens et commutateurs forme le réseau d’interconnexion, aussi appelé fabric. Une carte réseau (NIC) compatible avec InfiniBand joue le rôle d’adaptateur de canal hôte (HCA). NVIDIA fabrique notamment des HCA ConnectX et des commutateurs InfiniBand Quantum.",
    steps: [
      { label: "Situer les deux GPU", detail: "Un rang est le numéro attribué à un participant dans un groupe de communication. Dans NCCL, chaque rang du groupe correspond à un GPU. Dans le DGX B300 de référence, deux GPU du même serveur peuvent échanger via les liens NVLink et les commutateurs NVSwitch. Quand le GPU destinataire est sur un autre serveur du SuperPOD, le réseau de calcul InfiniBand relie les HCA des deux nœuds.", lesson: "nvlink" },
      { label: "Lire le port", detail: "La ConnectX-7 MCX75310AAC-NEAT a un port physique OSFP. En mode InfiniBand NDR, quatre voies de 100 Gbit/s forment un lien nominal de 400 Gbit/s par sens. Huit bits font un octet, soit au plus 50 Go/s décimaux dans un sens. Les en-têtes et le partage avec d’autres messages réduisent le débit utile. Sur un port Ethernet compatible, RoCE v2 transporte les opérations RDMA dans UDP/IP.", lesson: gpudirect },
      { label: "Suivre le rail", detail: "Le gestionnaire de sous-réseau InfiniBand découvre les ports et programme les tables de routage. Dans une topologie organisée en rails, les ports homologues de différents serveurs rejoignent le même groupe de commutateurs. Un rail concerne donc les chemins à travers plusieurs machines. Les quatre voies d’un port NDR appartiennent, elles, à un seul lien. Si deux chemins empruntent la même liaison montante, leurs débits s’y partagent." },
      { label: "Relier le trajet à la collective", detail: "Pour un AllReduce de somme, NCCL doit rendre la somme des contributions à chaque rang. La bibliothèque organise des échanges et choisit des interfaces selon la topologie détectée. Dans un réseau à rails séparés, faire emprunter à un anneau le même rail sur tous les nœuds peut éviter un détour par un commutateur central. Le temps total dépend aussi du volume qui circule par phase et du rang qui termine le dernier.", lesson: "collectives" },
    ],
    example: "Deux GPU envoient simultanément 20 Mo chacun, dans le même sens. Une sortie commune à 400 Gbit/s demande au minimum 40 Mo ÷ 50 Go/s = 0,80 ms. Si chaque paire dispose d’un rail indépendant à 400 Gbit/s de bout en bout, le dernier envoi termine au plus tôt après 20 Mo ÷ 50 Go/s = 0,40 ms.",
    caveat: "La référence DGX SuperPOD B300 publie un réseau de calcul XDR Quantum-X800 à 800 Gbit/s et une option de stockage InfiniBand NDR à 400 Gbit/s. L’exercice NDR utilise une autre hypothèse de câblage. Pour le serveur OEM à huit B300 de l’atlas, le modèle des HCA, le mode des ports, les vitesses négociées et le câblage jusqu’aux pairs restent à établir. Pour un moteur vLLM ou SGLang sous KServe, il faut aussi identifier les rangs et les interfaces visibles dans les pods.",
    aliases: ["NVIDIA InfiniBand", "IB", "ConnectX", "Quantum", "réseau de calcul", "fabric", "HCA", "NIC", "rail", "NDR", "XDR", "RoCE", "Gbit/s", "multi-rail"],
    related: ["nvlink", gpudirect, "collectives", "tp", "ep", "bande-passante"], sources: [connectx, fabric, rails, roce, ports, ranks, collectives, verbs],
  },
  {
    id: gpudirect, chapter: "materiel", title: "RDMA et GPUDirect, de la HBM à la carte réseau",
    question: "Quand le GPU de décodage peut-il lire les octets qu’une carte réseau vient d’écrire ?",
    definition: "RDMA signifie accès direct à une mémoire distante. Une carte réseau peut, par exemple, écrire dans une région de mémoire que le destinataire a rendue accessible. Avec GPUDirect RDMA, une carte compatible peut lire ou écrire par DMA dans la mémoire d’un GPU NVIDIA. Pour transférer un bloc entre deux GPU distants, ce chemin peut éviter la copie vers la RAM du serveur émetteur puis la copie depuis la RAM du serveur récepteur. Le logiciel garde la responsabilité d’autoriser, de déclencher et d’ordonner le travail.",
    steps: [
      { label: "Identifier le chemin", detail: "Dans l’exemple avec transit, le GPU A copie son bloc vers un tampon de RAM hôte à pages verrouillées. La NIC de A y lit les données, puis la NIC de B les dépose en RAM avant la copie vers le GPU B. Le même réseau peut servir au trajet direct. Dans ce cas, la NIC de A lit la HBM du GPU A et celle de B écrit dans la HBM du GPU B. L’accès direct se vérifie séparément à chaque extrémité.", lesson: infiniband },
      { label: "Enregistrer la région", detail: "Les pilotes établissent une correspondance entre l’allocation du GPU et une plage accessible à la NIC. Dans l’API verbs, la région mémoire a une longueur, des droits, une clé locale (lkey) et une clé distante (rkey). Pour une écriture, B communique à A l’adresse et la clé autorisant cette région. La bibliothèque conserve les allocations et leurs enregistrements jusqu’à la fin des opérations en vol. Réutiliser une région encore valide amortit le coût de préparation." },
      { label: "Soumettre puis suivre l’écriture", detail: "Dans un protocole piloté par le CPU, A attend la fin du calcul CUDA qui produit le bloc, puis soumet un ordre d’écriture à la file d’émission de la paire de files RDMA (QP). La NIC traite l’ordre. Pour cette écriture signalée et sans données incorporées à l’ordre, la fin réussie dans la file de complétion de A autorise le réemploi du tampon source. Une écriture RDMA simple exige un mécanisme distinct pour informer B." },
      { label: "Donner la main au GPU B", detail: "Avec une écriture accompagnée d’une valeur immédiate, B doit avoir posté une réception. Sa file de complétion peut alors notifier le récepteur. La bibliothèque établit ensuite la visibilité des écritures pour le GPU qui lira le bloc, puis soumet le noyau consommateur. L’API CUDA propose cuFlushGPUDirectRDMAWrites sur les chemins pris en charge lorsque la portée de visibilité demandée le nécessite. Un noyau déjà en cours qui lit les mêmes octets pendant le DMA risque d’en voir une partie seulement.", lesson: "dynamo-transfert-kv" },
    ],
    example: "Prenons 8 Mo, avec 20 Go/s utiles pour chaque copie entre GPU et RAM et 40 Go/s pour le réseau. En enchaînant les étapes, le transit prend 400 + 200 + 400 = 1 000 µs. Avec des régions déjà enregistrées et deux chemins GPU–NIC soutenant chacun au moins 40 Go/s, le transfert direct prend au minimum 200 µs. Le bloc envoyé contient toujours 8 Mo.",
    caveat: "Sur PCIe, le guide CUDA demande d’examiner le complexe racine commun et les ponts entre chaque paire GPU–NIC. Pour DMA-BUF, le GPU Operator 25.3.0 indique Linux 5.12 ou ultérieur et un pilote noyau GPU ouvert. La voie nvidia-peermem de ce guide nécessite MLNX_OFED ou DOCA-OFED. Dans l’installation KServe, le noyau, les pilotes, les périphériques exposés au pod et la bibliothèque de transfert restent à identifier. Un groupe de rangs qui communique exclusivement via NVLink à l’intérieur du serveur peut se passer de ce chemin réseau.",
    aliases: ["GPUDirect RDMA", "accès direct à la mémoire distante", "GDRDMA", "DMA-BUF", "nvidia-peermem", "verbs", "rkey", "bounce buffer", "tampon de transit", "registration", "completion queue", "synchronisation CUDA"],
    related: [infiniband, "dynamo-transfert-kv", "desagregation-pd", "collectives", "nvlink", "hbm"], sources: [cuda, verbs, visibility, stack, rails, journal, disaggregation],
  },
]

const sortiePartagee: Visual = {
  kind: "graph", title: "Deux envois de 20 Mo se rejoignent sur une sortie",
  nodes: [
    { id: "a0", label: "GPU A0 · 20 Mo", column: 0, row: 0 }, { id: "a1", label: "GPU A1 · 20 Mo", column: 0, row: 1 },
    { id: "sortie", label: "Sortie commune 400 Gbit/s", column: 1, row: 0, tone: "amber" },
    { id: "b0", label: "GPU B0", column: 2, row: 0 }, { id: "b1", label: "GPU B1", column: 2, row: 1 },
  ],
  edges: [{ from: "a0", to: "sortie" }, { from: "a1", to: "sortie" }, { from: "sortie", to: "b0" }, { from: "sortie", to: "b1" }],
}

const sortiesIndependantes: Visual = {
  kind: "graph", title: "Une sortie indépendante pour chaque paire de GPU",
  nodes: [
    { id: "a0", label: "GPU A0 · 20 Mo", column: 0, row: 0 }, { id: "a1", label: "GPU A1 · 20 Mo", column: 0, row: 1 },
    { id: "r0", label: "Rail 0 · 400 Gbit/s", column: 1, row: 0, tone: "accent" }, { id: "r1", label: "Rail 1 · 400 Gbit/s", column: 1, row: 1, tone: "green" },
    { id: "b0", label: "GPU B0", column: 2, row: 0 }, { id: "b1", label: "GPU B1", column: 2, row: 1 },
  ],
  edges: [{ from: "a0", to: "r0" }, { from: "a1", to: "r1" }, { from: "r0", to: "b0" }, { from: "r1", to: "b1" }],
}

export const cases: Record<string, CaseStudy> = {
  [infiniband]: {
    simple: "Pour estimer quand les deux récepteurs seront servis, compter les octets qui doivent franchir ensemble chaque sortie du réseau. La sortie la plus chargée fixe une durée minimale.",
    real: { title: "Le dessin de câblage du SuperPOD B300", detail: "Dans la figure 4.2 de NVIDIA, les ports d’un groupe de serveurs sont alignés par rail. Une communication sur le même rail dans cette unité passe par un commutateur de proximité. Entre unités ou entre rails, le trafic passe par un commutateur central, appelé spine. Le modèle à deux flux ci-dessous isole l’effet d’une sortie partagée.", source: fabric },
    title: "Acheminer deux blocs dans le même sens", setup: "Les GPU A0 et A1 ont chacun 20 Mo à envoyer à B0 et B1 respectivement, au même instant. On termine lorsque B0 et B1 ont leurs blocs. Les capacités sont décimales, les autres liens sont assez rapides et aucune autre charge ne circule. Les schémas contractent chaque trajet pour faire apparaître sa sortie limitante.",
    states: [
      { label: "Une sortie commune", visual: sortiePartagee, operation: "Les deux flux doivent franchir la même sortie à 400 Gbit/s. Son débit cumulé plafonne à 50 Go/s, quelle que soit la façon dont le commutateur arbitre les paquets.", result: "40 millions d’octets doivent passer. Même à pleine vitesse, le dernier octet demande au moins 800 µs. Si le débit utile cumulé est de 40 Go/s, la seule transmission des deux blocs prend 1 ms." },
      { label: "Deux rails indépendants", visual: sortiesIndependantes, operation: "A0 et B0 disposent d’un chemin de 400 Gbit/s, A1 et B1 d’un autre de même capacité. Les deux transferts avancent simultanément, avec des ports de réception et des chemins locaux capables de les alimenter.", result: "Chaque rail porte 20 millions d’octets. La borne idéale est de 400 µs pour terminer les deux. À 40 Go/s utiles par rail, les deux derniers octets arrivent après 500 µs de transmission." },
    ],
    insight: "Pour comparer les placements de rangs d’une collective, relever la matrice des échanges, le câblage jusqu’aux commutateurs et le volume par phase. Deux ports en façade peuvent converger en amont. Pour une requête d’inférence, seule la partie de ces échanges qui retarde le prochain calcul allonge le chemin critique.",
    challenge: { question: "Chaque port est bidirectionnel. Peut-on compter 100 Go/s pour les deux envois sur la sortie commune ?", answer: "Les 50 Go/s disponibles dans le sens retour servent aux données qui reviennent vers A. Les deux blocs vont vers B et partagent donc les 50 Go/s sortants. Pour atteindre 100 Go/s cumulés dans ce sens, il faudrait deux chemins de 50 Go/s exploitables en parallèle sur toute la portion limitante." },
    source: rails,
    terminal: { title: "Lire la couche réseau, l’état et le débit des ports", language: "Shell · Linux avec périphériques RDMA", source: ports,
      snippet: `for port in /sys/class/infiniband/*/ports/*; do
  [ -r "$port/link_layer" ] || continue
  printf '%s\\n' "$port"
  cat "$port/link_layer" "$port/state" "$port/rate"
done`,
      expected: "Exemple pour un port NDR actif\n/sys/class/infiniband/mlx5_0/ports/1\nInfiniBand\n4: ACTIVE\n400 Gb/sec (4X NDR)",
      why: "Le noyau publie pour chaque port sa couche, son état et sa vitesse active multipliée par le nombre de voies. Une ligne Ethernet invite à identifier si l’application utilise RoCE. Le nom mlx5_0 et le répertoire infiniband seuls laissent les deux couches possibles. Cette lecture locale renseigne sur les ports exposés à ce processus. Pour établir la route effective, il faut aussi le câblage vers le pair et le transport sélectionné par le moteur.",
    },
  },
  [gpudirect]: {
    simple: "Un décodeur distant attend un bloc de cache KV. Pour décider si l’accès direct à la HBM mérite d’être utilisé, on compare le temps des copies qu’il pourrait éviter avec le coût de préparation et de synchronisation des tampons.",
    real: { title: "Le transfert entre préremplissage et décodage dans Dynamo", detail: "Dans le chemin vLLM illustré par Dynamo v1.7.1, le travailleur de décodage reçoit des métadonnées et le transfert du cache fait intervenir NIXL. Sur deux serveurs, il faut identifier le transport choisi par ce connecteur pour attribuer un gain à GPUDirect. Un journal de collective NCCL renseigne sur les opérations qui passent par NCCL.", source: disaggregation },
    title: "Transférer un bloc de 8 Mo entre deux GPU", setup: "A vient de produire le bloc et B en a besoin. On suppose des tampons déjà enregistrés, des débits utiles plafonds de 20 Go/s pour les copies GPU–RAM et de 40 Go/s pour le réseau. Sur le trajet direct, les deux accès GPU–NIC peuvent soutenir au moins 40 Go/s. On isole un bloc, sans recouvrement entre les copies de transit ni coût fixe de lancement.",
    states: [
      { label: "Deux tampons en RAM", visual: {
        kind: "timeline", title: "Un bloc entier passe par la RAM de chaque nœud", unit: "µs", end: 1000,
        lanes: [{ label: "Bloc de 8 Mo", spans: [{ start: 0, end: 400, label: "GPU A → RAM A", tone: "amber" }, { start: 400, end: 600, label: "Réseau", tone: "accent" }, { start: 600, end: 1000, label: "RAM B → GPU B", tone: "amber" }] }],
      }, operation: "Le GPU A dépose ses 8 Mo dans le tampon hôte en 400 µs. La carte réseau transporte les 8 Mo en 200 µs. Sur B, la copie du tampon hôte vers le GPU demande encore 400 µs.", result: "La chaîne idéale dure 1 000 µs dans ce modèle séquentiel. Les deux copies entre GPU et RAM représentent 16 Mo supplémentaires à déplacer. Le réseau transporte bien 8 Mo." },
      { label: "Accès direct aux deux HBM", visual: {
        kind: "timeline", title: "Le même bloc traverse le réseau à partir des tampons GPU", unit: "µs", end: 1000,
        lanes: [{ label: "Bloc de 8 Mo", spans: [{ start: 0, end: 200, label: "HBM A → réseau → HBM B", tone: "green" }] }],
      }, operation: "La NIC de A lit le tampon GPU et celle de B dépose les données dans le tampon GPU enregistré. Les 8 Mo passent au débit du segment le plus lent parmi les deux accès locaux et le réseau.", result: "La borne idéale tombe à 200 µs, soit 800 µs de copies retirées du modèle. Si la lecture GPU–NIC ne fournit que 16 Go/s, la même borne remonte à 500 µs. Le noyau de décodage qui lit ce bloc sur B attend aussi le signal de disponibilité et l’ordre mémoire approprié." },
    ],
    insight: "En divisant le bloc en morceaux, un chemin avec transit peut recouvrir une partie des deux copies et du réseau. Le temps réel dépend aussi de la fréquence de réutilisation des régions et du sens de transfert. Comparer, pour les mêmes octets et le même placement, l’instant où A termine le bloc et celui où le noyau de B peut l’utiliser.",
    challenge: { question: "Une écriture apparaît comme terminée sur A. Peut-on lancer immédiatement la lecture des 8 Mo depuis un noyau déjà actif sur B ?", answer: "Le succès dans la file de A permet de réutiliser sa source pour l’ordre considéré. B doit recevoir la notification prévue par le protocole et établir la visibilité des écritures pour le GPU. Sans cet ordre, le noyau pourrait lire un mélange d’anciens et de nouveaux octets." },
    source: cuda,
    terminal: { title: "Lire le choix par sens dans un journal NCCL existant", language: "Shell · ripgrep · NCCL 2.29.7", source: journal,
      snippet: `rg -o '\\[(send|receive)\\] via NET/[^ ]+' nccl.info`,
      expected: "Exemple de deux journaux de rangs réunis dans nccl.info\n[send] via NET/IB/0/GDRDMA\n[receive] via NET/IB/0/GDRDMA",
      why: "Dans cette version, la préparation d’une connexion ajoute GDRDMA selon la décision prise pour le canal et pour le sens indiqué. Cette commande lit un fichier déjà recueilli. Les numéros, suffixes et noms de transports peuvent varier. Relier la ligne au rang, à l’opération et au port. Le journal de préparation permet d’identifier un choix logiciel. Le débit utile et la disponibilité effective du bloc demandent une trace du transfert concerné.",
    },
  },
}

export const guides: Record<string, VisualGuide> = {
  [infiniband]: {
    title: "Suivre 20 Mo du GPU A0 au GPU B0", source: fabric,
    steps: [
      { label: "Passer d’un nœud à l’autre", visual: {
        kind: "graph", title: "Le GPU destinataire est sur le serveur B",
        nodes: [
          { id: "gpuA", label: "GPU A0", column: 0, row: 0 }, { id: "hcaA", label: "HCA de A", column: 1, row: 0 },
          { id: "leaf", label: "Commutateur de proximité", column: 2, row: 0, tone: "accent" },
          { id: "hcaB", label: "HCA de B", column: 3, row: 0 }, { id: "gpuB", label: "GPU B0", column: 4, row: 0, tone: "green" },
        ],
        edges: [{ from: "gpuA", to: "hcaA" }, { from: "hcaA", to: "leaf" }, { from: "leaf", to: "hcaB" }, { from: "hcaB", to: "gpuB" }],
      }, explanation: "Ici, les deux HCA sont branchés au même commutateur, appelé leaf. Les flèches entre un GPU et son HCA résument le trajet local, qui peut inclure un tampon de RAM. Pour envoyer le même bloc à un GPU du serveur A relié par NVSwitch, il existe un autre chemin, via les liens NVLink du serveur." },
      { label: "Décomposer le débit annoncé", visual: {
        kind: "matrix", title: "Un port ConnectX-7 en mode NDR", columns: ["Quantité", "Interprétation"], rows: [
          { label: "Une voie", cells: ["100 Gbit/s", "Une des quatre voies du lien"] },
          { label: "Un port", cells: [{ text: "400 Gbit/s", tone: "accent" }, "4 × 100 Gbit/s"] },
          { label: "Un sens", cells: ["50 Go/s", "400 milliards de bits ÷ 8"] },
          { label: "Un bloc", cells: ["20 Mo", "20 millions d’octets"] },
        ],
      }, explanation: "À 50 milliards d’octets par seconde, il faut au moins 20 millions ÷ 50 milliards de seconde, soit 400 µs, pour émettre le bloc dans un sens. C’est la durée de mise sur le lien au débit nominal. Le lancement, les en-têtes, le temps de propagation et la disponibilité du destinataire interviennent aussi dans la durée vue par le rang." },
      { label: "Ajouter un second flux", visual: {
        kind: "matrix", title: "Les sorties traversées par les deux blocs", columns: ["Sortie 0", "Sortie 1", "Fin au plus tôt"], rows: [
          { label: "Un chemin partagé", cells: [{ text: "40 Mo", tone: "amber" }, "Inutilisée", "800 µs"] },
          { label: "Deux rails exploités", cells: ["20 Mo", { text: "20 Mo", tone: "green" }, "400 µs"] },
        ],
      }, explanation: "Dans la première ligne, les deux blocs empruntent un même port de sortie de 400 Gbit/s. Dans la seconde, chaque paire dispose d’un trajet indépendant jusqu’au récepteur. Si les deux trajets devaient encore passer par une même liaison centrale de 400 Gbit/s, celle-ci verrait 40 Mo et rétablirait la borne de 800 µs." },
      { label: "Calculer le débit utile", visual: {
        kind: "bars", title: "Exemple de lecture sur une fenêtre de 625 µs", unit: "Go/s", max: 50,
        bars: [
          { label: "Débit nominal du port", value: 50, tone: "muted" },
          { label: "Données comptées sur le port", value: 40, tone: "accent" },
          { label: "Bloc remis à l’application", value: 32, tone: "green" },
        ],
      }, explanation: "Supposons que l’application reçoive un bloc de 20 Mo en 625 µs. Son débit utile vaut 32 Go/s. Sur le port émetteur, une hausse de 6,25 millions du compteur Linux port_xmit_data représente 25 Mo car son unité vaut quatre octets, soit 40 Go/s sur la même fenêtre. Le compteur regroupe les flux du port. L’écart suffit à montrer que ces deux mesures portent sur des octets différents, sans en attribuer la cause." },
      { label: "Identifier le réseau utilisé", visual: {
        kind: "matrix", title: "Trois chemins possibles entre des serveurs", columns: ["Couche du port", "Indice supplémentaire"], rows: [
          { label: "InfiniBand natif", cells: ["InfiniBand", "Port actif et sous-réseau IB"] },
          { label: "RoCE v2", cells: ["Ethernet", "Identifiant GID RoCE v2 utilisé"] },
          { label: "TCP sur Ethernet", cells: ["Ethernet", "Transport par sockets TCP"] },
        ],
      }, explanation: "Les appels RDMA de l’application peuvent se ressembler sur InfiniBand et sur RoCE. RoCE v2 encapsule le transport RDMA dans UDP/IP, ce qui le rend routable sur Ethernet. NCCL appelle IB son transport interne fondé sur les verbs. Pour savoir ce qu’un rang utilise, rapprocher son journal du port sélectionné, de sa couche réseau et, en RoCE, de l’identifiant global (GID) employé." },
    ],
  },
  [gpudirect]: {
    title: "Suivre un bloc jusqu’à sa première lecture sûre sur le GPU B", source: cuda,
    steps: [
      { label: "Localiser les copies", visual: {
        kind: "matrix", title: "Trajet des données pour les mêmes 8 Mo", columns: ["Sur A", "Sur le lien", "Sur B"], rows: [
          { label: "Avec transit", cells: ["GPU → RAM → NIC", "8 Mo", "NIC → RAM → GPU"] },
          { label: "GPUDirect aux deux bouts", cells: [{ text: "GPU → NIC", tone: "green" }, "8 Mo", { text: "NIC → GPU", tone: "green" }] },
        ],
      }, explanation: "Dans le premier trajet, la copie GPU–RAM à chaque extrémité ajoute du travail même si les deux NIC savent déjà échanger par RDMA. Le second trajet donne à chaque NIC un accès au tampon GPU de son propre nœud. Les CPU peuvent continuer à préparer les files et à coordonner les rangs dans les deux cas." },
      { label: "Définir ce que la NIC peut toucher", visual: {
        kind: "matrix", title: "Contrat d’une écriture RDMA de A vers B", columns: ["Sur A", "Sur B"], rows: [
          { label: "Région enregistrée", cells: ["Source de 8 Mo", "Destination de 8 Mo"] },
          { label: "Droit utilisé", cells: ["Lire la source locale", "Autoriser l’écriture distante"] },
          { label: "Ce que l’ordre de A indique", cells: ["Adresse, longueur, lkey", "Adresse distante, rkey"] },
          { label: "Durée de vie", cells: ["Jusqu’à la fin de la lecture réseau", "Jusqu’à la fin de l’accès et de l’usage du bloc"] },
        ],
      }, explanation: "Enregistrer la région met en place le mappage et les droits dont le matériel a besoin. L’adresse et la clé transmises par B désignent sa région autorisée. Une allocation libérée puis remplacée à la même adresse peut être différente. Une bibliothèque qui conserve les enregistrements doit donc suivre l’identité et la durée de vie de l’allocation." },
      { label: "Séparer les deux fins d’opération", visual: {
        kind: "graph", title: "Une écriture avec notification, deux décisions locales",
        nodes: [
          { id: "ready", label: "Bloc produit sur A", column: 0, row: 0 },
          { id: "write", label: "Écriture avec immédiat", column: 1, row: 0 },
          { id: "src", label: "Succès dans la file de A", column: 2, row: 0, tone: "accent" },
          { id: "dst", label: "Réception signalée à B", column: 2, row: 1, tone: "amber" },
          { id: "reuse", label: "A peut réutiliser sa source", column: 3, row: 0, tone: "accent" },
          { id: "order", label: "B établit la visibilité CUDA", column: 3, row: 1, tone: "amber" },
          { id: "kernel", label: "Noyau de B lit le bloc", column: 4, row: 1, tone: "green" },
        ],
        edges: [{ from: "ready", to: "write" }, { from: "write", to: "src" }, { from: "write", to: "dst" }, { from: "src", to: "reuse" }, { from: "dst", to: "order" }, { from: "order", to: "kernel" }],
      }, explanation: "B a posté une réception avant l’envoi. Avec RDMA Write With Immediate sur une connexion fiable, une valeur immédiate accompagne la notification de B. Les deux branches indiquent qui a le droit d’agir, indépendamment de l’ordre dans lequel les CPU consultent leurs files. Sur B, le protocole ordonne la fin du DMA avec le lancement du calcul CUDA. Un appel de mise en visibilité explicite peut être superflu si le matériel garantit déjà la portée voulue." },
      { label: "Changer la taille du bloc", visual: {
        kind: "bars", title: "64 ko avec ou sans nouvel enregistrement", unit: "µs", max: 82,
        bars: [
          { label: "Transit par des tampons hôtes prêts", value: 8, tone: "amber" },
          { label: "Accès direct, régions déjà prêtes", value: 1.6, tone: "green" },
          { label: "Accès direct, préparation de 80 µs", value: 81.6, tone: "accent" },
        ],
      }, explanation: "Avec les débits de l’atelier, chaque copie de 64 000 octets en RAM prend 3,2 µs et le réseau prend 1,6 µs. Si préparer les régions GPU ajoute une seule fois 80 µs au total, hypothèse de calcul, un transfert isolé prend 81,6 µs. Dans ce modèle séquentiel, les deux copies économisent 80 µs à partir de 800 000 octets. Réutiliser les régions sur plusieurs envois répartit le coût initial entre ces envois." },
      { label: "Établir la preuve sur le service", visual: {
        kind: "matrix", title: "Du matériel disponible au temps de décodage", columns: ["Élément à relever", "Question résolue"], rows: [
          { label: "Chaque nœud", cells: ["Topologie GPU–NIC et pilotes", "Le chemin est-il possible ?"] },
          { label: "Chaque rang", cells: ["Périphériques et transport du pod", "Quel chemin est sélectionné ?"] },
          { label: "Le bloc échangé", cells: ["Taille, sens et chronologie", "Quand le GPU peut-il le lire ?"] },
        ],
      }, explanation: "Dans un service vLLM ou SGLang sous KServe, identifier d’abord le mécanisme qui transfère les octets. Pour une communication NCCL, les journaux d’émission et de réception peuvent nommer GDRDMA. Pour un transfert KV NIXL, il faut les indications du connecteur et du transport qu’il utilise. Relier ensuite le dépôt des octets à la reprise du calcul permet de savoir si les copies se trouvaient sur le chemin critique." },
    ],
  },
}

export const purposes: Record<string, Purpose> = {
  [infiniband]: {
    why: "Un rang qui attend des données d’un autre serveur peut rester inactif alors que sa propre carte réseau paraît rapide. Suivre les liens partagés révèle où les envois de plusieurs GPU se disputent la même capacité.",
    use: "Sur un dessin de câblage, placer deux blocs de 20 Mo sur leurs routes. S’ils passent par la même sortie à 400 Gbit/s, celle-ci doit servir 40 Mo. En les maintenant sur deux rails indépendants, chaque sortie ne sert que 20 Mo.",
    source: fabric.id,
  },
  [gpudirect]: {
    why: "Un GPU de décodage peut attendre un bloc déjà calculé sur un autre hôte. Donner à la carte réseau accès à la mémoire GPU évite des copies, à condition que l’application sache quand le bloc est complet et visible.",
    use: "Pour un cache de 8 Mo, placer sur une chronologie la fin du calcul producteur, le transfert et la première lecture du décodeur. On peut alors déterminer si les 800 µs de copies du modèle de l’atelier pourraient avancer cette lecture.",
    source: cuda.id,
  },
}
