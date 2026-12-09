import type { Citation } from "../types"
import type { CaseState, CaseStudy, Cell, Visual } from "./types"

const cite = (id: string, at: string): Citation => ({ id, at })
const ibm = (id: string, at: string) => cite("ACA-IBM-" + id, at)
const ok = (text: string): Cell => ({ text, tone: "green" })
const pending = (text: string): Cell => ({ text, tone: "amber" })
const table = (title: string, columns: string[], rows: [string, ...Cell[]][]): Visual => ({
  kind: "matrix", title, columns, rows: rows.map(([label, ...cells]) => ({ label, cells })),
})
const state = (label: string, visual: Visual, operation: string, result: string): CaseState => ({ label, visual, operation, result })

export const cases: Record<string, CaseStudy> = {
  "ibm-cloud-containers": {
    title: "L’image est disponible. Où placer deux répliques ?",
    simple: "Le registre distribue des copies d’une image. Pour exécuter deux copies du moteur, le cluster doit aussi trouver une place pour chacun de ses deux pods. Un emplacement de stockage dans ICR et une réservation de GPU sont deux ressources distinctes.",
    real: { title: "Les workers d’IKS et d’OpenShift géré", detail: "IBM décrit les workers comme les nœuds de calcul où sont placées les applications. IKS et Red Hat OpenShift on IBM Cloud proposent un plan de contrôle géré. Les pods d’un service KServe suivent les contraintes de placement du cluster.", source: ibm("IKS", "Cluster, worker pool, and worker node") },
    setup: "Scène fictive sur OpenShift. Deux pods A et B de vLLM, issus du même service KServe, demandent chacun un GPU entier. Un seul worker admissible annonce deux GPU. L’image est publiée, l’accès ICR fonctionne et toutes les autres contraintes de placement sont satisfaites.",
    states: [
      state("Un GPU déjà réservé", table("Une place libre pour deux demandes", ["réservation", "GPU sur le worker"], [
        ["autre application", "1", "GPU 0"], ["pod A", "1", ok("GPU 1")], ["pod B", "1 demandé", pending("en attente")],
      ]), "Soustraire la réservation de l’autre application aux deux GPU allouables. Il reste 2 − 1 = 1 GPU, que l’ordonnanceur peut attribuer au premier pod admissible.", "Dans l’ordre choisi pour l’exemple, A peut être placé et B attend. Le worker pourra préparer l’image de A. La référence ICR de B est correcte malgré l’attente."),
      state("La réservation est libérée", table("Même image, capacité disponible différente", ["réservation", "GPU sur le worker"], [
        ["autre application", "0", "libéré"], ["pod A", "1", ok("GPU 1")], ["pod B", "1", ok("GPU 0")],
      ]), "L’autre application libère sa réservation. Les deux GPU sont maintenant disponibles pour A et B. Ni le contenu ni l’adresse de l’image n’ont participé à ce changement.", "B devient plaçable à son tour. La phase de chargement des poids et la readiness de chacun des moteurs restent à observer."),
    ],
    insight: "Pour un pod sans nœud, examiner le placement et les réservations. Pour un pod placé dont le conteneur attend son image, examiner le tirage sur ce worker.",
    challenge: { question: "Repousser l’image sous un second tag créerait-il une place pour B dans le premier état ?", answer: "Les deux noms pourraient désigner le même contenu dans ICR. Ils ne modifient aucune réservation de GPU. Il manquerait toujours une place." },
    source: cite("AC-K8S-GPU", "Using device plugins, ressources GPU du nœud et demande du pod"),
    terminal: { navTitle: "Observer le placement", title: "Voir quels pods ont reçu un nœud", language: "Shell · oc", snippet: "oc get pods -n inference-demo -o wide", expected: "Dans l’exemple, la colonne NODE désigne un worker pour A et affiche <none> pour B avant son placement. Les noms et les états proviennent du projet interrogé.", why: "Commande en lecture seule pour une session oc déjà connectée avec accès au projet. Un pod Pending peut aussi être déjà affecté à un nœud. Lire NODE puis les événements du pod permet de distinguer les situations." },
  },
  "ibm-cloud-container-registry": {
    title: "Retrouver sur un autre worker l’image étiquetée localement",
    simple: "Le poste de construction peut lancer une image qu’il est le seul à posséder. Un autre ordinateur doit pouvoir obtenir les données depuis une destination commune. Dans cet exemple, cette destination est le registre privé de Francfort.",
    real: { title: "La première publication du guide IBM", detail: "Le guide IBM distingue le tag local, la connexion du client Docker ou Podman, le push vers le namespace régional et la vérification de l’image dans le registre. Il présente ces étapes avec une petite image de démonstration.", source: ibm("ICR-START", "Tag the image et Push images to your namespace") },
    setup: "Le dépôt fictif de.icr.io/atelier-vision/moteur ne contient pas encore le tag essai-7. Le poste possède l’image et le worker n’en a aucune couche. Le worker peut joindre ICR, ses droits Reader sont valides et la plateforme de l’image lui convient.",
    states: [
      state("Nom local uniquement", table("Ce que chaque emplacement possède", ["poste de construction", "registre ICR", "worker"], [
        ["essai-7", ok("tag local"), pending("tag absent"), "cache vide"], ["manifeste", "local", "inaccessible par ce tag", "à récupérer"],
      ]), "Le poste a exécuté un étiquetage local qui donne à l’image sa future adresse ICR. Le worker interroge cette adresse sur le registre. Aucun tag distant n’y désigne encore le manifeste.", "Le tirage par essai-7 échoue dans les hypothèses du cas. Une image visible sur le poste peut rester absente de l’inventaire distant."),
      state("Publication terminée", table("Le worker peut maintenant résoudre le tag", ["poste de construction", "registre ICR", "worker après pull"], [
        ["essai-7", "tag local", ok("tag publié"), "référence résolue"], ["contenu", "image source", "manifeste et couches", ok("image disponible")],
      ]), "Le push publie la référence et les données nécessaires. Un tirage depuis le worker résout essai-7 dans le registre et récupère les couches qui lui manquent.", "Le worker dispose de l’image du moteur. Ce résultat précède encore le lancement du processus et le chargement du modèle."),
    ],
    insight: "L’étiquetage agit dans le stockage local du client. L’inventaire d’ICR et le digest complet du manifeste ou de l’index référencé fournissent des preuves de publication consultables par un autre client autorisé.",
    challenge: { question: "Quel contrôle reste pertinent si le poste et le worker ont chacun un tag local nommé essai-7 ?", answer: "Comparer la référence du dépôt et le digest du manifeste ou de l’index voulu. Le nom du tag local seul ne prouve pas l’identité du contenu sur les deux machines." },
    source: ibm("ICR-START", "Tag the image, Push images to your namespace et contrôle avec image-list"),
    code: { title: "Publier l’image depuis le poste de construction", language: "Shell · Docker et IBM Cloud CLI", snippet: [
      "# Poste de publication : session IBM Cloud authentifiée avec Writer,",
      "# plug-in cr, image locale moteur:local et namespace ICR existant à Francfort.",
      "ibmcloud cr region-set eu-de",
      "ibmcloud cr login --client docker",
      "docker tag moteur:local de.icr.io/atelier-vision/moteur:essai-7",
      "docker push de.icr.io/atelier-vision/moteur:essai-7",
    ].join("\n"), expected: "Dans ce scénario, le poste donne d’abord un nom local à l’image. Une fois le push réussi, le dépôt distant contient le manifeste désigné par essai-7.", why: "region-set change la cible du plug-in. login authentifie le client Docker de ce poste. tag agit localement et push publie dans ICR avec l’identité de publication. Repousser un tag existant peut modifier le contenu qu’il désigne si le registre l’autorise.", source: ibm("ICR-START", "Set up a namespace, Tag the image et Push images to your namespace") },
    terminal: { navTitle: "Lire depuis le registre", title: "Tirer l’image depuis le poste du lecteur", language: "Shell · Docker et IBM Cloud CLI", snippet: [
      "# Autre poste : session IBM Cloud déjà authentifiée sous l’identité lectrice.",
      "# Prérequis : Docker, plug-in cr et droit Reader sur atelier-vision à Francfort.",
      "ibmcloud cr region-set eu-de",
      "ibmcloud cr region",
      "ibmcloud cr login --client docker",
      "ibmcloud cr image-list --restrict atelier-vision --no-trunc",
      "docker pull de.icr.io/atelier-vision/moteur:essai-7",
    ].join("\n"), expected: "Dans l’exemple après publication, la région affichée est eu-de. L’inventaire contient moteur:essai-7 et son digest complet. Un pull réussi met l’image à disposition sur le poste du lecteur.", why: "L’authentification concerne le client Docker de ce second poste. Reader couvre la consultation de l’inventaire et le pull du dépôt visé. Les identifiants qu’utilisera réellement un worker OpenShift dépendent encore de la configuration de son pod.", source: ibm("ICR-CLI", "ibmcloud cr region, login, image-list, --restrict et --no-trunc") },
  },
  "icr-namespace": {
    title: "Changer de projet en gardant exactement la même image",
    simple: "L’adresse du dépôt mène aux octets du logiciel. Le projet OpenShift sert à ranger les objets du cluster, dont les pods et les secrets. Lire les deux emplacements séparément permet de retrouver la référence qui manque.",
    real: { title: "Même compte IBM Cloud, autres projets OpenShift", detail: "IBM indique que la configuration par défaut donne généralement accès aux images privées du compte depuis le projet default. Pour un autre projet, le secret doit être disponible dans ce projet et utilisé par le pod ou son compte de service.", source: ibm("ROKS-PULL", "Default image pull secret setup et Copying an existing image pull secret") },
    setup: "Deux projets fictifs, evaluation et production, demandent de.icr.io/atelier-vision/moteur:essai-7. Dans cet exercice, chaque pod référence explicitement lecteur-icr, le worker doit contacter le registre et aucun autre moyen d’authentification n’est disponible.",
    states: [
      state("Pod dans evaluation", table("Deux emplacements indépendants", ["où chercher", "résultat"], [
        ["image", "ICR / atelier-vision", ok("moteur:essai-7")], ["secret", "cluster / evaluation", ok("lecteur-icr valide")],
      ]), "Le manifeste du pod place celui-ci dans evaluation. Le kubelet peut donc utiliser le secret lecteur-icr d’evaluation pour le registre de.icr.io.", "Les identifiants sont valides et autorisés sur atelier-vision dans le cas construit. Le tirage peut aboutir."),
      state("Pod dans production", table("Seul le projet du pod change", ["où chercher", "résultat"], [
        ["image", "ICR / atelier-vision", ok("moteur:essai-7")], ["secret", "cluster / production", pending("lecteur-icr absent")],
      ]), "Changer seulement metadata.namespace pour production. Kubernetes cherche la référence lecteur-icr dans production. Le secret du projet evaluation reste hors de cette recherche.", "Le worker ne peut plus s’authentifier dans cet exemple. Modifier le chemin ICR déplacerait la recherche de l’image sans fournir le secret manquant."),
    ],
    insight: "L’adresse de l’image détermine le dépôt distant. La paire projet du pod et nom du secret détermine la ressource locale dont proviennent les identifiants.",
    challenge: { question: "Si le nom du projet devient atelier-vision comme le namespace du registre, le worker obtient-il un droit ?", answer: "Aucune politique IAM ni aucun secret n’est créé par l’égalité des noms. Il faut toujours disposer d’un moyen d’accès valide à l’image dans le contexte du pod." },
    source: ibm("ROKS-PULL", "Understanding how to authorize your cluster et Using the image pull secret to deploy containers"),
    code: { title: "Découper l’adresse sans accès réseau", language: "Python 3", snippet: "image = 'de.icr.io/atelier-vision/moteur:essai-7'\nhote, espace, fin = image.split('/', 2)\ndepot, tag = fin.rsplit(':', 1)\nfor projet in ('evaluation', 'production'):\n    print(hote, espace, depot, tag, '| secret dans', projet)", expected: "de.icr.io atelier-vision moteur essai-7 | secret dans evaluation\nde.icr.io atelier-vision moteur essai-7 | secret dans production", why: "Le découpage est limité à la référence avec tag de l’exercice. La variable projet est fournie séparément, exactement comme dans les métadonnées du pod." },
  },
  "icr-iam": {
    title: "Suivre deux identités jusqu’au même dépôt",
    simple: "Une publication réussie renseigne sur les droits de l’identité qui a envoyé l’image. Pour un tirage, le registre évalue l’identité qui se présente à ce moment et la cible précise de sa politique.",
    real: { title: "Les actions image.push et image.pull d’ICR", detail: "Le tableau IBM attribue image.push aux rôles de service Writer et Manager. Il attribue image.pull à Reader, Writer et Manager. Les politiques d’accès au contenu peuvent cibler un namespace particulier dans une région.", source: ibm("ICR-IAM", "Access roles for using Container Registry, service actions and operations") },
    setup: "Un dépôt privé de Francfort est publié dans atelier-vision. Deux service IDs fictifs représentent l’automate ci-publication et le consommateur svc-lecture. Les identifiants sont valides, le réseau fonctionne et aucune autre politique ne leur accorde de droits.",
    states: [
      state("Les deux ciblent atelier-vision", table("Sujet, rôle, cible et opération demandée", ["rôle", "namespace ICR", "résultat"], [
        ["ci-publication · push", "Writer", "atelier-vision", ok("autorisé")], ["svc-lecture · pull", "Reader", "atelier-vision", ok("autorisé")],
      ]), "Pour chaque ligne, vérifier à la fois que le rôle couvre l’action et que la politique couvre la cible. Writer autorise le push de l’automate. Reader suffit au pull du consommateur.", "L’image peut être publiée puis récupérée. Les deux autorisations correspondent à deux sujets IAM distincts."),
      state("Le lecteur cible atelier-nlp", table("La cible du droit Reader change", ["rôle", "namespace ICR", "sur atelier-vision"], [
        ["ci-publication · push", "Writer", "atelier-vision", ok("autorisé")], ["svc-lecture · pull", "Reader", pending("atelier-nlp"), pending("refusé")],
      ]), "Garder la même adresse d’image et le même compte de publication. Donner au lecteur uniquement une politique sur atelier-nlp. Son rôle couvre toujours le verbe pull mais la ressource voulue est hors de sa portée.", "Le push fonctionne et le pull échoue. Accorder Writer au lecteur dans atelier-nlp ne changerait pas la cible de sa politique."),
    ],
    insight: "Pour expliquer l’autorisation d’ICR, relever le sujet effectivement présenté, l’action, la région et le namespace. Les droits Kubernetes de la personne qui a créé le pod se vérifient dans un autre système.",
    challenge: { question: "Le rôle Writer du publieur implique-t-il qu’il puisse lister toutes les images pour diagnostiquer un incident ?", answer: "Dans le tableau des opérations ICR, image.list est associé à Reader et Manager. Le droit de push à lui seul ne prouve donc pas le droit de lister. Il faut examiner les autres rôles de cette identité." },
    source: ibm("ICR-IAM", "Service actions and operations for using Container Registry, image.list, image.push et image.pull"),
    code: { title: "Tester l’action et la cible sans compte cloud", language: "Python 3", snippet: "actions = {'Reader': {'pull'}, 'Writer': {'push', 'pull'}}\ncible = ('eu-de', 'atelier-vision')\nfor role, espace, action in [('Writer', 'atelier-vision', 'push'),\n                            ('Reader', 'atelier-vision', 'pull'),\n                            ('Reader', 'atelier-nlp', 'pull')]:\n    print(role, espace, action, ('eu-de', espace) == cible and action in actions[role])", expected: "Writer atelier-vision push True\nReader atelier-vision pull True\nReader atelier-nlp pull False", why: "Ce calcul local isole deux actions et une politique par identité. Il illustre la portée utilisée dans l’exemple. Une décision IBM réelle dépend de l’ensemble des politiques et des contraintes applicables." },
  },
  "icr-image-pull": {
    title: "Même ImagePullBackOff, deux indices différents",
    simple: "Le mot BackOff indique que le worker attend avant de réessayer. Pour comprendre ce qui a échoué, revenir au message du tirage précédent et à la référence réellement demandée par le conteneur en attente.",
    real: { title: "Le pull secret sur un projet OpenShift", detail: "IBM documente la référence au secret de tirage dans le pod ou au travers du compte de service de son projet. Le nom du secret apparaît dans la configuration. Les identifiants et les droits qu’il représente doivent correspondre à la ressource ICR voulue.", source: ibm("ROKS-PULL", "Using the image pull secret to deploy containers et Default image pull secret setup") },
    setup: "Deux incidents simulés dans inference-demo. Dans les deux cas, le pod du moteur vLLM créé pour KServe est placé et son worker sans cache peut joindre de.icr.io. Le dépôt privé fictif contient moteur:essai-7. Les messages abrégés servent à orienter l’enquête.",
    states: [
      state("Le tag comporte une faute", table("Observer l’événement avec la référence rendue", ["indice", "valeur du cas"], [
        ["image du moteur", "tag demandé", pending("essai-77")], ["dernier échec", "registre", "manifest unknown"], ["inventaire autorisé", "tag présent", ok("essai-7")],
      ]), "Le projet et les identifiants sont corrects dans ce scénario. Comparer les deux chaînes caractère par caractère. Le manifeste demandé pour le tag essai-77 n’existe pas à cette adresse.", "La correction porte sur la référence du runtime introduite dans le pod. Le moteur n’a encore exécuté aucun code."),
      state("Le bon tag, mauvais périmètre", table("Même état d’attente, nouvel événement", ["indice", "valeur du cas"], [
        ["image du moteur", "tag demandé", ok("essai-7")], ["dernier échec", "registre", pending("unauthorized")], ["identité du secret", "politique Reader", "atelier-nlp seul"],
      ]), "Le tag demandé existe, le secret est référencé dans inference-demo et ses identifiants sont valides. Une vérification IAM établit que leur portée exclut atelier-vision. Le seul mot unauthorized n’aurait pas suffi pour distinguer cette cause d’identifiants expirés.", "La correction porte sur l’accès de lecture à la cible ou sur l’identité employée. Modifier le tag correctement orthographié ne résoudrait pas cet incident."),
    ],
    insight: "Le statut signale une phase du cycle du conteneur. Le rapprochement entre événement, référence exacte, projet, compte de service et droits effectifs permet de choisir le contrôle suivant.",
    challenge: { question: "Une requête d’inférence lente peut-elle expliquer ces deux événements de tirage ?", answer: "Dans les deux cas, le processus du moteur n’a pas démarré dans ce conteneur. Pour attribuer une latence au moteur, il faut d’abord constater son démarrage et identifier une requête qui lui est effectivement parvenue." },
    source: cite("AC-K8S-IMAGE", "ImagePullBackOff et Specifying imagePullSecrets on a Pod"),
    terminal: { navTitle: "Examiner le pod", title: "Lire l’identité du pod et son événement de tirage", language: "Shell · oc", snippet: [
      "# Renseigner un projet et un pod du contexte OpenShift consulté.",
      "projet=inference-demo", "pod=predictor-demo",
      "oc get pod \"$pod\" -n \"$projet\" -o 'custom-columns=SERVICE_ACCOUNT:.spec.serviceAccountName,SECRETS:.spec.imagePullSecrets[*].name,INIT:.spec.initContainers[*].image,IMAGES:.spec.containers[*].image'",
      'uid_pod=$(oc get pod "$pod" -n "$projet" -o jsonpath=\'{.metadata.uid}\') &&',
      '  oc get events -n "$projet" --field-selector "involvedObject.uid=$uid_pod" --sort-by=.metadata.creationTimestamp',
    ].join("\n"), expected: "La première sortie indique les noms du compte de service, des secrets et des images du pod. La seconde retrouve ses événements encore conservés, par exemple un échec Failed suivi de BackOff dans le scénario simulé.", why: "La sélection par UID isole cette incarnation du pod. Les commandes lisent les métadonnées utiles sans afficher le contenu des secrets. Elles supposent un accès oc en lecture aux pods et événements du projet." },
  },
}
