import type { Citation, Lesson } from "../types"
import { etape } from "./langage-schema"

export const publications = {
  fedavg: { id: "ACA-THESE-FEDAVG", page: 5, at: "Algorithme 1, FederatedAveraging et ClientUpdate. L’objectif pondéré est donné après l’équation (1), p. 3 du PDF." },
  cadence: { id: "ACA-THESE-FEDAVG", page: 4, at: "§ 2, passage sur B (taille du mini-lot), E (époques locales) et le nombre de mises à jour clientes." },
  derive: { id: "ACA-THESE-SCAFFOLD", page: 4, at: "§ 3 et figure 1, déplacement vers les optima locaux. Le § 4 introduit les variables de contrôle." },
  prox: { id: "ACA-THESE-FEDPROX", page: 4, at: "§ 3, objectif local proximal et algorithme 2. Le modèle global du tour sert de référence." },
  bn: { id: "ACA-THESE-BATCHNORM", page: 4, at: "Algorithme 1 et § 3.1, transformation par mini-lot et usage de statistiques fixes en inférence." },
  fedbn: { id: "ACA-THESE-FEDBN", page: 16, at: "Annexe C, algorithme 1, sélection des couches à agréger. Le § 4.1 présente la méthode." },
} satisfies Record<string, Citation>

