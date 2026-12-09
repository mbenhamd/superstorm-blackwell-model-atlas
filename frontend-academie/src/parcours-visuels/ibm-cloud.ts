import type { Cell, Tone, Visual } from "../ateliers/types"
import type { VisualGuide } from "./types"

const source = (id: string, at: string) => ({ id, at })
const ibm = (id: string, at: string) => source("ACA-IBM-" + id, at)
const focus = (text: string, tone: Tone = "green"): Cell => ({ text, tone })
const step = (label: string, visual: Visual, explanation: string) => ({ label, visual, explanation })
const table = (title: string, columns: string[], rows: [string, ...Cell[]][]): Visual => ({
  kind: "matrix", title, columns, rows: rows.map(([label, ...cells]) => ({label, cells})),
})
const path = (title: string, labels: string[]): Visual => ({
  kind: "graph", title,
  nodes: labels.map((label, column) => ({ id: String(column), label, column, row: 0, tone: column === labels.length - 1 ? "green" : "accent" })),
  edges: labels.slice(1).map((_, i) => ({ from: String(i), to: String(i + 1) })),
})

export const guides: Record<string, VisualGuide> = {
  "ibm-cloud-containers": {
    title: "Suivre une réplique depuis la déclaration jusqu’au premier processus",
    source: source("AC-KS-CONTROL", "KServe Controller Manager et intégration au plan de contrôle Kubernetes"),
    steps: [
      step("Déclarer la réplique", path("La demande traverse le plan de contrôle", ["Service demandé", "Contrôleur KServe", "Pod du moteur"]),
        "Dans ce scénario, un service KServe demande un moteur vLLM sur un cluster OpenShift géré par IBM. La configuration du service aboutit à un pod qui référence l’image du moteur. À ce stade, le nom de l’image décrit le programme souhaité."),
      step("Choisir un worker", table("Où placer le premier pod qui demande un GPU ?", ["GPU disponibles", "demande", "admissible"], [
        ["worker A", "0", "1", "non"], ["worker B", "1", "1", focus("oui")],
      ]), "Pour ce placement fictif, les GPU ont le type requis et toutes les autres contraintes sont satisfaites. Kubernetes peut affecter le pod au worker B. Un pod auquel aucun worker n’a été affecté reste en amont du tirage d’image sur un nœud."),
      step("Récupérer le logiciel", path("Les données arrivent sur le worker B", ["Dépôt privé ICR", "Cache d’images du worker B", "Conteneur vLLM"]),
        "Supposons le cache vide et l’accès autorisé. Le runtime de conteneurs du worker récupère le manifeste et les couches. Une copie de ce logiciel peut désormais être lancée sur B. La présence d’un tag dans ICR ne renseignait ni sur l’affectation du pod ni sur le contenu de ce cache."),
      step("Relire les états", table("Qu’est-ce qui a été établi à chaque étape ?", ["observation", "question résolue"], [
        ["ICR", "référence présente", "quoi télécharger ?"], ["cluster", "spec.nodeName = worker-b", "où exécuter ?"], ["pod", "conteneur démarré", "processus lancé ?"], ["service", focus("readiness satisfaite"), "prêt selon la sonde ?"],
      ]), "Un poids monté ou téléchargé séparément peut encore retarder la readiness après le démarrage du conteneur. Pour suivre un incident, relier chaque observation à son composant évite de conclure à partir d’une étape trop précoce."),
    ],
  },
  "ibm-cloud-container-registry": {
    title: "Suivre le manifeste et les couches entre la CI, ICR et le worker",
    source: ibm("ICR-START", "Tag the image, Push images to your namespace et vérification de l’image publiée"),
    steps: [
      step("Repérer les acteurs", { kind: "image", title: "Deux trajets pour publier puis lancer le moteur", file: "figures/ateliers/pas-icr-cycle.svg", alt: "La CI pousse une image dans ICR. Git contient sa référence, le worker la télécharge et lance le moteur servi par KServe." },
        "La chaîne de construction (CI) fabrique une image du moteur. Git peut contenir sa référence de déploiement. Au moment du tirage, le worker contacte l’hôte ICR indiqué dans cette référence. Le contenu de l’image est distribué depuis ICR."),
      step("Nommer ce qui est local", table("Avant le push, deux noms locaux pour la même image", ["nom local", "contenu"], [
        ["après construction", "moteur:local", "couches A et B"], ["après docker tag", "de.icr.io/atelier-vision/moteur:essai-7", focus("mêmes couches A et B")],
      ]), "A et B désignent deux couches fictives. L’étiquetage associe le nom complet à l’image présente sur la CI. Le manifeste décrit ces couches et leur ordre. Le client contacte ICR au moment de publier."),
      step("Publier dans le dépôt", table("Exemple avec la couche A déjà disponible pour le dépôt", ["avant push", "après push"], [
        ["couche A", "présente", "réutilisable"], ["couche B", "absente", focus("disponible")], ["essai-7", "absent", focus("désigne le manifeste")],
      ]), "Le push rend disponibles les éléments nécessaires et associe le tag distant au manifeste. Le digest complet identifie le manifeste publié. Dans cet exemple à une seule plateforme, un changement ultérieur de la couche B modifie le manifeste et donc son digest."),
      step("Tirer sur deux workers", table("Même référence distante, caches locaux différents", ["cache avant", "couches manquantes", "cache après"], [
        ["worker neuf", "vide", focus("A et B"), "A et B"], ["autre worker", "A présente", focus("B seule"), "A et B"],
      ]), "Supposons que les deux workers résolvent le même manifeste et puissent le lire. La vérification de la référence et le transfert des couches sont deux opérations différentes. Les deux workers finissent avec le même contenu tout en ayant récupéré des couches différentes."),
    ],
  },
  "icr-namespace": {
    title: "Décoder la référence avant de chercher un secret",
    source: ibm("ICR-OVERVIEW", "Regions, noms d’hôtes publics et région de Francfort"),
    steps: [
      step("Lire de gauche à droite", { kind: "tokens", title: "de.icr.io/atelier-vision/moteur:essai-7", lanes: [
        { label: "Hôte", cells: [focus("de.icr.io")] }, { label: "Namespace ICR", cells: ["atelier-vision"] }, { label: "Dépôt", cells: ["moteur"] }, { label: "Tag", cells: ["essai-7"] },
      ] }, "Le premier segment identifie le registre public régional de Francfort (eu-de). « Public » décrit ici l’hôte réseau. L’accès au contenu d’un namespace privé exige des identifiants autorisés."),
      step("Résoudre le contenu", path("La recherche se fait dans le registre désigné par l’hôte", ["atelier-vision", "dépôt moteur", "tag essai-7", "digest du manifeste"]),
        "Dans cet exemple, le tag pointe sur un manifeste pour une seule plateforme. Remplacer `:essai-7` par `@` suivi du digest complet (`sha256:` puis 64 chiffres hexadécimaux) fixe le contenu référencé dans ce dépôt. Changer l’hôte ou le namespace amène le client à interroger une autre destination."),
      step("Lire le projet ailleurs", table("Consulter les champs de l’objet pod", ["champ", "valeur fictive"], [
        ["emplacement du pod", "metadata.namespace", focus("production")], ["compte de service", "spec.serviceAccountName", "moteur"], ["identifiants de tirage", "spec.imagePullSecrets[0].name", "lecteur-icr"],
      ]), "Le projet de ce pod apparaît dans metadata.namespace. La référence lecteur-icr se résout donc vers le Secret production/lecteur-icr. Le texte atelier-vision appartient à l’adresse du registre et n’intervient pas dans cette recherche Kubernetes."),
      step("Changer un seul champ", table("Quelle destination a réellement changé ?", ["champ modifié", "lieu affecté"], [
        ["production → evaluation", "projet du pod", "où chercher lecteur-icr"], ["atelier-vision → atelier-nlp", "chemin de l’image", "namespace interrogé dans ICR"], ["essai-7 → essai-8", "tag", "manifeste à résoudre"],
      ]), "Si le projet change, la même image peut encore être demandée avec d’autres identifiants. Si seul le tag change, le worker cherche une autre référence dans le même dépôt avec le même contexte de tirage."),
    ],
  },
  "icr-iam": {
    title: "Reconstituer la chaîne entre le pod et la décision IAM",
    source: ibm("ICR-IAM", "Access policies et Service actions and operations for using Container Registry"),
    steps: [
      step("Partir du pod", path("Références nécessaires au tirage dans le scénario privé", ["Pod production", "Secret lecteur-icr", "Identité IAM svc-lecture"]),
        "Le pod fictif utilise le compte de service Kubernetes moteur dans production. Sa configuration effective référence le secret lecteur-icr du même projet. Dans ce scénario, ce secret contient les identifiants de l’identité de service IBM svc-lecture pour l’hôte régional."),
      step("Nommer l’action", table("Deux identités de service interviennent à deux moments", ["commande ou origine", "action IAM"], [
        ["ci-publication", "docker push", focus("image.push")], ["svc-lecture", "tirage du worker", focus("image.pull")],
      ]), "Le préfixe complet des actions est container-registry. Quand le worker interroge ICR, le registre évalue le droit de tirage de svc-lecture. Une session Docker personnelle authentifiée sur le poste de publication ne se transmet pas au worker."),
      step("Tester le périmètre", table("Lecteur avec Reader seulement sur eu-de / atelier-vision", ["action couverte ?", "cible couverte ?", "décision ici"], [
        ["pull · atelier-vision", "oui", "oui", focus("autorisé")], ["push · atelier-vision", "non", "oui", focus("refusé", "amber")], ["pull · atelier-nlp", "oui", "non", focus("refusé", "amber")],
      ]), "Les trois lignes isolent deux conditions. Il faut à la fois l’action correspondante et une ressource couverte. On suppose ici une seule politique applicable, un réseau joignable et des identifiants valides."),
      step("Distinguer les autorités", table("Qui vérifie quelle demande ?", ["demande", "décision"], [
        ["cluster OpenShift", "créer un pod dans production", "autorisation Kubernetes"], ["registre IBM", "tirer l’image d’atelier-vision", "politique IAM du lecteur"],
      ]), "L’opérateur peut avoir le droit de créer le pod sans posséder lui-même Reader sur ICR. Inversement, un lecteur IAM autorisé à tirer une image n’obtient aucun droit de création de pod par cette seule politique."),
    ],
  },
  "icr-image-pull": {
    title: "Remonter d’ImagePullBackOff à l’observation décisive",
    source: ibm("ROKS-PULL", "Default image pull secret setup, autres projets et référence par le compte de service"),
    steps: [
      step("Identifier le conteneur bloqué", table("Deux images possibles dans le même pod fictif", ["rôle", "état observé"], [
        ["préparation", "conteneur d’initialisation", "terminé avec succès"], ["moteur", "conteneur vLLM", focus("Waiting · ImagePullBackOff", "amber")],
      ]), "Noter projet, nom et UID du pod. Le conteneur d’initialisation a déjà terminé ici. L’image à contrôler est donc celle du moteur en attente. Sur un autre pod, la même mention pourrait concerner une image d’initialisation."),
      step("Revenir à l’événement", path("Chronologie de l’échec sur le worker déjà attribué", ["Pod placé", "Tirage d’image", "Refus du registre", "BackOff"]),
        "L’événement Failed contient un message de refus provenant du tirage. BackOff signale ensuite l’attente avant une nouvelle tentative. Avec un autre message, par exemple un délai de connexion vers l’hôte, les premiers contrôles porteraient sur le réseau."),
      step("Comparer les références", table("Observations possibles en lecture seule", ["endroit interrogé", "valeur fictive"], [
        ["image du moteur", "spec.containers", "de.icr.io/atelier-vision/moteur:essai-7"], ["tag présent", "inventaire ICR du lecteur d’audit", "essai-7"], ["identité Kubernetes", "spec.serviceAccountName", "moteur"], ["référence de secret", "spec.imagePullSecrets", focus("lecteur-icr")],
      ]), "L’inventaire indique que le tag est visible par l’identité qui effectue le contrôle. Le worker peut présenter une autre identité. Vérifier la présence de production/lecteur-icr, puis faire vérifier la validité des identifiants pour de.icr.io et leur droit de tirage sur atelier-vision."),
      step("Reprendre après le tirage", table("Trois indices successifs dans un redémarrage réussi", ["observation", "ce qu’elle établit"], [
        ["image", "Pulled", "contenu disponible sur le worker"], ["processus", "Started", "conteneur démarré"], ["sonde", focus("Ready"), "critère de disponibilité satisfait"],
      ]), "Après rétablissement du droit de lecture dans cet exemple, le tirage peut aboutir lors d’une nouvelle tentative. Distinguer ces observations permet de poursuivre correctement si le processus démarre puis échoue à charger ses poids. Les noms et les causes présentés ici sont simulés."),
    ],
  },
}
