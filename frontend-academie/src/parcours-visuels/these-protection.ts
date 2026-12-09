import { bars, hi, lanes, matrix } from "../ateliers/architecture-schema"
import type { VisualGuide } from "./types"

export const guides: Record<string, VisualGuide> = {
  "moyenne-chiffree-ckks": {
    title: "Suivre deux coordonnées du gabarit à l’erreur de lecture",
    source: { id: "ACA-THESE-TENSEAL", at: "Section 3, organisation des emplacements et opérations élémentaires", page: 3 },
    steps: [
      {
        label: "Ranger x et y",
        visual: lanes("Même ordre d’empaquetage chez A et B", [
          ["Emplacement", "1 · horizontal", "2 · vertical"],
          ["Gabarit A", hi("+2 mm"), "+6 mm"], ["Gabarit B", hi("+10 mm"), "−2 mm"],
        ]),
        explanation: "L’entrée verticale de B vaut −2 mm. Elle doit être additionnée à la coordonnée verticale de A. Chaque atelier encode ses propres coordonnées dans cet ordre, puis chiffre son vecteur sous la clé publique commune.",
      },
      {
        label: "Suivre le circuit",
        visual: { kind: "graph", title: "Deux multiplications par des scalaires publics et une addition", nodes: [
          { id: "a", label: "Chiffré de A", column: 0, row: 0 }, { id: "b", label: "Chiffré de B", column: 0, row: 1 },
          { id: "pa", label: "A pondéré", column: 1, row: 0 }, { id: "pb", label: "B pondéré", column: 1, row: 1 },
          { id: "s", label: "Somme chiffrée", column: 2, row: 0, tone: "green" },
        ], edges: [
          { from: "a", to: "pa", label: "× 3/4" }, { from: "b", to: "pb", label: "× 1/4" },
          { from: "pa", to: "s", label: "+" }, { from: "pb", to: "s", label: "+" },
        ] },
        explanation: "Chaque coefficient s’applique aux deux emplacements d’un chiffré. Une fois les opérandes compatibles, leur addition livre un chiffré dont le premier emplacement représente l’abscisse moyenne et le deuxième l’ordonnée moyenne.",
      },
      {
        label: "Recalculer en clair",
        visual: matrix("Référence du contrôle numérique", ["horizontal", "vertical"], [
          ["Contribution de A", "3/4 × 2 = 1,5", "3/4 × 6 = 4,5"],
          ["Contribution de B", "1/4 × 10 = 2,5", "1/4 × (−2) = −0,5"],
          ["Cible en mm", hi("4"), hi("4")],
        ]),
        explanation: "Un contrôleur disposant des données fictives peut effectuer ce calcul indépendamment. Il fixe ainsi les cibles pour une comparaison après déchiffrement. Dans le protocole, le serveur reçoit les vecteurs chiffrés.",
      },
      {
        label: "Lire la tolérance",
        visual: bars("Écarts hypothétiques sur x et y, après décodage", "µm", 5, [
          ["Écart sur x", 3], ["Tolérance", 3.5, "amber"], ["Écart sur y", 4, "red"],
        ]),
        explanation: "Avec x = 3,997 mm et y = 4,004 mm, les écarts valent 3 et 4 micromètres puisque 1 mm vaut 1 000 µm. Pour un seuil de 3,5 µm sur chaque axe, y dépasse la tolérance de 0,5 µm. Ces nombres illustrent une décision de contrôle sur des lectures fictives.",
      },
    ],
  },
  "separation-des-cles": {
    title: "Suivre les droits de lecture d’une somme de pièces",
    source: { id: "ACA-THESE-TENSEAL", at: "Section 2.1, clé publique de chiffrement et clé secrète de déchiffrement", page: 2 },
    steps: [
      {
        label: "Répartir les rôles",
        visual: matrix("Inventaire de la situation fictive", ["élément détenu", "valeur lisible avant remise"], [
          ["Chaque atelier", "clé publique", "son propre compte"],
          ["Calculateur", "contexte public", "effectif admis"],
          ["Autorité", hi("clé secrète"), "selon les contrôles de remise"],
          ["Bureau", "droit de réception", "aucune valeur des ateliers"],
        ]),
        explanation: "Le tableau sépare ce que chaque rôle doit pouvoir lire pendant le tour de ce que la détention d’une clé lui permet techniquement. Une autorité possédant la clé secrète doit elle-même être digne de confiance et n’accepter que les demandes admissibles.",
      },
      {
        label: "Suivre les messages",
        visual: { kind: "graph", title: "L’autorité contrôle le passage au clair", nodes: [
          { id: "sites", label: "Ateliers", column: 0, row: 0 },
          { id: "calc", label: "Calculateur", column: 1, row: 0 },
          { id: "aut", label: "Autorité", column: 2, row: 0 },
          { id: "bur", label: "Bureau désigné", column: 3, row: 0, tone: "green" },
        ], edges: [
          { from: "sites", to: "calc", label: "chiffrés" }, { from: "calc", to: "aut", label: "somme" },
          { from: "aut", to: "bur", label: "total lu" },
        ] },
        explanation: "Le calculateur transmet un chiffré de la somme. L’autorité vérifie que le chiffré correspond à l’addition des chiffrés admis, contrôle le destinataire puis déchiffre la somme autorisée. Dans ce scénario, le bureau reçoit la lecture du total et le calculateur conserve les messages chiffrés.",
      },
      {
        label: "Statuer sur la demande",
        visual: lanes("Une remise au plus, au terme du même tour", [
          ["Trois contributions", "A · B · C", "somme vérifiée", "bureau désigné", hi("1 remise", "green")],
          ["Deux contributions", "A · B", hi("effectif < 3", "amber"), "tour clos", hi("0 remise", "muted")],
        ]),
        explanation: "Lorsque A = 4, B = 7 et C = 3 pièces, le destinataire du groupe complet reçoit une lecture voisine de 14. Dans l’autre situation, le dossier C arrive après la clôture. Un effectif admis de deux laisse l’agrégat sous forme chiffrée.",
      },
      {
        label: "Interpréter les nombres",
        visual: matrix("Deux décomptes dans le cas complet", ["valeur", "ce qu’elle désigne"], [
          ["Règle d’effectif", hi("3 contributions"), "taille minimale du groupe"],
          ["Clé secrète entière", hi("1 détenteur"), "capacité technique de lecture"],
          ["Sortie autorisée", "1 total", "information remise au bureau"],
        ]),
        explanation: "Passer le seuil d’effectif de trois à quatre empêche toute remise dans ce tour de trois ateliers. Cela ne transforme pas la clé unique en clé collective. Une construction cryptographique à seuil demanderait que plusieurs détenteurs de parts collaborent au déchiffrement.",
      },
    ],
  },
  "mediane-geometrique": {
    title: "Observer deux pas de Weiszfeld dans le plan",
    source: { id: "ACA-THESE-RFA", at: "Annexe C.2, équation 15, moyenne renormalisée avec poids inverses", page: 27 },
    steps: [
      {
        label: "Placer les balises",
        visual: matrix("Repères du plan, en unités de longueur", ["x = −2", "x = 0", "x = 2"], [
          ["y = 4", "·", hi("C"), "·"], ["y = 2", "·", "·", "·"],
          ["y = 0", hi("A"), hi("départ", "amber"), hi("B")],
        ]),
        explanation: "Le départ se situe à l’origine. Les deux balises latérales sont symétriques. À chaque pas, leurs poids sont égaux et leurs abscisses s’annulent. Il suffit donc de suivre l’ordonnée du centre.",
      },
      {
        label: "Normaliser les inverses",
        visual: bars("Répartition du poids total au premier pas", "%", 100, [
          ["A", 40], ["B", 40], ["C", 20, "green"],
        ]),
        explanation: "Les trois distances valent 2, 2 et 4. Leurs inverses valent 0,5, 0,5 et 0,25. Diviser par leur somme 1,25 donne les parts du graphique. Seule C a une ordonnée non nulle, d’où y = 20 % × 4 = 0,8.",
      },
      {
        label: "Changer de point de vue",
        visual: matrix("Distances et objectif après chaque déplacement", ["centre initial", "après un pas", "après deux pas"], [
          ["Ordonnée", "0", "0,800", "≈ 1,007"], ["Somme des distances", "8", "≈ 7,508", hi("≈ 7,471")],
        ]),
        explanation: "À y = 0,8, la distance à A est la racine carrée de 2² + 0,8², soit environ 2,154, comme pour B. C se trouve à 3,2. La nouvelle moyenne pondérée atteint y ≈ 1,007. La baisse de l’objectif permet de suivre le progrès de l’itération.",
      },
      {
        label: "Repérer les intermédiaires",
        visual: lanes("Opérations requises par un pas", [
          ["Géométrie", "différences", "carrés", "somme", "racine"],
          ["Pondération", "inverses", "somme des poids", "normalisation"],
        ]),
        explanation: "Sur des chiffrés CKKS, une approximation de l’inverse de la racine peut remplacer deux opérations, à condition de connaître une plage de distances adaptée. Révéler un agrégat intermédiaire pour calibrer ou normaliser change les informations vues par le détenteur de la clé. Un écart mesuré après un seul pas se compare au même pas en clair, avant toute conclusion sur la médiane convergée.",
      },
    ],
  },
  "confidentialite-differentielle": {
    title: "Du plafond d’un atelier au budget de deux publications",
    source: { id: "ACA-THESE-DWORK-ROTH", at: "Sections 3.3 et 3.5, mécanisme de Laplace et composition", page: 36 },
    steps: [
      {
        label: "Former deux voisins",
        visual: lanes("D′ ajoute un atelier entier à D", [
          ["D · tâches brutes", "A = 5", "B = 2", "C = 0"],
          ["D′ · tâches brutes", "A = 5", "B = 2", "C = 0", hi("nouvel atelier = 9")],
        ]),
        explanation: "L’unité protégée est un atelier pour toute la période. D et D′ diffèrent par présence ou absence de cet atelier. Le nouvel atelier a réalisé neuf tâches, qui appartiennent toutes à la même unité de confidentialité.",
      },
      {
        label: "Prouver la sensibilité",
        visual: matrix("Effet du plafonnement à trois tâches par atelier", ["D", "D′", "écart"], [
          ["Somme brute", "7", "16", "9"], ["Somme plafonnée", "5", "8", hi("3")],
        ]),
        explanation: "Tout atelier apporte entre 0 et 3 au total plafonné, donc aucun ajout ou retrait ne peut le déplacer de plus de 3. Les deux jeux représentés atteignent exactement 3. Le majorant est atteint, ce qui établit la sensibilité globale de cette somme.",
      },
      {
        label: "Lire une borne",
        visual: matrix("Deux usages de la probabilité", ["quantité", "lecture"], [
          ["Garantie", "exp(ε) × P′ + δ", "borne pour tout événement"],
          ["Bruit de Laplace", "Δ/ε = 3/0,75 = 4", "échelle en tâches"],
          ["Erreur > 4 tâches", "exp(−4/4) ≈ 0,368", "probabilité sous cette loi"],
        ]),
        explanation: "P′ désigne la probabilité du même événement de sortie sur le jeu voisin. Ici, δ = 0 et le facteur multiplicatif vaut exp(0,75) ≈ 2,117. L’échelle de 4 tâches sert au calcul de précision sur un jeu fixé. La confidentialité compare les distributions sur deux jeux voisins.",
      },
      {
        label: "Composer les sorties",
        visual: bars("Borne de composition de base, δ = 0", "unités de ε", 1.5, [
          ["Publication 1", 0.75], ["Publication 2", 0.75], ["Deux résultats réunis", 1.5, "amber"],
        ]),
        explanation: "Pour deux nouveaux tirages indépendants sur les mêmes ateliers, avec ε = 0,75 chacun, la composition de base donne ε = 1,5 pour le couple des sorties. Recopier à l’identique la première sortie déjà publiée relève du post-traitement et ne consomme aucun budget supplémentaire.",
      },
    ],
  },
}
