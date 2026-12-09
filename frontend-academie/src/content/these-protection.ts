import type { Lesson } from "../types"

export const lessons: Lesson[] = [
  {
    id: "moyenne-chiffree-ckks", chapter: "these", title: "Calculer une moyenne chiffrée avec CKKS",
    question: "Comment additionner deux vecteurs dont le serveur ne peut lire aucune coordonnée ?",
    definition: "Le schéma de Cheon, Kim, Kim et Song (CKKS) permet de calculer sur des nombres réels ou complexes encodés et chiffrés. Une addition agit sur les emplacements de même indice. Avec des poids publics de somme un, le serveur peut calculer un chiffré de la moyenne pondérée. Après déchiffrement et décodage, on obtient une approximation de cette moyenne.",
    steps: [
      { label: "Aligner les coordonnées", detail: "Chaque participant place par exemple un déplacement horizontal dans le premier emplacement et un déplacement vertical dans le second. Tous utilisent les mêmes unités, le même ordre de coordonnées et un contexte cryptographique compatible, ici la même clé publique." },
      { label: "Appliquer les poids", detail: "Pour donner trois voix à A et une à B, les coefficients publics sont 3/4 et 1/4. Le serveur multiplie chaque vecteur chiffré par son coefficient en clair. Il ajuste les échelles et les niveaux des opérandes selon la bibliothèque avant de les additionner." },
      { label: "Additionner par emplacement", detail: "Les abscisses s’additionnent entre elles, comme les ordonnées. Cette opération entre vecteurs alignés conserve deux coordonnées. Une somme entre les emplacements d’un même vecteur demanderait d’autres opérations." },
      { label: "Quantifier l’écart", detail: "Dans un exercice de contrôle, le destinataire autorisé déchiffre l’agrégat. Pour une référence en clair calculée sur les mêmes entrées et les mêmes poids, l’erreur absolue maximale est le plus grand écart absolu parmi les coordonnées.", lesson: "separation-des-cles" },
    ],
    example: "Deux gabarits fictifs donnent les déplacements A = (2, 6) et B = (10, −2) en millimètres. Les poids 3/4 et 1/4 donnent (4, 4) mm en clair. Si un énoncé fournit les lectures décodées x = 3,997 mm et y = 4,004 mm, l’écart maximal vaut 0,004 mm. Ces lectures inventées servent au calcul de l’erreur.",
    caveat: "La précision dépend des valeurs, de l’encodage, des paramètres et du circuit exécuté. Un exercice sur deux coordonnées fournit une référence arithmétique. Établir la précision et le coût d’une agrégation de modèle demanderait des mesures à la dimension visée, avec les paramètres et le protocole retenus.",
    sources: [
      { id: "ACA-THESE-CKKS", at: "Résumé de Cheon et al., addition et multiplication approchées, remise à l’échelle et encodage par lots" },
      { id: "ACA-THESE-TENSEAL", at: "Section 3, opérations emplacement par emplacement de CKKSVector avec des opérandes chiffrés ou en clair", page: 3 },
    ],
    related: ["separation-des-cles", "mediane-geometrique"], aliases: ["CKKS", "chiffrement homomorphe", "somme pondérée chiffrée", "empaquetage"],
  },
  {
    id: "separation-des-cles", chapter: "these", title: "Séparer les clés et autoriser un déchiffrement",
    question: "Qui peut calculer, qui peut lire et qui décide quelle sortie sera révélée ?",
    definition: "Dans un protocole CKKS à clé publique commune, les participants chiffrent leurs valeurs et un serveur évalue le calcul avec le contexte public nécessaire. Une autorité distincte conserve la clé secrète. La politique de déchiffrement fixe les objets admissibles, leurs destinataires et les conditions de leur remise.",
    steps: [
      { label: "Distribuer le contexte public", detail: "Les clients reçoivent la clé publique. Le serveur reçoit les paramètres et, pour les opérations qui les exigent, les clés d’évaluation appropriées. La clé secrète reste chez l’autorité. Un client connaît encore sa propre valeur avant chiffrement." },
      { label: "Spécifier la sortie", detail: "Une politique fictive peut autoriser une unique somme finale par tour pour un destinataire désigné, avec au moins trois contributions distinctes admises. Le tour, le groupe, l’opération et le destinataire font partie de la décision." },
      { label: "Vérifier la demande", detail: "L’autorité doit pouvoir rattacher le chiffré soumis au calcul et aux contributions admises, par exemple en refaisant l’addition sur les chiffrés d’entrée authentifiés. Un simple compteur communiqué par le serveur laisse cette correspondance à vérifier." },
      { label: "Suivre la remise en clair", detail: "Après validation, l’autorité déchiffre la somme et la remet au destinataire autorisé. Ce destinataire apprend sa valeur. L’effectif, les heures d’envoi et les autres métadonnées visibles dépendent aussi du protocole.", lesson: "confidentialite-differentielle" },
    ],
    example: "Un tour fictif attend trois ateliers. Deux seulement ont fourni une contribution admissible à la clôture. Le serveur peut former une somme chiffrée de deux termes. Avec une règle de remise fixée à trois ateliers, le nombre de sorties en clair autorisées pour ce tour est zéro.",
    caveat: "Le seuil d’effectif illustré est une règle de remise. Dans un déchiffrement cryptographique à seuil, plusieurs détenteurs doivent fournir des parts pour déchiffrer. Ici, l’unique détenteur a matériellement la capacité de déchiffrer. La séparation effective dépend de l’isolement, des contrôles de requêtes et de l’hypothèse de non-collusion.",
    sources: [
      { id: "ACA-THESE-TENSEAL", at: "Section 2.1, clé secrète, clé publique et clés dédiées à la rotation et à la relinéarisation", page: 2 },
      { id: "ACA-THESE-THRESHOLD", at: "Introduction, paragraphes « MHE-based MPC » et « Access-Structures », déchiffrement collectif et seuil de détenteurs" },
    ],
    related: ["moyenne-chiffree-ckks", "confidentialite-differentielle"], aliases: ["clé secrète", "déchiffreur", "autorité de déchiffrement", "clé d’évaluation", "modèle de confiance"],
  },
  {
    id: "mediane-geometrique", chapter: "these", title: "Approcher la médiane géométrique",
    question: "Où placer un point pour minimiser la somme de ses distances à trois repères ?",
    definition: "La médiane géométrique d’un ensemble de vecteurs minimise la somme de leurs distances euclidiennes à un même centre. Des poids de base positifs peuvent pondérer ces distances. Chaque vecteur intervient comme un point du plan ou de l’espace, avec toutes ses coordonnées prises ensemble.",
    steps: [
      { label: "Fixer l’objectif", detail: "Pour trois repères de même poids, on additionne trois longueurs. La moyenne arithmétique minimise la somme des longueurs au carré. Ces deux objectifs peuvent choisir des centres différents." },
      { label: "Mesurer depuis le centre", detail: "L’itération classique de Weiszfeld part d’un centre provisoire z et calcule une distance dᵢ entre chaque point xᵢ et z. Lorsque toutes les distances sont positives, le coefficient provisoire du point vaut son poids de base divisé par dᵢ." },
      { label: "Former le centre suivant", detail: "On additionne les vecteurs multipliés par leurs coefficients, puis on divise par la somme des coefficients. À l’itération suivante, toutes les distances repartent du nouveau centre. Une distance nulle demande un traitement spécifique. Une variante lissée fixe par exemple un plancher positif au dénominateur et modifie l’objectif." },
      { label: "Lire la portée d’un calcul", detail: "En clair, les distances, racines et divisions sont disponibles. Pour évaluer ces opérations sur des chiffrés CKKS, il faut préciser les approximations, leur domaine et la profondeur du circuit. Si une autorité déchiffre le centre provisoire ou le facteur de normalisation, le calcul devient hybride.", lesson: "moyenne-chiffree-ckks" },
    ],
    example: "Depuis l’origine, trois repères (−2, 0), (2, 0) et (0, 4) se trouvent à 2, 2 et 4 unités. Les poids provisoires 1/2, 1/2 et 1/4 donnent un premier centre d’abscisse nulle et d’ordonnée 0,8. La somme des distances passe de 8 à environ 7,508. On peut reprendre le calcul depuis cette nouvelle position.",
    caveat: "Un pas de Weiszfeld produit un centre provisoire. Sa proximité avec la solution s’étudie avec un critère d’arrêt et la valeur de l’objectif. La robustesse d’un entraînement fédéré et la confidentialité des intermédiaires demandent chacune des hypothèses et des vérifications propres au protocole.",
    sources: [
      { id: "ACA-THESE-WEISZFELD", at: "Weiszfeld, Tohoku Mathematical Journal 43, article sur la somme minimale des distances" },
      { id: "ACA-THESE-RFA", at: "Annexe C.2, équations 15 et 16, itérations classique et lissée et cas de coïncidence", page: 27 },
    ],
    related: ["moyenne-chiffree-ckks", "separation-des-cles"], aliases: ["Weiszfeld", "médiane spatiale", "médiane de points", "RFA"],
  },
  {
    id: "confidentialite-differentielle", chapter: "these", title: "Définir une garantie de confidentialité différentielle",
    question: "Que faut-il borner avant d’ajouter du bruit à une statistique publiée ?",
    definition: "Un mécanisme aléatoire M satisfait la confidentialité différentielle (ε, δ) si, pour toute paire de jeux voisins D et D′ et tout ensemble de sorties S, P[M(D) ∈ S] ≤ exp(ε) × P[M(D′) ∈ S] + δ. Le voisinage est symétrique, donc la borne vaut aussi en échangeant D et D′. Les probabilités portent sur les tirages internes du mécanisme.",
    steps: [
      { label: "Choisir l’unité", detail: "Si l’unité est un participant, ajouter ou retirer toute sa contribution crée deux jeux voisins. Si l’unité est un événement, un seul événement change. Plusieurs événements par participant donnent alors deux questions de confidentialité différentes." },
      { label: "Borner la sensibilité", detail: "Pour une somme scalaire, la sensibilité est le plus grand écart absolu de la somme entre deux jeux voisins. Plafonner à trois le total non négatif de chaque participant borne à trois l’effet d’un ajout ou d’un retrait. Un participant qui atteint le plafond réalise cet écart." },
      { label: "Choisir la loi de bruit", detail: "Pour une sensibilité Δ et ε positif, le mécanisme de Laplace ajoute à la somme un bruit centré d’échelle Δ/ε. Sa garantie théorique a δ = 0. En général, ε règle le facteur multiplicatif de la borne et δ une marge additive sur les probabilités." },
      { label: "Compter les publications", detail: "Si les mêmes participants peuvent intervenir dans deux publications à tirages indépendants, de budgets (ε₁, 0) et (ε₂, 0), la composition de base donne une garantie (ε₁ + ε₂, 0) pour les deux résultats ensemble." },
    ],
    example: "Dans un décompte fictif de tâches terminées, chaque atelier apporte au plus trois unités après plafonnement. Avec ε = 0,75, l’échelle du bruit vaut 3/0,75 = 4 tâches. C’est aussi l’erreur absolue moyenne du bruit de Laplace par rapport à la somme plafonnée. Le plafonnement peut déjà avoir écarté des tâches.",
    caveat: "L’approximation numérique de CKKS et le bruit destiné à la confidentialité différentielle ont des fonctions distinctes. Attribuer une garantie à une sortie réelle exige une unité, un voisinage, une sensibilité, un mécanisme et une comptabilité couvrant toutes les publications pertinentes.",
    sources: [
      { id: "ACA-THESE-DWORK-ROTH", at: "Définition 2.4, borne sur les distributions de sortie de deux jeux voisins", page: 21 },
      { id: "ACA-THESE-DWORK-ROTH", at: "Section 3.3, théorème 3.6 sur le mécanisme de Laplace", page: 36 },
      { id: "ACA-THESE-DWORK-ROTH", at: "Section 3.5, théorème 3.14 sur deux publications", page: 46 },
      { id: "ACA-THESE-NIST-DP", at: "Section 2.4, unité de protection et contributions multiples", page: 32 },
    ],
    related: ["separation-des-cles", "moyenne-chiffree-ckks"], aliases: ["differential privacy", "DP", "sensibilité globale", "budget de confidentialité", "mécanisme de Laplace", "adjacence"],
  },
]