export const lessons: Lesson[] = [
  {
    id: "fedavg", chapter: "these", title: "FedAvg et la moyenne des modèles",
    question: "Deux clients rendent des poids différents. Quel modèle le serveur rediffuse-t-il ?",
    definition: "Dans FedAvg, le serveur envoie les mêmes paramètres aux clients du tour. Chacun modifie sa copie sur ses exemples. Le serveur combine ensuite les paramètres correspondants des copies locales. Si chaque client minimise la moyenne uniforme des pertes de ses exemples et que tous participent, pondérer les clients par effectif donne à chaque exemple le même coefficient dans l’objectif global.",
    steps: [
      etape("Fixer le point de départ", "Le paramètre partagé vaut 4. A et B en reçoivent chacun une copie. Les jeux locaux disjoints contiennent respectivement 2 et 6 exemples."),
      etape("Entraîner séparément", "Après l’optimisation locale, A rend 2 et B rend 6. Leurs déplacements depuis 4 valent donc −2 et +2.", "pas-locaux"),
      etape("Pondérer les retours", "A porte 2/8 des exemples et B en porte 6/8. Le nouveau poids vaut (2 × 2 + 6 × 6)/8 = 5. Ajouter à 4 la moyenne pondérée des déplacements donne le même résultat."),
      etape("Évaluer le nouvel état", "Charger la valeur 5 et calculer la métrique sur un jeu de validation commun. Pour un réseau non linéaire, la performance de la moyenne des poids se mesure en évaluant ce réseau."),
    ],
    example: "Si le client A détenait à son tour six exemples, sans changement des poids renvoyés, le serveur ferait (6 × 2 + 6 × 6)/12 = 4. Les deux modèles locaux seraient identiques à ceux du premier calcul. Seule leur influence dans l’objectif aurait changé.",
    caveat: "Préciser quels tenseurs sont partagés. La formule porte ici sur un paramètre entraînable. Les statistiques de normalisation, compteurs entiers et états de l’optimiseur ont chacun une fonction distincte. Un contrôle à un seul client permet de vérifier la boucle locale, mais seule la participation de plusieurs clients exerce la pondération.",
    sources: [publications.fedavg, publications.fedbn],
    aliases: ["apprentissage fédéré", "federated averaging", "moyenne pondérée", "delta client"],
    related: ["pas-locaux", "derive-clients", "statistiques-batchnorm"],
  },
  {
    id: "pas-locaux", chapter: "these", title: "Pas locaux entre deux agrégations",
    question: "Comment changer la cadence des échanges en gardant un budget d’apprentissage comparable ?",
    definition: "Un pas local est une mise à jour des paramètres d’un client par son optimiseur. Un tour regroupe le travail local suivi d’une agrégation. Une époque compte un parcours du jeu local. Ces trois unités coïncident seulement dans des configurations particulières.",
    steps: [
      etape("Compter les exemples vus", "Chaque client traite 12 microlots successifs de deux exemples. Cela fait 24 présentations d’exemples par client, y compris si certains reviennent plusieurs fois."),
      etape("Choisir les frontières", "Quatre tours de trois microlots et trois tours de quatre microlots couvrent tous deux les douze microlots. Si chaque microlot déclenche un pas, chaque client effectue douze mises à jour dans les deux cas."),
      etape("Suivre l’accumulation", "Si l’optimiseur attend trois microlots et jette tout reliquat à chaque frontière, le premier calendrier applique quatre pas. Le second en applique trois et laisse un microlot sans pas à la fin de chacun des trois tours.", "sgd"),
      etape("Apparier les autres choix", "Fixer clients, état initial, ordre des microlots, taux à chaque pas, précision et validation. Indiquer aussi si les moments de l’optimiseur persistent entre les tours. Il faut compter les pas réellement appliqués."),
    ],
    example: "Avec quatre tours à trois pas par client, passer à quatre tours à six pas double le travail local. Passer plutôt à deux tours à six pas conserve douze mises à jour, mais divise par deux les occasions de repartir d’un modèle commun. Les deux comparaisons répondent à des questions différentes.",
    caveat: "Un même budget d’exemples ne fixe ni le nombre de pas acceptés ni leur ordre. Des pas simultanés chez plusieurs clients ne donnent pas autant de mises à jour successives d’un modèle unique. Comparer les modèles à la même échéance sur le même jeu.",
    sources: [publications.cadence, publications.fedavg],
    aliases: ["époque locale", "local steps", "accumulation de gradients", "budget d’optimisation", "tour fédéré"],
    related: ["fedavg", "sgd", "derive-clients"],
  },
  {
    id: "derive-clients", chapter: "these", title: "Dérive des trajectoires clientes",
    question: "Comment deux clients peuvent-ils éloigner le modèle de l’optimum commun alors que chacun descend sa propre perte ?",
    definition: "La dérive cliente apparaît lorsque les mises à jour calculées successivement sur les objectifs locaux s’écartent de celles que l’objectif global aurait produites. Au premier pas, les clients évaluent leur gradient au même point. Au suivant, chacun le calcule sur sa propre copie déjà modifiée.",
    steps: [
      etape("Définir l’optimum commun", "Deux clients ont le même effectif. Les pentes de leurs pertes sont gA(w) = w + 2 et gB(w) = 2w − 2. Leur moyenne vaut 1,5w. Le minimum de la perte globale est donc w = 0.", "gradient"),
      etape("Faire un pas depuis zéro", "Avec un taux de 0,5, A se déplace vers −1 et B vers +1. Une synchronisation immédiate redonne zéro, comme un pas sur la perte commune.", "fedavg"),
      etape("Reporter la moyenne", "A poursuit depuis −1 avec une pente de 1 et atteint −1,5. B est déjà à son minimum +1 et y reste. Les deux états ont maintenant pour moyenne −0,25."),
      etape("Comparer à travail égal", "Si l’on avait synchronisé après chaque pas, le second pas serait reparti de zéro et la moyenne serait encore zéro. Chaque client a évalué deux gradients dans les deux expériences.", "pas-locaux"),
    ],
    example: "Pour les pertes FA(w) = (w + 2)²/2 et FB(w) = (w − 1)², la moyenne des pertes vaut 1,5 au départ. En −0,25, elle vaut environ 1,547. Le client A a pourtant baissé sa propre perte de 2 à 0,125, et B de 1 à 0.",
    caveat: "Des déplacements opposés peuvent être précisément ceux qu’attend l’objectif global. Pour attribuer un écart à la désynchronisation, comparer à une trajectoire synchronisée appariée et évaluer le même objectif. Dans un réseau, le bruit des lots et la mémoire de l’optimiseur peuvent aussi infléchir les directions.",
    sources: [publications.derive, publications.fedavg],
    aliases: ["client drift", "dérive locale", "hétérogénéité statistique", "annulation directionnelle"],
    related: ["pas-locaux", "fedavg", "fedprox"],
  },
  {
    id: "fedprox", chapter: "these", title: "FedProx et le rappel vers le modèle global",
    question: "À quel moment un client commence-t-il à sentir la pénalité de proximité ?",
    definition: "Pendant le tour t, FedProx demande au client k de réduire Fk(w) + (μ/2)‖w − wₜ‖². Fk est sa perte locale et wₜ une copie fixe des paramètres reçus. Le coefficient μ ≥ 0 règle le coût d’un éloignement. La pénalité intervient dans l’entraînement local, avant l’agrégation.",
    steps: [
      etape("Garder une référence", "Le serveur diffuse wₜ = 2. Le client conserve une copie fixe de 2 pendant tout le tour. Son objectif de tâche (w − 6)²/2 l’attire vers 6."),
      etape("Calculer le premier pas", "Le gradient proximal vaut μ(w − 2). Au départ, il est nul, même pour μ = 2. Une descente de gradient de taux 0,25 fait passer le poids de 2 à 3 pour les deux valeurs de μ.", "gradient"),
      etape("Observer le rappel", "En w = 3, le gradient de tâche vaut −3. Avec μ = 2, le rappel ajoute +2. Le pas est +0,25 et le poids atteint 3,25. Avec μ = 0, il atteint 3,75."),
      etape("Renouveler la référence", "Les paramètres issus des résolutions locales sont combinés. Au tour suivant, la référence devient le nouveau modèle global. L’article autorise une résolution locale approximative et des quantités de travail différentes selon les clients."),
    ],
    example: "Sur cette quadratique, le minimum exact de l’objectif pénalisé vérifie w − 6 + 2(w − 2) = 0, soit w = 10/3. Le second pas a atteint 3,25. Rendre un état après deux pas et résoudre exactement le sous-problème correspondent à deux budgets différents.",
    caveat: "La distance au point de départ mesure l’effet du rappel. Pour juger la qualité globale, comparer μ à zéro à données, tirages, optimiseur, agrégation et échéance identiques, puis évaluer sur la même validation. Une pénalité forte peut freiner un déplacement local utile.",
    sources: [publications.prox],
    aliases: ["federated proximal", "terme proximal", "pénalité quadratique", "proximité"],
    related: ["derive-clients", "fedavg", "pas-locaux"],
  },
  {
    id: "statistiques-batchnorm", chapter: "these", title: "Les statistiques de BatchNorm en fédéré",
    question: "Quel état de normalisation faut-il charger avant d’évaluer un modèle fédéré ?",
    definition: "Pour un canal, BatchNorm calcule y = γ(x − m)/√(v + ε) + β. Pendant l’entraînement, m et v viennent du mini-lot. En inférence avec suivi des statistiques, le modèle utilise des estimations mémorisées. L’optimiseur apprend les paramètres affines γ et β. La couche actualise séparément ses estimations des moments.",
    steps: [
      etape("Observer un canal", "A observe les activations 1 et 3, B observe 5 et 7. Leurs moyennes valent 2 et 6. Chacune des deux variances de population vaut 1."),
      etape("Réunir les moments", "Sur les quatre valeurs, la moyenne vaut 4 et la variance vaut (9 + 1 + 1 + 9)/4 = 5. La simple moyenne des variances locales donne 1. La dispersion entre les moyennes locales apporte les quatre unités manquantes."),
      etape("Choisir l’état à l’inférence", "Avec γ = 1, β = 0 et ε négligeable, l’activation 3 donne environ +1 avec les moments de A et −3 avec ceux de B. La même entrée et les mêmes paramètres affines produisent donc deux sorties."),
      etape("Définir la politique fédérée", "FedBN conserve chez chaque client les couches BatchNorm, y compris les paramètres affines et les statistiques, et partage les autres couches. Une évaluation sur un nouveau site demande de préciser quelle couche locale ou quelle calibration est utilisée."),
    ],
    example: "Si une couche amont ajoute 4 à toutes les activations et que la moyenne mémorisée croît aussi de 4, la sortie normalisée est inchangée à variance et paramètres affines fixes. Remplacer seulement la moyenne suffit à déplacer la sortie. Ce croisement teste l’accord entre un réseau et ses statistiques finales.",
    caveat: "La variance 5 est celle d’une population finie connue avec le diviseur n. Les statistiques courantes d’un réseau dépendent de la convention d’estimation, de l’ordre des lots et des poids qui ont produit les activations. Une recalibration à poids gelés renseigne sur l’état final et ne reconstitue pas la trajectoire d’apprentissage.",
    sources: [publications.bn, publications.fedbn],
    aliases: ["FedBN", "batch normalization", "running mean", "running variance", "recalibration"],
    related: ["fedavg", "pas-locaux", "gradient"],
  },
]
