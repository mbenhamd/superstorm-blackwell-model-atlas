import { bars, mark, matrix, source, time, tokens } from "../ateliers/language-format"
import type { Visual } from "../ateliers/types"
import type { VisualGuide } from "./types"

const step = (label: string, visual: Visual, explanation: string) => ({ label, visual, explanation })
const paper = (key: string, page: number, at: string) => ({ ...source(key, at), page })

function graph(title: string, columns: string[][], links: [string, string][]): Visual {
  return {
    kind: "graph", title,
    nodes: columns.flatMap((labels, column) => labels.map((label, row) => ({ id: label, label, column, row }))),
    edges: links.map(([from, to]) => ({ from, to })),
  }
}

export const guides: Record<string, VisualGuide> = {
  "lecture-transformer": {
    title: "Suivre une ligne du décodeur jusqu’à sa valeur de sortie",
    source: paper("ATTN", 4, "v7, figure 2 et § 3.2.1, équation (1), avec le masque du § 3.2.3"),
    steps: [
      step("Repérer la cible", tokens("La ligne 2 doit produire y₂", [
        ["Position", "1", mark("2"), "3"],
        ["Entrée décalée", "début", mark("y₁"), "y₂"],
        ["Cible", "y₁", mark("y₂", "green"), "y₃"],
      ]), "Dans cet exemple construit, on connaît la traduction de référence pendant l’entraînement. Pour fabriquer la ligne qui apprend y₂, on place y₁ dans la deuxième case d’entrée. La réponse attend déjà dans la troisième case, d’où la nécessité du masque."),
      step("Fermer une colonne", matrix("Trois clés rencontrent la requête de la ligne 2", ["Clé 1", "Clé 2", "Clé 3"], [
        ["Produit brut", "0", "2", "4"],
        ["Division par √4", "0", "1", "2"],
        ["Score autorisé", "0", "1", mark("−∞", "red")],
      ]), "La dimension des clés vaut quatre. On divise donc les scores par deux. La dernière clé aurait le meilleur score, mais elle provient de la position future. La remplacer par −∞ avant le softmax annule son exponentielle."),
      step("Répartir la lecture", bars("Part des valeurs lues par la ligne 2", "%", 100, [
        ["Clé 1", 26.89], ["Clé 2", 73.11, "green"], ["Clé 3", 0, "red"],
      ]), "Les masses restantes sont 1 et e. Leur somme sert de dénominateur commun. La ligne répartit ainsi toute sa lecture entre les deux premières valeurs. Les pourcentages affichés sont arrondis."),
      step("Changer la valeur future", matrix("Une modification en colonne 3 traverse-t-elle le masque ?", ["V₁", "V₂", "V₃", "Sortie"], [
        ["Premier essai", "2", "6", "100", mark("4,924")],
        ["Second essai", "2", "6", mark("1 000", "amber"), mark("4,924")],
      ]), "On calcule (2 + 6e)/(1 + e) avec les poids avant arrondi. Le troisième terme vaut 0 × V₃. Même un changement de 900 sur cette valeur laisse la sortie de la ligne 2 identique."),
    ],
  },
  "lecture-bert": {
    title: "Du texte intact aux deux pertes de préentraînement",
    source: paper("BERT", 4, "v2, § 3.1, tâches 1 et 2, choix et remplacement des positions"),
    steps: [
      step("Choisir les sites", bars("Sélection sur 1 000 positions éligibles, en espérance", "positions", 1000, [
        ["Portent une étiquette MLM", 150], ["Fournissent seulement du contexte au MLM", 850, "muted"],
      ]), "Le générateur d’exemples choisit les positions à prédire avant de modifier leur contenu. À chaque site choisi, il enregistre l’identifiant original. Les 850 autres peuvent aider l’encodeur à reconstruire les 150 cibles."),
      step("Construire l’entrée", matrix("Trois traitements pour les 150 cibles MLM", ["Part des 150", "Effectif attendu", "Étiquette"], [
        ["Insérer [MASK]", "80 %", "120", "original"],
        ["Tirer un token", "10 %", "15", "original"],
        ["Conserver le token", "10 %", mark("15", "amber"), "original"],
      ]), "Les branches se partagent les 150 sites choisis. Le dernier groupe conserve une cible de reconstruction même quand son texte reste visible. Un token tiré au hasard peut également coïncider avec l’original."),
      step("Lire un exemple", tokens("Un seul site sélectionné sur cette paire fictive", [
        ["Texte original", "[CLS]", "le", mark("chat", "green"), "dort", "[SEP]", "il rêve", "[SEP]"],
        ["Entrée du réseau", "[CLS]", "le", mark("[MASK]"), "dort", "[SEP]", "il rêve", "[SEP]"],
        ["Décisions", "paire consécutive ?", "·", mark("quel token ?"), "·", "·", "·", "·"],
      ]), "La tête de reconstruction lit l’état à la place du mot chat. La tête NSP lit l’état de [CLS] pour juger la paire de segments. Dans cette représentation, « il rêve » résume les tokens du second segment."),
      step("Modifier une prédiction", matrix("Une seule cible MLM et une décision NSP", ["P(chat)", "P(consécutifs)", "Somme des pertes"], [
        ["Prédiction initiale", "0,25", "0,80", "1,609 nat"],
        ["Chat mieux prévu", mark("0,50", "green"), "0,80", mark("0,916 nat")],
      ]), "Avec les deux bonnes étiquettes indiquées, la somme vaut −ln P(chat) − ln P(consécutifs). Doubler la probabilité de chat enlève ln 2 à la perte de cette paire. La contribution NSP garde sa valeur de 0,223 nat."),
    ],
  },
  "lecture-rag": {
    title: "Deux façons de composer la probabilité de « lac bleu »",
    source: paper("RAG", 3, "v4, § 2.1, équations (1) et (2), RAG-Sequence et RAG-Token"),
    steps: [
      step("Lire les deux passages", matrix("Probabilités construites pour une réponse de deux tokens", ["Poids", "P(lac)", "P(bleu après lac)"], [
        ["Passage A", "0,6", mark("0,9"), "0,2"], ["Passage B", "0,4", "0,3", mark("0,8", "green")],
      ]), "Chaque ligne correspond à une lecture du même prompt avec un passage différent. A soutient davantage le premier mot et B le second. On impose exactement deux tokens pour isoler leur calcul."),
      step("Garder le même passage", matrix("RAG-Sequence additionne deux chemins complets", ["Suite dans le passage", "Part dans le total"], [
        ["A → A", "0,9 × 0,2", "0,6 × 0,18 = 0,108"],
        ["B → B", "0,3 × 0,8", "0,4 × 0,24 = 0,096"],
        ["Somme", "—", mark("0,204")],
      ]), "Pour chaque passage on multiplie les probabilités des deux mots. Le poids de recherche intervient une fois pour la suite complète. Additionner les lignes élimine le choix inconnu du passage."),
      step("Mélanger à chaque mot", matrix("RAG-Token peut combiner les appuis de A et B", ["Part de A", "Part de B", "Somme"], [
        ["lac", "0,6 × 0,9", "0,4 × 0,3", "0,66"],
        ["bleu après lac", "0,6 × 0,2", "0,4 × 0,8", "0,44"],
        ["Suite", "0,66", "× 0,44", mark("0,2904", "green")],
      ]), "Les deux colonnes portent sur les mêmes documents récupérés. À chaque position on additionne leurs contributions avant de passer au mot suivant. Développer 0,66 × 0,44 fait apparaître aussi les chemins A → B et B → A."),
      step("Retirer le deuxième mot", bars("Pour la réponse « lac » de longueur imposée un", "probabilité", 1, [
        ["RAG-Sequence", 0.66], ["RAG-Token", 0.66, "green"],
      ]), "Quand la cible compte un seul token, il reste un unique mélange 0,6 × 0,9 + 0,4 × 0,3. L’écart venait de l’ordre des produits et des sommes sur plusieurs positions. Une réponse de longueur libre demanderait aussi de traiter la fin."),
    ],
  },
  "lecture-lora": {
    title: "Voir où passe la correction de rang un, puis la fusionner",
    source: paper("LORA", 4, "v2, § 4.1, figure 1 et équation (3)"),
    steps: [
      step("Séparer les branches", tokens("La même entrée x = (3, 1, 2) arrive sur deux branches", [
        ["Poids gelés W₀", "copier x₁", "copier x₂", mark("(3, 1)")],
        ["Facteur A", "prendre x₁", "soustraire x₂", mark("s = 2", "green")],
      ]), "W₀ produit deux coordonnées. Le facteur A = [1, −1, 0] comprime les trois nombres en un seul. Ce passage par un scalaire contraint toutes les corrections possibles de cet adaptateur de rang un."),
      step("Déployer la correction", matrix("Le facteur B répartit le scalaire dans la sortie", ["Base", "Correction B × 2", "Somme"], [
        ["Coordonnée 1", "3", "2 × 2 = 4", mark("7")],
        ["Coordonnée 2", "1", "1 × 2 = 2", mark("3")],
      ]), "La colonne B vaut (2, 1). La correction pointe donc le long de (2, 1), avec une amplitude donnée par s. Ici l’échelle α/r vaut un. L’addition finale donne (7, 3)."),
      step("Replier les branches", matrix("W₀ + BA effectue la même transformation en un produit", ["Poids de x₁", "Poids de x₂", "Poids de x₃"], [
        ["Sortie 1", "1 + 2 = 3", "0 − 2 = −2", "0"],
        ["Sortie 2", "0 + 1 = 1", "1 − 1 = 0", "0"],
      ]), "La première ligne fusionnée donne 3 × 3 − 2 × 1 = 7 et la seconde 1 × 3 = 3. On a remplacé la somme de deux produits par une matrice équivalente en arithmétique exacte."),
      step("Annuler une direction", tokens("Changer x₂ de 1 à 3 rend les deux premières entrées égales", [
        ["Nouvelle entrée", "3", mark("3", "amber"), "2"],
        ["Calcul de A", "3 − 3", mark("s = 0")],
        ["Sortie", "base (3, 3)", "+ correction (0, 0)", mark("(3, 3)", "green")],
      ]), "L’adaptateur conserve tous ses paramètres. Pour cette entrée précise, A donne zéro. Changer B seul serait sans effet sur cette sortie, car B est multiplié par zéro."),
    ],
  },
  "lecture-mtp": {
    title: "Suivre trois erreurs jusqu’au même préfixe",
    source: paper("MTP", 2, "v1, § 2, équation (2) et figure 1, prédiction à plusieurs horizons"),
    steps: [
      step("Pointer les horizons", tokens("Le tronc ne lit que « si x » dans cet exemple construit", [
        ["Texte du corpus", "si", mark("x"), "<", "3", ":"],
        ["Distance depuis x", "·", "0", mark("+1"), mark("+2"), mark("+3")],
      ]), "On fixe la position du tronc à x. Chaque symbole représente un token. Les trois étiquettes sont prises à des distances différentes dans le texte. Les symboles « < » et « 3 » restent à prédire quand la tête +3 vise le deux-points."),
      step("Lire les bonnes cases", matrix("Chaque tête possède sa propre distribution", ["Cible", "Probabilité attribuée", "−ln P"], [
        ["Tête +1", "<", "0,80", "0,223 nat"], ["Tête +2", "3", "0,50", "0,693 nat"], ["Tête +3", ":", "0,25", mark("1,386 nat", "amber")],
      ]), "On prélève la probabilité de la bonne étiquette dans chaque distribution. Le logarithme transforme le produit en somme. La tête la moins sûre de sa cible accroît ici la perte de la position de 1,386 nat."),
      step("Améliorer la tête +3", bars("Somme des trois pertes, calculée avant arrondi", "nats", 2.5, [
        ["P(:) = 0,25", 2.303], ["P(:) = 0,50", 1.609, "green"],
      ]), "La probabilité de la troisième cible double, les deux autres demeurent 0,80 et 0,50. La somme passe de −ln(0,10) à −ln(0,20). La différence vaut ln 2, même si la première tête conserve la même prédiction."),
      step("Revenir au décodage", tokens("La première tête est réévaluée après chaque choix ordinaire", [
        ["Pour écrire <", "si", "x"],
        ["Pour écrire 3", "si", "x", mark("<")],
        ["Pour écrire :", "si", "x", "<", mark("3")],
      ]), "Le générateur autorégressif dispose de préfixes de longueur croissante. Les probabilités calculées par la première tête sur les deux dernières lignes sont inconnues ici. Le produit 0,10 utilisé pour l’objectif auxiliaire ne donne donc pas la probabilité de cette génération."),
    ],
  },
  octet: {
    title: "Retrouver « é » en lisant deux octets UTF-8",
    source: source("UTF8", "RFC 3629, § 3, format des séquences à un et deux octets"),
    steps: [
      step("Isoler la lettre", tokens("« café » précomposé dans un fichier UTF-8", [
        ["Lettre", "c", "a", "f", mark("é")], ["Octets hexadécimaux", "63", "61", "66", mark("C3 A9")],
      ]), "Un curseur avance d’un octet pour chacune des trois premières lettres. Pour savoir combien d’octets lire au quatrième emplacement, le décodeur examine les bits de tête de C3."),
      step("Retirer les préfixes", matrix("Les bits de structure entourent les données", ["Binaire", "Préfixe", "Bits utiles"], [
        ["C3", "11000011", "110", mark("00011")], ["A9", "10101001", "10", mark("101001")],
      ]), "110 annonce une séquence de deux octets. L’octet suivant commence par 10 comme attendu. En accolant les deux groupes utiles, on obtient 00011101001 en base deux, soit 233 en décimal ou E9 en hexadécimal. U+00E9 est é."),
      step("Couper entre les octets", tokens("Deux morceaux de fichier arrivent successivement", [
        ["Premier morceau", "63", "61", "66", mark("C3", "amber")], ["Sortie disponible", "c", "a", "f", "en attente"],
        ["Morceau suivant", mark("A9", "green")], ["Lettre achevée", "é"],
      ]), "La frontière du morceau peut tomber au milieu d’un point de code. Un décodeur de flux garde C3 jusqu’au prochain octet. Si le fichier se termine juste après C3, la séquence UTF-8 est incomplète."),
    ],
  },
  bpe: {
    title: "Pourquoi une seconde fusion oblige à recompter les paires",
    source: source("BPE", "v5, § 3.2, algorithme 1, calcul des fréquences après fusion, PDF p. 4"),
    steps: [
      step("Déplier le corpus", tokens("Chaque ligne est une occurrence du corpus miniature", [
        ["Premier bas", "b", "a", "s"], ["Second bas", "b", "a", "s"], ["Un bal", "b", "a", "l"],
      ]), "Dans cette maquette, les limites des mots sont déjà données et on omet le symbole de fin. Chaque ligne apporte deux paires. Aucun voisinage ne traverse une frontière de mot."),
      step("Compter puis fusionner", bars("Voisinages avant la première fusion", "occurrences", 3, [
        ["b · a", 3, "green"], ["a · s", 2], ["a · l", 1],
      ]), "Les trois occurrences contiennent b suivi de a. On inscrit b·a → ba en première position dans les règles et on remplace cette paire partout. Les anciens a ne sont plus disponibles comme symboles isolés."),
      step("Recompter les voisins", matrix("Le symbole de gauche a changé", ["Après la fusion", "Occurrences"], [
        ["Mot bas", "[ba, s]", mark("ba · s × 2", "green")], ["Mot bal", "[ba, l]", "ba · l × 1"], ["Ancienne paire a · s", "absente", "0"],
      ]), "Le second gagnant est maintenant ba suivi de s. Une règle apprise sur les comptes initiaux aurait tenté de fusionner a et s malgré la disparition de ce voisinage. La règle correcte produit la pièce bas."),
      step("Encoder un mot inédit", tokens("Appliquer les deux règles déjà classées à « bals »", [
        ["Départ", "b", "a", "l", "s"], ["Règle b · a", mark("ba"), "l", "s"], ["Règle ba · s", "ba", mark("l", "amber"), "s"],
      ]), "La présence de ba et de s dans le même mot ne suffit pas. Le l qui les sépare empêche la seconde fusion. Avec ce jeu de règles, le résultat comporte trois tokens."),
    ],
  },
  tokeniseur: {
    title: "Situer la première transformation irréversible de « Salut! »",
    source: source("TOK", "The tokenization pipeline, Normalization, Pre-tokenization, Model et Post-processing"),
    steps: [
      step("Préparer le texte", tokens("La configuration miniature met les lettres en minuscules", [
        ["Brut", mark("S"), "a", "l", "u", "t", "!"], ["Préparé", mark("s"), "a", "l", "u", "t", "!"],
      ]), "Le normaliseur traite toute la chaîne en premier. À ce stade, Salut! et salut! donnent déjà le même texte normalisé. Les étapes suivantes ne peuvent déduire la casse initiale à partir de cette seule chaîne."),
      step("Fixer les coupures", tokens("Une règle isole la ponctuation avant la segmentation", [
        ["Segment 1", mark("salut")], ["Segment 2", mark("!")], ["Pièces trouvées", "salut", "!"],
      ]), "Le petit vocabulaire contient chaque segment en entier. En isolant la ponctuation avant la recherche, on interdit toute pièce qui chevaucherait la coupure entre t et !."),
      step("Insérer le début", matrix("Ordre effectif des positions à l’entrée du modèle", ["Avec marqueur", "Sans marqueur"], [
        ["Position 0", "début → 2", "salut → 4"], ["Position 1", "salut → 4", "! → 7"], ["Position 2", "! → 7", "absente"],
      ]), "Le post-traitement insère le marqueur après la conversion des deux pièces en identifiants. Le désactiver raccourcit l’entrée de trois positions à deux et décale l’index de la ponctuation. Les adresses de salut et de ! dans le dictionnaire gardent leur valeur."),
    ],
  },
  embedding: {
    title: "Relier les occurrences de « thé » à leur unique ligne entraînable",
    source: paper("ATTN", 5, "v7, § 3.4, représentation des tokens par des embeddings appris"),
    steps: [
      step("Suivre les adresses", graph("Deux occurrences consultent la même ligne dans cette table fictive",
        [["thé en position 0", "thé en position 2"], ["Ligne thé"], ["Vecteur (1, 2)"]],
        [["thé en position 0", "Ligne thé"], ["thé en position 2", "Ligne thé"], ["Ligne thé", "Vecteur (1, 2)"]]),
        "L’identifiant de thé sert d’adresse. Les deux positions reçoivent une copie de la même valeur. Les couches suivantes peuvent néanmoins donner à chaque copie un rôle différent en fonction de ses voisins."),
      step("Rassembler les corrections", matrix("Corrections fictives après le calcul de la perte sommée", ["Axe 1", "Axe 2"], [
        ["Occ. 0", "+1", "0"], ["Occ. 2", "−1", "+3"], ["Mise à jour de la ligne", mark("0"), mark("+3", "green")],
      ]), "On suppose un pas de un et on affiche déjà les corrections à ajouter. Sur le premier axe les usages se compensent. Sur le second, seul le second usage déplace le vecteur. La prochaine lecture de thé rend (1, 5)."),
      step("Changer le second mot", matrix("Le routage dépend de l’identifiant", ["Avant", "Correction reçue", "Après"], [
        ["thé", "(1, 2)", "(+1, 0)", mark("(2, 2)")],
        ["sel", "(4, 1)", "(−1, +3)", mark("(3, 4)", "green")],
      ]), "On remplace la seconde occurrence par sel en imposant les mêmes corrections locales pour isoler l’adressage. La compensation sur thé disparaît. Chaque ligne porte désormais la contribution de sa propre occurrence."),
    ],
  },
  "masque-causal": {
    title: "Tracer la fuite qui permettrait de lire la réponse « ici »",
    source: paper("ATTN", 5, "v7, § 3.2.3, masquage de l’auto-attention du décodeur"),
    steps: [
      step("Aligner la cible", tokens("À la position de mange, le prochain token est ici", [
        ["Entrée du décodeur", "Léa", mark("mange"), "ici"], ["Cible décalée", "mange", mark("ici", "green"), "…"],
      ]), "Les positions de cette maquette contiennent les valeurs 0, 0 et 9. On suit le calcul de la deuxième sortie. À l’entraînement, la colonne qui suit contient précisément le mot à apprendre."),
      step("Limiter la lecture", matrix("Chaque ligne montre les colonnes accessibles", ["Léa", "mange", "ici"], [
        ["Léa", "oui", "fermé", "fermé"], ["mange", "oui", "oui", mark("fermé", "red")], ["ici", "oui", "oui", "oui"],
      ]), "La fermeture intervient avant le softmax. Avec des scores égaux sur les cases ouvertes, la ligne mange partage son poids entre les deux premières valeurs. Sa sortie vaut (0 + 0)/2 = 0."),
      step("Ouvrir une seule case", bars("Composante transportée vers la position mange", "unités", 9, [
        ["Masque causal", 0], ["Case mange → ici ouverte", 3, "amber"], ["Valeur de ici en entrée", 9, "green"],
      ]), "Si la case future s’ouvre, la ligne donne un tiers du poids à chaque position. Elle reçoit 9/3 = 3 depuis le token cible. En génération, cette information ne sera pas disponible au moment de prédire ici."),
    ],
  },
  padding: {
    title: "Définir le diviseur d’une moyenne sur une phrase complétée",
    source: source("PAD", "Glossary, attention mask et padding, moyenne construite"),
    steps: [
      step("Rectangulariser le lot", tokens("Deux phrases doivent entrer dans une grille de largeur quatre", [
        ["Phrase longue", "le", "chat", "noir", "dort"], ["Phrase courte", "il", "dort", mark("PAD", "muted"), mark("PAD", "muted")],
      ]), "Le lot requiert la largeur de la phrase la plus longue. Les deux cases ajoutées à la courte assurent la forme rectangulaire. Pour calculer un résumé de ses mots, il faut garder les positions réellement présentes."),
      step("Compter les sites retenus", matrix("Un masque accompagne la ligne courte", ["il", "dort", "PAD", "PAD"], [
        ["Valeur", "2", "6", "0", "0"], ["Masque", "1", "1", "0", "0"], ["Produit", "2", "6", "0", "0"],
      ]), "Le numérateur totalise 8. Le dénominateur compte les deux unités du masque. La moyenne retenue vaut 4. Une division par les quatre colonnes donnerait 2 même si les valeurs de remplissage sont nulles."),
      step("Changer les valeurs de PAD", matrix("Le remplissage reçoit maintenant 10 dans chaque case", ["Numérateur", "Diviseur", "Moyenne"], [
        ["Masque appliqué", "2 + 6", "2", mark("4", "green")], ["Sans masque", "2 + 6 + 10 + 10", "4", mark("7", "amber")],
      ]), "Le produit par zéro élimine les deux nouvelles valeurs dans la moyenne masquée. Si le réseau utilise aussi une attention, son masque sert à une opération distincte. La réduction finale doit elle aussi choisir les positions qu’elle résume."),
    ],
  },
  "teacher-forcing": {
    title: "Repérer l’instant où la gare choisie entre dans le contexte",
    source: paper("ATTN", 3, "v7, figure 1 et § 3.1, décalage d’un token dans le décodeur"),
    steps: [
      step("Décaler le corrigé", tokens("Deux positions à évaluer dans « vers Lyon demain »", [
        ["Entrée", "vers", mark("Lyon")], ["Cible", mark("Lyon", "green"), "demain"],
      ]), "La même occurrence de Lyon occupe deux rôles. C’est le corrigé du premier pas et l’entrée du pas suivant. Le masque empêche la première prédiction de lire cette future entrée."),
      step("Repérer l’erreur", matrix("Lecture supervisée avec la table de continuation fictive", ["Préfixe accessible", "Premier choix", "Cible"], [
        ["Position 1", "vers", mark("Paris", "amber"), "Lyon"], ["Position 2", "vers Lyon", mark("demain", "green"), "demain"],
      ]), "La première erreur contribue à la perte de sa propre position. Au second pas supervisé, le modèle lit Lyon dans la référence. Il peut donc apprendre une bonne continuation de Lyon même après avoir préféré Paris."),
      step("Réinjecter le choix", graph("Les deux façons de construire le deuxième préfixe",
        [["vers"], ["vers Lyon", "vers Paris"], ["demain", "ce"]],
        [["vers", "vers Lyon"], ["vers", "vers Paris"], ["vers Lyon", "demain"], ["vers Paris", "ce"]]),
        "Pour générer librement, l’application ajoute le token effectivement choisi. Si elle choisit Paris, la table consulte une autre ligne au pas suivant. Une différence sur la seconde sortie peut donc provenir uniquement du changement de préfixe."),
    ],
  },
  retropropagation: {
    title: "Remonter d’une erreur de sortie vers un poids partagé",
    source: source("BACKPROP", "Backpropagation, règle de la chaîne et parcours du graphe en ordre inverse"),
    steps: [
      step("Calculer la sortie", graph("Le poids w = 1 intervient dans deux branches du circuit fictif",
        [["w = 1"], ["2w = 2", "3w = 3"], ["Somme = 5"], ["Perte = 0,5"]],
        [["w = 1", "2w = 2"], ["w = 1", "3w = 3"], ["2w = 2", "Somme = 5"], ["3w = 3", "Somme = 5"], ["Somme = 5", "Perte = 0,5"]]),
        "On vise 4 et on utilise la moitié du carré de l’écart. La sortie vaut 5, l’écart +1 et la perte ½. Le calcul direct mémorise les dépendances qui relient w aux deux branches."),
      step("Remonter la sensibilité", matrix("Le gradient arrive par deux chemins", ["Pente de la perte en sortie", "Pente de la branche", "Retour vers w"], [
        ["Via 2w", "+1", "2", "+2"], ["Via 3w", "+1", "3", "+3"], ["Même poids", "—", "somme", mark("+5", "green")],
      ]), "Une petite hausse de w alimente les deux termes de l’addition. Chaque chemin multiplie ses dérivées locales. Là où ils retrouvent la même variable, il faut additionner les retours."),
      step("Vérifier en déplaçant w", matrix("Augmenter w de 0,01 en gardant la cible à 4", ["Sortie", "Perte", "Hausse réelle"], [
        ["w = 1", "5", "0,50000", "—"], ["w = 1,01", "5,05", "0,55125", mark("+0,05125")],
      ]), "La pente +5 prédit une hausse de perte d’environ 5 × 0,01 = 0,05. Le léger surplus vient de la courbure du carré. Plus le déplacement est petit, plus le rapport hausse/déplacement se rapproche de 5."),
    ],
  },
  "entropie-croisee": {
    title: "Distinguer le gagnant d’une prédiction et la gravité de son erreur",
    source: source("CLASS", "Softmax Regression, log-likelihood et cross-entropy loss"),
    steps: [
      step("Identifier l’étiquette", bars("Exemple construit, l’image représente une poule", "%", 100, [
        ["chat", 51], ["poule", 45, "green"], ["chien", 4, "muted"],
      ]), "Le classement place chat en tête et la classification échoue. Pour calculer la perte, on repère la bonne étiquette dans la distribution complète. La probabilité qui entre dans le logarithme vaut 0,45."),
      step("Appliquer le logarithme", matrix("Une cible certaine sélectionne un seul terme", ["Poids de la cible", "Contribution"], [
        ["chat", "0", "0"], ["poule", "1", mark("−ln(0,45) ≈ 0,799")], ["chien", "0", "0"],
      ]), "La perte s’écrit comme la somme des surprises −ln P(classe), pondérées par le corrigé. Ici seule la poule porte un poids de un. L’unité est le nat parce que le logarithme est naturel."),
      step("Déplacer la probabilité", bars("Perte sur la même étiquette pour trois probabilités", "nats", 5, [
        ["P(poule) = 0,45", 0.799], ["P(poule) = 0,10", 2.303], ["P(poule) = 0,01", 4.605, "amber"],
      ]), "On imagine reporter la masse retirée de poule sur chat. Le premier choix reste faux dans les trois essais. Diviser la probabilité correcte par dix, de 0,10 à 0,01, ajoute pourtant ln 10 à la perte."),
    ],
  },
  sgd: {
    title: "Ce qu’un exemple tiré au hasard fait à la prochaine estimation",
    source: source("REGR", "Linear Regression, minibatch stochastic gradient descent"),
    steps: [
      step("Calculer deux pentes", matrix("La table de livraison part d’un réglage w = 4 heures", ["Durée observée", "Pente w − durée"], [
        ["Colis court", "2 h", "+2"], ["Colis long", "8 h", "−4"], ["Moyenne", "5 h", mark("−1")],
      ]), "La perte d’un colis vaut la moitié du carré de son écart à w. La pente est positive quand la durée prédite dépasse la durée observée. Les deux exemples tirent donc le même paramètre dans des directions opposées."),
      step("Suivre un tirage", graph("Une mise à jour emploie la pente du colis tiré avec un pas de 0,5",
        [["Départ 4 h"], ["Tirage court", "Tirage long"], ["4 − 1 = 3 h", "4 + 2 = 6 h"]],
        [["Départ 4 h", "Tirage court"], ["Départ 4 h", "Tirage long"], ["Tirage court", "4 − 1 = 3 h"], ["Tirage long", "4 + 2 = 6 h"]]),
        "Un tirage ne parcourt qu’un seul chemin. Avec des colis équiprobables, l’estimation moyenne après un pas vaut (3 + 6)/2 = 4,5 h. Employer la pente moyenne des deux colis donnerait 4 − 0,5 × (−1) = 4,5 h à chaque pas initial."),
      step("Modifier la fréquence de tirage", matrix("Mêmes colis, nouveau poids dans l’échantillonnage", ["P(court)", "P(long)", "Estimation moyenne après un pas"], [
        ["Équiprobable", "½", "½", "4,50 h"], ["Court plus fréquent", "¾", "¼", mark("3,75 h", "amber")],
      ]), "Les deux sorties possibles restent 3 et 6 h. Avec trois chances sur quatre de tirer le colis court, leur moyenne devient ¾ × 3 + ¼ × 6. Le tirage donne alors plus de poids au premier exemple dans l’objectif effectivement suivi."),
    ],
  },
  lora: {
    title: "Pourquoi un adaptateur initialisé à zéro peut commencer à apprendre",
    source: paper("LORA", 4, "v2, § 4.1, initialisation de A et B et équation (3)"),
    steps: [
      step("Initialiser le détour", graph("Une projection scalaire construite avec α/r = 1",
        [["Entrée x = 2"], ["Poids W₀ = 1", "Facteur A = 3"], ["W₀x = 2", "Ax = 6"], ["h = 2 + B × 6"]],
        [["Entrée x = 2", "Poids W₀ = 1"], ["Entrée x = 2", "Facteur A = 3"], ["Poids W₀ = 1", "W₀x = 2"], ["Facteur A = 3", "Ax = 6"], ["W₀x = 2", "h = 2 + B × 6"], ["Ax = 6", "h = 2 + B × 6"]]),
        "La méthode publiée initialise A aléatoirement et B à zéro. Ici on suppose que A a pris la valeur 3. Avec B = 0, le détour ajoute zéro et le modèle part de sa prédiction de base, h = 2."),
      step("Dériver la première erreur", matrix("Pour une cible de 3, la pente de la perte en h vaut −1", ["Pente locale", "Gradient de perte"], [
        ["B", "Ax = 6", mark("−6", "green")], ["A", "Bx = 0", "0"], ["W₀", "poids gelé", "aucune mise à jour"],
      ]), "On utilise la perte (h − 3)²/2. Le premier pas de descente peut changer B car le signal qui lui arrive vaut 6. Le gradient vers A contient encore le facteur B, nul à cet instant."),
      step("Ouvrir le chemin vers A", matrix("Un premier pas de descente ordinaire de 0,01", ["A", "B", "h", "Pente de h en A"], [
        ["Avant le pas", "3", "0", "2", "0"], ["Après le pas", "3", mark("0,06"), "2,36", mark("0,12", "green")],
      ]), "B devient 0 − 0,01 × (−6) = 0,06. En recalculant la sortie, le chemin vers A acquiert une pente Bx = 0,12. Si les deux facteurs avaient démarré à zéro, leurs deux gradients de tâche auraient été nuls dans ce calcul."),
    ],
  },
  dpo: {
    title: "Mesurer la préférence gagnée depuis la politique de référence",
    source: source("DPO", "v3, § 4, équation (7), objectif sur une paire préférée et rejetée, PDF p. 4"),
    steps: [
      step("Former les rapports", matrix("A est préférée à B, exemple à deux réponses possibles", ["P(A)", "P(B)", "Rapport A/B"], [
        ["Référence", "4/5", "1/5", mark("4")], ["Politique", "2/3", "1/3", mark("2", "amber")],
      ]), "On fixe β à un et on évalue les deux réponses entières au même prompt. La politique donne A deux fois plus probable que B. Pour savoir si l’ajustement a renforcé la préférence, DPO utilise aussi le rapport de la référence gelée."),
      step("Comparer les chances", tokens("L’écart entre les deux log-rapports se simplifie", [
        ["Rapport corrigé", "2", "÷ 4", mark("½")], ["Préférence implicite", "½", "÷ (1 + ½)", mark("⅓")], ["Perte", "−ln(⅓)", "≈ 1,099 nat"],
      ]), "Pour β = 1, la sigmoïde du logarithme du rapport corrigé r vaut r/(1 + r). La probabilité implicite que A gagne la comparaison vaut ici un tiers. La politique donne pourtant deux tiers à la génération de A."),
      step("Dépasser la référence", bars("Perte de la paire quand seul le rapport de la politique varie", "nats", 1.2, [
        ["Politique 2 contre 1", 1.099, "amber"], ["Politique 4 contre 1", 0.693], ["Politique 8 contre 1", 0.405, "green"],
      ]), "À quatre contre un, politique et référence donnent la même préférence relative. Le rapport corrigé vaut un, la préférence implicite vaut un demi. Aller jusqu’à huit contre un la porte à deux tiers et réduit de nouveau la perte."),
    ],
  },
  distillation: {
    title: "Retrouver l’information que porte la deuxième classe du maître",
    source: source("DISTILL", "v1, § 2, entropie croisée avec les cibles souples de l’enseignant, PDF p. 3"),
    steps: [
      step("Lire les alternatives", bars("Le maître classe cette image de chiffre, à température un", "%", 100, [
        ["huit", 70], ["trois", 20, "green"], ["un", 10],
      ]), "Ici les valeurs sont choisies pour l’exercice. La classe huit remporte le classement, mais le maître confondrait deux fois plus volontiers l’image avec trois qu’avec un. Cette relation disparaît si on garde seulement le nom du gagnant."),
      step("Inverser deux probabilités", matrix("Deux élèves se partagent les mêmes 30 % restants", ["P(huit)", "P(trois)", "P(un)"], [
        ["Élève A", "0,7", "0,2", "0,1"], ["Élève B", "0,7", mark("0,1", "amber"), mark("0,2", "amber")],
      ]), "Les deux élèves auraient la même perte −ln(0,7) avec l’étiquette dure huit. Avec les cibles du maître, chaque probabilité de l’élève intervient à proportion de la masse que lui confie le maître."),
      step("Localiser le surcoût", matrix("Variation de perte quand on remplace A par B", ["Différence de surprise", "Poids du maître", "Variation"], [
        ["huit", "0", "0,7", "0"], ["trois", "+ln 2", "0,2", "+0,139"], ["un", "−ln 2", "0,1", "−0,069"], ["Somme exacte", "—", "—", mark("0,1 ln 2")],
      ]), "B réduit la surprise sur un, mais l’augmente sur trois, plus lourd dans la cible. Sa perte est supérieure de 0,0693 nat environ, somme calculée avant arrondi. Si le maître donnait le même poids aux deux alternatives, leurs variations se compenseraient."),
    ],
  },
  logits: {
    title: "Suivre une coordonnée de l’état jusqu’à la probabilité de pluie",
    source: source("GPT", "§ 3.1, équation (2), projection finale et softmax"),
    steps: [
      step("Lire la table de sortie", matrix("Trois mots fictifs et deux coefficients par mot", ["Axe 1", "Axe 2"], [
        ["soleil", "2", "−1"], ["pluie", "−1", "2"], ["brume", "0", "0"],
      ]), "L’état du préfixe vaut (1, 2). Chaque ligne donne les coefficients appliqués à cet état pour calculer le logit du mot. Dans ce petit exemple, il n’y a aucun biais."),
      step("Calculer les logits", bars("Une somme de produits par mot du vocabulaire", "points", 3, [
        ["soleil", 0], ["pluie", 3, "green"], ["brume", 0],
      ]), "Pour pluie, la première coordonnée contribue −1 × 1 et la seconde +2 × 2. Leur somme vaut 3. Pour soleil, les contributions +2 et −2 s’annulent. Les trois nombres bruts n’ont aucune obligation de sommer à un."),
      step("Mesurer un écart", matrix("Les deux mots à zéro conservent une probabilité positive", ["Masse exp(logit)", "Part du total"], [
        ["soleil", "1", "4,53 %"], ["pluie", "e³ ≈ 20,086", mark("90,94 %", "green")], ["brume", "1", "4,53 %"],
      ]), "Le dénominateur commun vaut 2 + e³. Ajouter 7 aux trois logits multiplie chacune des masses et leur somme par e⁷. Toutes les fréquences de tirage restent alors identiques."),
    ],
  },
  echantillonnage: {
    title: "Construire puis interroger la règle de tirage des couleurs",
    source: source("NUCLEUS", "v2, § 3, équation (1), distributions conditionnelles, et figure 3 p. 4, PDF p. 3"),
    steps: [
      step("Peser les issues", bars("À ce préfixe, trois couleurs se partagent 100 %", "%", 100, [
        ["bleu", 50], ["vert", 30, "green"], ["ocre", 20, "amber"],
      ]), "On veut tirer exactement un token. Bleu doit pouvoir sortir lors de la moitié des tirages uniformes, vert dans trois cas sur dix et ocre dans deux cas sur dix."),
      step("Tracer les intervalles", time("Chaque entier entre 0 et 99 désigne exactement une couleur", "graduations", 100, [
        ["Couleur", [[0, 50, "bleu", "accent"], [50, 80, "vert", "green"], [80, 100, "ocre", "amber"]]],
      ]), "On accole les masses. La première borne droite vaut 50, la suivante 50 + 30 = 80. Chaque intervalle inclut sa borne gauche et exclut sa borne droite. Les points 50 et 80 commencent donc une nouvelle plage."),
      step("Changer l’ordre", matrix("On fixe le point tiré à 65", ["Plage 0–49", "Plage contenant 65", "Résultat"], [
        ["bleu, vert, ocre", "bleu", "[50, 80[", mark("vert", "green")], ["bleu, ocre, vert", "bleu", "[50, 70[", mark("ocre", "amber")],
      ]), "Permuter les plages garde leur largeur. Sur tous les entiers possibles, vert conserve trente positions et ocre vingt. Pour un point donné, cette convention de parcours peut pourtant changer le token qui entre dans le préfixe suivant."),
    ],
  },
  temperature: {
    title: "Suivre les chances relatives d’une tarte et d’un fruit",
    source: source("DISTILL", "v1, § 2, équation (1), température du softmax, PDF p. 2"),
    steps: [
      step("Lire les forces", tokens("Logits choisis pour trois desserts", [
        ["Dessert", "tarte", "flan", "fruit"], ["Logit", "ln 9", "ln 4", "ln 1"], ["Masse à T = 1", "9", "4", "1"],
      ]), "Le softmax exponentie chaque logit, puis divise par la somme. La tarte reçoit 9/14 des tirages et le fruit 1/14. Le rapport entre ces deux probabilités vaut neuf, indépendamment du poids du flan."),
      step("Diviser les logits", matrix("À T = 2, les exponentielles deviennent des racines", ["Tarte", "Flan", "Fruit"], [
        ["Masse", "√9 = 3", "√4 = 2", "√1 = 1"], ["Probabilité", "3/6", "2/6", mark("1/6", "green")],
      ]), "Diviser ln 9 par deux donne ln 3. La tarte est encore première et le fruit dernier. Le passage de neuf contre un à trois contre un rend pourtant le fruit plus fréquent dans les tirages."),
      step("Refroidir le même préfixe", bars("Avec T = ½, les masses deviennent 81, 16 et 1", "%", 100, [
        ["tarte", 82.65], ["flan", 16.33], ["fruit", 1.02, "amber"],
      ]), "Diviser par ½ double les logits. Les masses sont mises au carré et leur total vaut 98. Le rapport tarte/fruit monte à 81. Le premier choix du décodage glouton serait identique pour les trois températures positives."),
    ],
  },
  "top-p": {
    title: "Trouver le premier préfixe trié dont la masse atteint le seuil",
    source: source("NUCLEUS", "v2, § 3.1, équation (3) et définition du noyau à l’équation (2) p. 4, PDF p. 5"),
    steps: [
      step("Classer les candidats", bars("Un préfixe fictif annonce quatre jours possibles", "%", 100, [
        ["lundi", 45], ["mardi", 30], ["jeudi", 15], ["samedi", 10],
      ]), "On trie les tokens par probabilité décroissante. Le seuil p = 0,80 porte sur une masse cumulée. Un mot à 15 % peut donc entrer dans le noyau si les plus probables ne suffisent pas."),
      step("Cumuler jusqu’au seuil", matrix("Quel est le premier cumul qui atteint 80 % ?", ["Masse ajoutée", "Cumul", "Décision"], [
        ["lundi", "45 %", "45 %", "continuer"], ["mardi", "30 %", "75 %", "continuer"], ["jeudi", "15 %", mark("90 %", "green"), "arrêter"], ["samedi", "10 %", "—", "écarter"],
      ]), "À deux candidats il manque cinq points. Jeudi entre en entier et fait dépasser le seuil de dix points. Le noyau est le plus court préfixe trié qui satisfait la condition."),
      step("Renormaliser pour tirer", bars("Tirage parmi les tokens gardés, pour p = 0,80", "%", 100, [
        ["lundi", 50], ["mardi", 33.33], ["jeudi", 16.67, "green"], ["samedi", 0, "muted"],
      ]), "Les 90 points retenus forment maintenant tout le domaine de tirage. Ainsi 45/90 vaut 50 %, et 15/90 vaut environ 16,67 %. Le seuil de 80 % ne sert pas de dénominateur."),
      step("Tester l’égalité", tokens("Déplacer le seuil exactement sur le second cumul", [
        ["p = 0,75", mark("lundi · 60 %"), mark("mardi · 40 %")], ["p = 0,76", "lundi · 50 %", "mardi · 33,33 %", mark("jeudi · 16,67 %", "green")],
      ]), "À 0,75 les deux premiers suffisent et leurs masses se divisent par 0,75. Relever le seuil d’un point ajoute tout jeudi. Une variation continue du réglage peut ainsi modifier brusquement l’ensemble des sorties possibles."),
    ],
  },
  glouton: {
    title: "Comparer un choix immédiat aux probabilités des suites entières",
    source: source("GEN", "Transformers 4.47.1, GenerationMixin, greedy decoding avec do_sample=False et num_beams=1"),
    steps: [
      step("Choisir le premier token", bars("Sous le préfixe commun, A reçoit 60 % et B reçoit 40 %", "%", 100, [
        ["A", 60, "green"], ["B", 40],
      ]), "On impose une suite de deux tokens et on utilise un générateur fictif. Le glouton engage la branche A dès le premier pas. La branche B disparaît de sa recherche même si sa prochaine distribution est plus concentrée."),
      step("Déplier les continuations", matrix("Probabilités conditionnelles pour le deuxième token", ["X", "Y"], [
        ["Après A", "0,50", "0,50"], ["Après B", mark("0,90", "green"), "0,10"],
      ]), "Fixons X comme règle de départage lorsque les deux continuations sont égales. Après A, le glouton choisit X. Pour comparer ce chemin aux possibilités écartées, on doit multiplier chaque probabilité conditionnelle par la probabilité de son préfixe."),
      step("Comparer les feuilles", bars("Probabilité de chacune des quatre suites de longueur deux", "%", 100, [
        ["AX · sortie gloutonne", 30], ["AY", 30], ["BX", 36, "green"], ["BY", 4],
      ]), "BX vaut 0,40 × 0,90 = 0,36 et dépasse AX à 0,30. Le point de bascule est 0,30/0,40 = 0,75. Si la meilleure continuation après B valait précisément 0,75, les meilleurs chemins des deux branches seraient à égalité."),
    ],
  },
  "embedding-passage": {
    title: "Suivre une correction de titre depuis le texte jusqu’à l’index",
    source: source("DPR", "v3, § 3.1, encodeur de passages et produit scalaire, titres au § 4.1, PDF p. 3"),
    steps: [
      step("Composer le passage", matrix("Encodeur additif construit pour isoler le rôle du titre", ["Axe rail", "Axe repas"], [
        ["Corps « il faut attendre »", "1", "1"], ["Titre « gare »", "2", "0"], ["Titre « cuisine »", "0", "2"],
      ]), "Le corps est identique dans les deux fiches. Le vrai DPR encode le titre et le passage avec un réseau entraîné. Ici les axes choisis et l’addition explicite permettent de suivre une modification de bout en bout."),
      step("Inscrire les vecteurs", matrix("Les coordonnées de l’index sont calculées hors ligne", ["Titre", "Vecteur stocké", "Score avec q = (1, 0)"], [
        ["Fiche A", "gare", "(3, 1)", mark("3")], ["Fiche B", "cuisine", "(1, 3)", "1"],
      ]), "L’encodeur ajoute ici le titre au corps. Le produit scalaire avec q lit seulement la première coordonnée. Tant que les représentations stockées sont à jour, les documents et leurs scores font référence à la même édition."),
      step("Renommer la fiche A", tokens("L’ancien vecteur persiste jusqu’au remplacement dans l’index", [
        ["Titre de A corrigé", "gare", "→", mark("cuisine", "amber")], ["A avant réindexation", "(3, 1)", "score 3"],
        ["A après réindexation", "(1, 3)", mark("score 1", "green")],
      ]), "Modifier le texte du document ne modifie aucun nombre déjà stocké. Après réencodage, A et B ont le même titre et le même corps. Cette maquette déterministe leur donne alors le même vecteur et le même score."),
    ],
  },
  "recherche-dense": {
    title: "Trouver le seuil où la question fait passer le port devant la gare",
    source: source("DPR", "v3, § 3.1, équation (1), similarité par produit scalaire, PDF p. 3"),
    steps: [
      step("Figer l’index", matrix("Trois passages sont déjà encodés dans un espace fictif", ["Train", "Bateau"], [
        ["gare", "3", "0"], ["port", "0", "3"], ["promenade", "1", "1"],
      ]), "Chaque ligne appartient au corpus. On gardera ces mêmes nombres pour toutes les questions. Pour cette recherche exacte, la première place est la ligne qui maximise le produit scalaire avec le vecteur de question."),
      step("Décomposer les scores", matrix("La question q = (2, 1) lit les deux axes", ["Part train", "Part bateau", "Somme"], [
        ["gare", "2 × 3", "1 × 0", mark("6", "green")], ["port", "2 × 0", "1 × 3", "3"], ["promenade", "2 × 1", "1 × 1", "3"],
      ]), "Sur la gare, seul le premier axe contribue. Sur le port, seul le second intervient. La promenade cumule les deux. Un classement sait désigner la fiche la plus proche selon ce score, puis son texte doit être lu pour y chercher la preuve."),
      step("Déplacer la frontière", matrix("On augmente seulement la coordonnée bateau t dans q = (2, t)", ["Score gare", "Score port", "Score promenade"], [
        ["t = 1", mark("6"), "3", "3"], ["t = 2", mark("6"), mark("6"), "4"], ["t = 3", "6", mark("9", "green"), "5"],
      ]), "Les scores valent 6, 3t et 2 + t. Gare et port se rencontrent exactement quand 3t = 6. À t = 2 une règle de départage est nécessaire pour ne rendre qu’une fiche. À t = 3 le port passe seul en tête."),
    ],
  },
  reranker: {
    title: "Vérifier si la réponse reste accessible avant le reclassement",
    source: source("RERANK", "v5, § 2–3.1, passages candidats, pertinence et MRR@10, PDF p. 2"),
    steps: [
      step("Identifier la preuve", matrix("Question construite « Qui a prêté le vélo à Léa ? »", ["Qui donne ?", "Qui reçoit ?", "Répond à la question ?"], [
        ["A · Léa prête un vélo à Noé", "Léa", "Noé", "non"], ["B · Léa répare son vélo", "—", "—", "non"],
        ["C · Mia prête son vélo à Léa", mark("Mia", "green"), "Léa", "oui"],
      ]), "Le passage A contient plusieurs mots attendus, dans une relation inversée. Pour répondre, il faut reconnaître Léa comme destinataire et retrouver le donneur. Seule la fiche C contient cette relation."),
      step("Relire les paires", bars("Scores fictifs du lecteur conjoint sur les trois candidats", "score", 1, [
        ["A", 0.18], ["B", 0.07], ["C", 0.92, "green"],
      ]), "Le reclasseur reçoit chaque fois la question entière et un passage. Il peut comparer les rôles dans les deux textes. Le tri décroissant des trois scores place C en première position, devant A puis B."),
      step("Limiter les candidats", matrix("Deux budgets de première recherche sur l’ordre initial A, B, C", ["Paires relues", "Premier après tri", "Rang réciproque"], [
        ["Budget 3", "A, B, C", "C", mark("1", "green")], ["Budget 2", "A, B", "A", mark("0", "amber")],
      ]), "Avec seulement deux candidats, C ne parvient jamais au lecteur conjoint. Pour cette question à une seule preuve, sa contribution au MRR@10 tombe à zéro, quelle que soit la précision du reclassement des deux survivants."),
    ],
  },
  rag: {
    title: "Retrouver la fiche qui contribue le plus au score de « 18 h »",
    source: paper("RAG", 3, "v4, § 2.1, équation (1), mélange sur les documents dans RAG-Sequence"),
    steps: [
      step("Séparer les deux modèles", matrix("Exemple construit pour la question sur l’horaire de la piscine", ["Poids de recherche", "P(réponse complète « 18 h » | fiche)"], [
        ["Fiche A · générale", mark("0,75"), "0,10"], ["Fiche B · détaillée", "0,25", mark("0,90", "green")],
      ]), "Le moteur de recherche favorise la première fiche. Le générateur, qui lit chaque fiche à son tour, donne davantage de probabilité à la réponse attendue lorsqu’il dispose de la seconde."),
      step("Pondérer les contributions", bars("Masse attribuée à « 18 h » par chaque chemin de RAG-Sequence", "probabilité", 1, [
        ["Via A", 0.075], ["Via B", 0.225, "green"], ["Total", 0.3],
      ]), "Le premier chemin pèse 0,75 × 0,10 et le second 0,25 × 0,90. Le score marginal de la réponse vaut 0,30. Dans ce score précis, la part de B est 0,225/0,30, soit trois quarts."),
      step("Supprimer une fiche", matrix("Le chercheur renormalise les poids sur les fiches encore présentes", ["Poids A", "Poids B", "P(18 h)"], [
        ["A et B", "0,75", "0,25", "0,30"], ["A seule", "1", "0", mark("0,10", "amber")], ["B seule", "0", "1", mark("0,90", "green")],
      ]), "Retirer B implique de redistribuer son poids. La probabilité restante vaut 0,10, celle du générateur conditionné sur A. Pour juger la véracité de l’horaire, il faut encore vérifier le texte et la date de la fiche."),
    ],
  },
  token: {
    title: "Suivre les caractères consommés par chaque token de « la la ! »",
    source: source("TOK", "The tokenization pipeline, Pre-tokenization, Model et Decoding"),
    steps: [
      step("Montrer les espaces", tokens("Les deux espaces de « la la ! » figurent comme ␠", [
        ["Position caractère", "0", "1", "2", "3", "4", "5", "6"],
        ["Texte de départ", "l", "a", mark("␠"), "l", "a", mark("␠"), "!"],
      ]), "Les lettres, les espaces et la ponctuation occupent chacun une position dans cette chaîne ASCII. Dans notre inventaire construit, la, ␠la, ␠ et ! sont des pièces possibles."),
      step("Couvrir le texte", matrix("Le lecteur choisit la plus longue pièce disponible à gauche", ["Caractères couverts, bornes incluses", "Token"], [
        ["Position de token 0", "0 à 1", "la"], ["Position de token 1", "2 à 4", mark("␠la")],
        ["Position de token 2", "5", "␠"], ["Position de token 3", "6", "!"],
      ]), "Le second la absorbe son espace de gauche. Ce choix explique pourquoi la deuxième position de token commence au caractère 2. Joindre les surfaces des quatre tokens restitue le texte complet."),
      step("Retirer une pièce", tokens("Même chaîne de sept caractères après retrait de ␠la", [
        ["Ancienne suite", "la", "␠la", "␠", "!"], ["Nouvelle suite", "la", mark("␠"), mark("la"), "␠", "!"],
      ]), "L’espace et le mot peuvent toujours être représentés séparément. La couverture reste complète et le point d’exclamation passe de la position de token 3 à la position 4. Compter les caractères ne suffisait donc pas à déterminer la longueur d’entrée."),
    ],
  },
  "sous-mot": {
    title: "Construire deux mots à partir de la même pièce « plant »",
    source: source("BPE", "v5, § 3, représentation des mots rares par sous-unités, PDF p. 3"),
    steps: [
      step("Inventorier les pièces", tokens("Vocabulaire de l’exercice, avec segmentation par plus longue pièce", [
        ["Préfixe disponible", "re"], ["Pièce centrale", mark("plant", "green")], ["Terminaisons", "er", "eur", "e", "u", "r"],
      ]), "Ni replanter ni planteur n’est une entrée complète. Pour chacun, le lecteur part du premier caractère et choisit la plus longue pièce qui correspond au texte encore à parcourir."),
      step("Réutiliser une adresse", matrix("Les deux mots empruntent la même pièce centrale", ["Première pièce", "Deuxième", "Troisième"], [
        ["replanter", "re", mark("plant", "green"), "er"], ["planteur", mark("plant", "green"), "eur", "—"],
      ]), "La surface plant pointe vers la même entrée de vocabulaire, en deuxième position dans un mot et en première dans l’autre. Reconnaître la chaîne entière demande trois positions pour replanter et deux pour planteur."),
      step("Perdre la terminaison", tokens("Retirer eur conserve la couverture de planteur", [
        ["Avant", "plant", "eur"], ["Après", "plant", mark("e"), mark("u"), mark("r")],
      ]), "Les lettres e, u et r figurent encore dans l’inventaire. La longueur de planteur double de deux à quatre tokens. Si u manquait aussi, cette règle n’aurait plus de pièce au caractère u et aurait besoin d’un mécanisme de repli."),
    ],
  },
  vocabulaire: {
    title: "Séparer la taille du dictionnaire, celle du texte et celle de la sortie",
    source: source("GPT", "§ 3.1, équation (2), table d’embeddings et projection de sortie"),
    steps: [
      step("Compter les axes", matrix("Petit modèle avec une table partagée entre entrée et sortie", ["Nombre", "Ce que l’on compte"], [
        ["V = 6", "6 lignes", "symboles distincts"], ["D = 2", "2 colonnes", "coordonnées par symbole"],
        ["V × D", mark("12"), "coefficients stockés"],
      ]), "Une ligne existe par symbole, quel que soit le nombre d’occurrences de ce symbole dans le texte. Dans cette maquette, la même table sert à lire les tokens et à produire un score par candidat."),
      step("Segmenter la même entrée", tokens("Deux mots « bonjour » sous deux inventaires construits", [
        ["Ancien inventaire", "bon", "jour", "bon", "jour"], ["Avec bonjour", mark("bonjour"), mark("bonjour")],
      ]), "L’ajout de bonjour comme septième pièce permet à notre règle de le choisir en entier. La table passe à 7 × 2 = 14 coefficients. La phrase perd deux positions alors que chaque prédiction doit désormais comparer sept candidats."),
      step("Changer le nombre d’occurrences", matrix("Si on calcule un logit pour chaque position et chaque symbole", ["Longueur", "Largeur des logits", "Logits du texte"], [
        ["Deux bonjour, ancien", "4", "6", "24"], ["Deux bonjour, nouveau", "2", "7", mark("14")],
        ["Un bonjour, nouveau", "1", "7", "7"],
      ]), "Les lignes de la sortie correspondent ici aux positions traitées et ses colonnes aux candidats. Ajouter un symbole et raccourcir la séquence agissent sur deux axes différents. Ce comptage de valeurs décrit la forme de la sortie complète."),
    ],
  },
  "identifiant-token": {
    title: "Réaligner une table quand thé et sel échangent leurs numéros",
    source: source("GPT", "§ 3.1, équation (2), indexation de la table d’entrée"),
    steps: [
      step("Repérer les deux conventions", matrix("Deux dictionnaires fictifs de même taille", ["ID de sel", "ID de thé"], [
        ["Ancien", "0", "1"], ["Nouveau", mark("1"), mark("0")],
      ]), "Le nouveau tokeniseur produit [0, 1] pour « thé sel ». Le fichier ne contient alors que des nombres. C’est la convention choisie pour lire chaque numéro qui rattache le symbole à sa représentation."),
      step("Lire l’ancienne table", tokens("Le modèle a gardé les anciennes lignes", [
        ["Texte souhaité", "thé", "sel"], ["Identifiants reçus", "0", "1"],
        ["Anciennes valeurs lues", mark("−2 pour sel", "amber"), mark("+5 pour thé", "amber")],
      ]), "Chaque adresse se trouve bien dans les limites du tableau. La lecture aboutit sans erreur d’indexation, mais échange les deux valeurs apprises. Un contrôle portant seulement sur la taille ne détecte pas ce décalage."),
      step("Transporter les lignes", matrix("La table suit maintenant les adresses du nouveau dictionnaire", ["Valeur avant permutation", "Valeur après permutation"], [
        ["Adresse 0", "−2", mark("+5 pour thé", "green")], ["Adresse 1", "+5", mark("−2 pour sel", "green")],
      ]), "Le même message [0, 1] restitue maintenant la suite (+5, −2). Si la sortie du modèle possède une ligne distincte par symbole, cette autre table doit elle aussi suivre la correspondance pour décoder correctement les prédictions."),
    ],
  },
  "tokens-speciaux": {
    title: "Distinguer ce que signale [SEP] et ce que voit l’attention",
    source: paper("BERT", 5, "v2, figure 2, embeddings de token, de segment et de position"),
    steps: [
      step("Encadrer les passages", tokens("BERT reçoit deux segments dans une seule séquence", [
        ["Entrée", "[CLS]", "demain", mark("[SEP]"), "matin", "pluie", "[SEP]"],
        ["Segment", "A", "A", "A", mark("B"), "B", "B"],
      ]), "Le premier séparateur marque la fin de A. La position de matin commence à zéro pour [CLS], donc matin est ici à l’index 3. Son entrée additionne les vecteurs du token matin, du segment B et de la position 3."),
      step("Déplacer la frontière", matrix("Pour demain matin dans A et pluie dans B", ["Token", "Segment", "Position"], [
        ["Avant, matin commence B", "matin", "B", "3"], ["Après, matin termine A", "matin", mark("A"), mark("2")],
      ]), "Insérer le séparateur après matin modifie deux composantes de son entrée à la fois. Le vecteur propre au mot est identique. Déplacer une frontière dans les messages peut donc modifier les états numériques de mots qui gardent la même orthographe."),
      step("Tracer les accès", graph("Dans l’encodeur bidirectionnel BERT, matin peut interroger les deux segments",
        [["Requête de matin"], ["Clé de demain", "Clé de pluie"]],
        [["Requête de matin", "Clé de demain"], ["Requête de matin", "Clé de pluie"]]),
        "Le marqueur [SEP] et les vecteurs de segment renseignent le réseau sur le découpage. Les deux positions réelles restent accessibles à l’auto-attention. Leur contribution effective dépend des scores de la tête."),
    ],
  },
  contexte: {
    title: "Réserver les dernières places à la réponse sans perdre la preuve",
    source: source("GEN", "Transformers 4.47.1, GenerationConfig, max_length et max_new_tokens"),
    steps: [
      step("Placer les contraintes", time("Décodeur fictif limité à seize positions au total", "positions", 16, [
        ["Entrée proposée", [[0, 4, "consigne"], [4, 12, "document", "green"], [12, 14, "question"]]],
        ["Marge restante", [[14, 16, "sortie", "amber"]]],
      ]), "Les compteurs incluent ici tous les marqueurs du gabarit. La consigne occupe quatre positions, le document huit et la question deux. La réponse complète en exige quatre, fin comprise. Élargir le seul budget de génération au-delà de deux ne crée pas de positions dans cette fenêtre."),
      step("Calculer le plafond du document", matrix("Répartir le budget à partir des besoins fixes", ["Positions réservées", "Solde"], [
        ["Départ", "—", "16"], ["Consigne et question", "4 + 2", "10"], ["Réponse avec fin", "4", mark("6 pour le document", "green")],
      ]), "Par soustraction, six tokens de document peuvent être retenus. Pour satisfaire ce budget, il faut retrancher deux tokens au passage proposé. Reste à choisir lesquels retirer."),
      step("Prendre la bonne tranche", time("La preuve est dans les deux derniers tokens du document initial", "positions du document", 8, [
        ["Preuve", [[6, 8, "horaire", "amber"]]], ["Premiers six", [[0, 6, "aucune preuve", "muted"]]], ["Derniers six", [[2, 8, "preuve incluse", "green"]]],
      ]), "Les deux tranches ont le même coût et tiennent toutes deux dans l’entrée. Seule la tranche finale conserve l’horaire dans cet exemple. Une vérification de longueur seule ne permet donc pas de décider quelle tranche utiliser."),
    ],
  },
  encodeur: {
    title: "Suivre le même mot « avocat » dans deux contextes",
    source: paper("BERT", 3, "v2, § 3, encodeur Transformer bidirectionnel"),
    steps: [
      step("Comparer les entrées", tokens("Deux séquences construites, identiques à leur première position", [
        ["Lecture fruit", mark("avocat"), "mûr"], ["Lecture profession", mark("avocat"), "plaide"],
      ]), "Dans les deux séquences, le mot avocat occupe la même position et consulte la même ligne d’embedding. Pour voir comment il peut acquérir deux représentations finales, on suit uniquement une coordonnée d’une tête d’attention miniature."),
      step("Lire à droite", matrix("On fixe les poids de la tête à ¼ sur soi et ¾ sur le voisin", ["Valeur de soi", "Valeur du voisin", "Sortie sur avocat"], [
        ["avocat mûr", "0", "+2", mark("+1,5", "green")], ["avocat plaide", "0", "−2", mark("−1,5", "amber")],
      ]), "La lecture du voisin est possible parce que l’encodeur regarde à gauche et à droite. À poids fixes, remplacer sa valeur de +2 par −2 suffit à inverser le signe de l’état observé sur avocat."),
      step("Fermer l’accès au voisin", bars("Sortie sur avocat si la tête peut seulement lire sa propre position", "unités", 2, [
        ["avocat mûr", 0], ["avocat plaide", 0],
      ]), "Le seul poids autorisé devient un et la valeur lue vaut zéro dans les deux cas. C’est le trajet qui transportait l’indice distinctif dans cette tête. Un encodeur complet dispose d’autres coordonnées, têtes et couches."),
    ],
  },
  decodeur: {
    title: "Mesurer les chemins qui mènent à « roule » après « le »",
    source: source("GPT", "§ 3.1, équation (1), prédiction conditionnée sur les tokens précédents"),
    steps: [
      step("Ouvrir deux préfixes", graph("Le générateur pédagogique écrit un token après « le »",
        [["le"], ["le train", "le pain"]], [["le", "le train"], ["le", "le pain"]]),
        "Le premier choix vaut train avec probabilité 0,6 et pain avec probabilité 0,4. Une exécution échantillonnée n’emprunte qu’une branche. Ici on les conserve toutes deux pour calculer la distribution des suites possibles."),
      step("Prolonger chaque branche", matrix("La seconde distribution dépend du mot qui vient d’entrer", ["P(roule | préfixe)", "P(cuit | préfixe)"], [
        ["le train", mark("0,8"), "0,2"], ["le pain", "0,1", mark("0,9")],
      ]), "Multiplier le poids d’un préfixe par celui de sa continuation donne le poids de la suite ordonnée. « train roule » apparaît avec 0,6 × 0,8 = 0,48 et « pain roule » avec 0,4 × 0,1 = 0,04."),
      step("Oublier le premier choix", bars("Probabilité du deuxième mot lorsque le premier est tiré", "%", 100, [
        ["roule", 52, "green"], ["cuit", 48],
      ]), "Les chemins qui se terminent par roule sont disjoints. Leurs probabilités s’ajoutent, soit 0,48 + 0,04 = 0,52. Si l’on impose pain au premier pas, la bonne ligne à utiliser donne seulement 0,10 pour roule."),
    ],
  },
  "encodeur-decodeur": {
    title: "Déplacer l’attention de la couleur au nom pendant la traduction",
    source: paper("ATTN", 5, "v7, § 3.2.3, attention entre encodeur et décodeur"),
    steps: [
      step("Encoder la source", tokens("Les clés et valeurs source sont disponibles avant la première sortie", [
        ["Texte français", "la", "voiture", "rouge"], ["Coordonnée couleur fictive", "0", "0", mark("5", "green")],
      ]), "On illustre une tête parmi celles du modèle. Chaque mot source possède une clé pour le calcul de son poids et une valeur à transporter. Seule la coordonnée couleur est montrée. Le décodeur peut déjà consulter rouge en fin de phrase française."),
      step("Interroger depuis la cible", matrix("Chaque ligne correspond à un préfixe anglais différent", ["la", "voiture", "rouge", "Couleur transportée"], [
        ["the", "10 %", "10 %", mark("80 %"), "4"], ["the red", "10 %", mark("80 %"), "10 %", "0,5"],
      ]), "Dans la première ligne, 80 % du signal de rouge atteint la cible, soit 4 unités. Ajouter red au texte anglais change la requête. La deuxième ligne déplace sa lecture vers voiture sans devoir réencoder le texte source."),
      step("Ajouter une coordonnée de nom", matrix("Supposons que seule voiture porte la valeur 3 sur cette autre coordonnée", ["Couleur", "Indice du nom"], [
        ["the", "4", "0,1 × 3 = 0,3"], ["the red", "0,5", mark("0,8 × 3 = 2,4", "green")],
      ]), "Les mêmes poids s’appliquent à toutes les coordonnées de valeur. L’attention qui déplaçait la couleur de 4 à 0,5 peut simultanément faire monter un autre signal de 0,3 à 2,4. La projection de sortie doit ensuite traduire l’état obtenu en logits anglais."),
    ],
  },
  perte: {
    title: "Localiser le colis qui pèse le plus dans la note globale",
    source: source("REGR", "Linear Regression, The Squared Loss et moyenne sur les exemples"),
    steps: [
      step("Observer les écarts", bars("Retards absolus dans deux systèmes fictifs", "heures", 4, [
        ["A · colis 1", 0], ["A · colis 2", 4, "amber"], ["B · colis 1", 2], ["B · colis 2", 2],
      ]), "Chacun totalise quatre heures d’écart sur deux colis. Si chaque heure d’erreur coûte autant que la précédente, la moyenne des erreurs absolues donne deux heures pour chaque système."),
      step("Transformer avant de moyenner", matrix("La perte de chaque colis devient la moitié du carré de son écart", ["Colis 1", "Colis 2", "Moyenne"], [
        ["A", "0²/2 = 0", "4²/2 = 8", "4 h²"], ["B", "2²/2 = 2", "2²/2 = 2", mark("2 h²", "green")],
      ]), "On applique le carré à chaque écart avant de les regrouper. Le retard concentré de A pèse désormais quatre fois autant qu’un retard de deux heures. B gagne sous ce critère."),
      step("Déplacer une heure d’erreur", matrix("Déplacer une heure du second colis de A vers le premier", ["Retards", "Moyenne absolue", "Moyenne des demi-carrés"], [
        ["Avant", "(0, 4)", "2 h", "4 h²"], ["Après", "(1, 3)", "2 h", mark("2,5 h²")],
      ]), "La quantité totale d’erreur demeure identique. La note quadratique baisse car le gain sur le plus gros écart dépasse le coût de la première heure d’erreur sur l’autre colis. Le choix de perte encode ici un arbitrage sur la répartition des retards."),
    ],
  },
  gradient: {
    title: "Combiner deux déplacements à partir des dérivées locales",
    source: source("REGR", "Linear Regression, The Squared Loss et gradient de la régression linéaire"),
    steps: [
      step("Fixer le point de départ", tokens("Prévision construite ŷ = 3a + b, avec a = 1 et b = 0", [
        ["Prévision", "3 × 1 + 0", mark("3")], ["Cible", "5"], ["Écart", "3 − 5", mark("−2")], ["Perte", "(−2)²/2", "2"],
      ]), "Le gradient répond à une question locale. Si l’on bouge un coefficient d’une quantité très petite en gardant l’autre fixe, à quelle vitesse la perte change-t-elle autour de ce point ?"),
      step("Lire les deux composantes", {
        kind: "bars", title: "Pente de la perte au point (1, 0), par unité de variation", unit: "unités", min: -6, max: 0,
        bars: [{ label: "En a", value: -6 }, { label: "En b", value: -2 }],
      }, "L’écart −2 multiplie la pente de la prévision. Celle-ci vaut 3 en a et 1 en b. Le gradient est donc (−6, −2). Une hausse de a produit initialement trois fois plus de baisse de perte que la même hausse de b."),
      step("Faire compenser les effets", matrix("Deux mouvements simultanés depuis (1, 0)", ["Δa", "Δb", "Δprévision", "Nouvelle perte"], [
        ["Avancer ensemble", "+0,1", "+0,1", "+0,4", "1,28"], ["Compenser", "+0,1", "−0,3", mark("0", "green"), mark("2")],
      ]), "Le produit gradient · déplacement vaut −6 × 0,1 + (−2) × (−0,3) = 0 pour le second mouvement. Ici la compensation est même exacte, car 3a + b est linéaire et garde sa valeur 3 tout au long de ce déplacement."),
    ],
  },
  adamw: {
    title: "Isoler les deux termes qui modifient un poids avec AdamW",
    source: source("ADAMW", "v3, § 2, algorithme 2 et proposition 2, décroissance découplée, PDF p. 3"),
    steps: [
      step("Calculer le retrait", tokens("Convention de l’exercice w ← w − ηu − ηλw", [
        ["Poids w", "2"], ["Pas η", "0,1"], ["Décroissance λ", "0,5"], ["Retrait ηλw", mark("0,1")],
      ]), "u désigne ici la direction de tâche après adaptation par les moments. Pour distinguer ses effets de ceux de la décroissance, on suppose d’abord u = 0. Le poids devient 1,9 même quand le terme de tâche est nul."),
      step("Déplacer le retrait", matrix("Deux coordonnées commencent à 2, avec des échelles adaptatives différentes", ["Échelle", "λw passé par l’échelle", "Retrait direct AdamW"], [
        ["A", "1", "0,1", "0,1"], ["B", "¼", mark("0,025", "amber"), mark("0,1", "green")],
      ]), "Dans cette comparaison à échelles figées, insérer la pénalité dans le gradient multiplie son effet par l’échelle propre à chaque coordonnée. Découpler le retrait applique directement le même taux aux deux poids égaux."),
      step("Rétablir un signal de tâche", matrix("Avec le retrait direct de 0,1 et un pas η = 0,1", ["Direction u", "Terme −ηu", "Poids après le pas"], [
        ["Tâche dans le sens du retrait", "+2", "−0,2", "1,7"], ["Tâche en sens opposé", "−2", "+0,2", mark("2,1")],
      ]), "Dans le second cas, la tâche pousse plus fort que la contraction. Le poids final dépasse son ancienne valeur bien que la décroissance ait agi au même pas. Observer seulement le poids final ne suffit pas à isoler l’effet de λ."),
    ],
  },
  preentrainement: {
    title: "Fabriquer le corrigé de deux phrases sans ajouter d’annotation",
    source: source("GPT", "§ 3.1, équation (1), prédiction du prochain token d’un corpus"),
    steps: [
      step("Décaler le texte", tokens("Deux phrases fictives découpées aux espaces", [
        ["Entrées phrase A", "la", "lune"], ["Cibles phrase A", "lune", mark("brille")],
        ["Entrées phrase B", "la", "lune"], ["Cibles phrase B", "lune", mark("monte")],
      ]), "Chaque paire d’entrées et de cibles vient de la même phrase, décalée d’un mot. Ici on n’ajoute aucun marqueur de fin. La dernière position de chaque ligne d’entrées reçoit donc pour cible le dernier mot réellement observé."),
      step("Regrouper par contexte", matrix("Le modèle jouet compte les transitions d’un mot au suivant", ["Cible lune", "Cible brille", "Cible monte"], [
        ["Après la", "2", "0", "0"], ["Après lune", "0", "1", "1"],
      ]), "Les fréquences empiriques donnent un à lune après la et un demi à chacune des deux suites après lune. Une tête neuronale chercherait à estimer des distributions à partir du contexte et de paramètres appris."),
      step("Dupliquer la phrase A", matrix("Trois occurrences de lune ont maintenant un successeur", ["Nombre", "Fréquence", "Surprise après lune"], [
        ["brille", "2", "⅔", mark("0,405 nat", "green")], ["monte", "1", "⅓", "1,099 nat"],
      ]), "L’exemplaire supplémentaire ne crée aucune catégorie de cible. Il change leur pondération et donc le coût des observations dans ce modèle de fréquences. Une répétition de texte peut influencer le signal d’apprentissage même sans information nouvelle."),
    ],
  },
  "fine-tuning": {
    title: "Relire une démonstration après avoir ajusté son unique poids",
    source: source("CLASS", "Softmax Regression, log-likelihood et dérivée de l’entropie croisée"),
    steps: [
      step("Donner un corrigé", tokens("Exemple supervisé construit pour une tête à deux classes", [
        ["Entrée", "Classer", "poire"], ["Étiquette", mark("fruit", "green")],
        ["Logits initiaux", "fruit = 0", "autre = 0"],
      ]), "On suppose que seul le logit de fruit, appelé w, peut changer. Le logit de autre vaut toujours zéro. Le softmax partage d’abord la probabilité par moitié, donc la perte du corrigé fruit vaut ln 2."),
      step("Suivre la mise à jour", matrix("Avec un pas de un, le poids reçoit l’opposé de son gradient", ["P(fruit)", "Gradient P(fruit) − 1", "w suivant"], [
        ["Au départ w = 0", "0,50", "−0,50", mark("0,50")],
      ]), "La démonstration demande d’augmenter le score de fruit. Soustraire la pente négative déplace w de 0 à 0,5. À la relecture, exp(0,5)/(1 + exp(0,5)) donne environ 0,6225 à fruit."),
      step("Tester un autre exemple", matrix("La tête de l’exercice ne possède aucun indice propre au mot", ["Cible", "P de la cible après le pas", "Nouvelle perte"], [
        ["poire", "fruit", "0,6225", mark("0,474 nat", "green")], ["chaise", "autre", "0,3775", mark("0,974 nat", "amber")],
      ]), "Avant le pas, les deux pertes valaient 0,693 nat environ. Le même déplacement améliore poire et dégrade chaise. Un modèle capable de distinguer les deux entrées a besoin d’indices qui changent avec le mot."),
    ],
  },
  preferences: {
    title: "Passer d’un classement humain à un signal de comparaison",
    source: source("RLHF", "v1, § 3.5, Reward modeling et construction des comparaisons par classement, PDF p. 8"),
    steps: [
      step("Lire le classement", tokens("Une personne juge trois réponses au même prompt fictif", [
        ["Du premier au dernier", mark("A", "green"), "B", "C"],
        ["Paires déduites", "A > B", "A > C", "B > C"],
      ]), "La première réponse gagne deux comparaisons et la deuxième en gagne une. Toutes les paires partagent le même prompt et le même jugement initial. Leur nombre dépasse donc le nombre d’annotations indépendantes."),
      step("Calculer la préférence de A", matrix("Modèle de comparaison P(A gagne) = sigmoid(rA − rB)", ["rA", "rB", "Écart", "Probabilité"], [
        ["Premier réglage", "ln 3", "0", "ln 3", mark("¾")], ["Même écart", "5 + ln 3", "5", "ln 3", mark("¾")],
      ]), "Si l’écart vaut ln 3, les chances A contre B valent trois contre une. Ajouter le même nombre aux deux scores ne modifie aucun jugement prédit. Les comparaisons renseignent ainsi sur les différences de score."),
      step("Échanger deux places", matrix("La même personne rectifie seulement l’ordre de A et B", ["A contre B", "A contre C", "B contre C"], [
        ["A, B, C", "A gagne", "A gagne", "B gagne"], ["B, A, C", mark("B gagne", "amber"), "A gagne", "B gagne"],
      ]), "Le modèle à écart ln 3 donnait ¼ à une victoire de B. Pour cette paire corrigée, sa perte monte donc de −ln(¾) ≈ 0,288 à −ln(¼) ≈ 1,386 nat. Les deux autres cibles restent identiques."),
    ],
  },
  rlhf: {
    title: "Retrouver le prix de l’écart qui inverse le choix de politique",
    source: source("RLHF", "v1, § 3.5, Reinforcement learning, équation (2), PDF p. 9"),
    steps: [
      step("Identifier les signaux", graph("Dans InstructGPT, deux modèles contribuent au signal de la politique",
        [["Réponses proposées"], ["Modèle de récompense", "Politique de référence"], ["Objectif régularisé"]],
        [["Réponses proposées", "Modèle de récompense"], ["Réponses proposées", "Politique de référence"], ["Modèle de récompense", "Objectif régularisé"], ["Politique de référence", "Objectif régularisé"]]),
        "Le premier modèle apprend à partir de préférences humaines. Le second fournit les probabilités de référence. Dans l’exemple chiffré, on compare les politiques avec leur récompense moyenne moins β fois leur divergence KL moyenne. On omet le terme de préentraînement."),
      step("Mettre les gains en regard", matrix("Valeurs choisies pour les mêmes prompts", ["Récompense moyenne", "KL", "Objectif"], [
        ["Référence", "1,0", "0 nat", "1,0"], ["Candidate", "1,4", "0,5 nat", "1,4 − 0,5β"],
      ]), "Le gain brut de la candidate vaut 0,4. Son écart de distribution coûte 0,5β dans les unités de la récompense. L’avantage net de la candidate s’écrit donc 0,4 − 0,5β."),
      step("Franchir le seuil", {
        kind: "bars", title: "Avantage de la candidate sur la référence", unit: "points", min: -0.4, max: 0.4,
        bars: [{ label: "β = 0,2", value: 0.3, tone: "green" }, { label: "β = 0,8", value: 0 }, { label: "β = 1", value: -0.1, tone: "amber" }],
      }, "L’égalité survient exactement à β = 0,8. Pour une pénalité plus forte la référence obtient le meilleur objectif ici. Le changement de classement provient du compromis imposé, sans nouvelle préférence humaine ni nouvel échantillonnage."),
    ],
  },
  "top-k": {
    title: "Suivre la dernière place disponible entre vert et or",
    source: source("NUCLEUS", "v2, § 3.2, Top-k Sampling et renormalisation des candidats retenus"),
    steps: [
      step("Classer les trois couleurs", bars("Probabilités de départ sur le préfixe fictif", "%", 100, [
        ["bleu", 50], ["vert", 26, "green"], ["or", 24, "amber"],
      ]), "Avec k = 2, deux places sont ouvertes. Le dernier admis, vert, possède une avance de deux points sur or. La règle compte les rangs avant de recalculer la distribution de tirage."),
      step("Partager la masse retenue", matrix("Bleu et vert représentent ensemble 76 points", ["Masse de départ", "Calcul", "Après filtre"], [
        ["bleu", "50", "50/76", "65,79 %"], ["vert", "26", "26/76", mark("34,21 %", "green")], ["or", "24", "écarté", "0 %"],
      ]), "Le filtre annule la masse de or. Le rapport bleu/vert reste 50/26, mais les probabilités absolues augmentent puisque leur somme doit maintenant valoir un à elles deux."),
      step("Franchir le deuxième rang", matrix("Transférer deux points de vert vers or tout en gardant k = 2", ["Avant filtre", "Après filtre"], [
        ["bleu", "50 %", "65,79 %"], ["vert", "24 %", mark("0 %", "amber")], ["or", "26 %", mark("34,21 %", "green")],
      ]), "L’échange de rangs remplace le token autorisé dans la seconde place. Une variation initiale de deux points donne à or plus d’un tiers des tirages. À 25 % chacun, la convention de départage déterminerait quelle couleur complète bleu dans une liste strictement limitée à deux."),
    ],
  },
  eos: {
    title: "Retrouver le motif d’arrêt derrière deux textes affichés identiques",
    source: source("GEN", "Transformers 4.47.1, GenerationConfig, eos_token_id et max_new_tokens"),
    steps: [
      step("Situer la fin dans les identifiants", tokens("Le modèle miniature a choisi bon puis voyage", [
        ["Sortie prévue", "bon", "voyage", mark("FIN", "green")], ["Rang de génération", "1", "2", "3"],
      ]), "FIN est ici un identifiant réservé qui peut être choisi comme n’importe quel autre candidat admissible. Quand il est produit, il consomme la troisième position de sortie et déclenche la condition de fin du modèle."),
      step("Comparer les budgets", matrix("Rejouer les mêmes choix tant que le compteur le permet", ["IDs effectivement émis", "FIN observé ?", "Limite atteinte ?"], [
        ["Budget 2", "bon, voyage", "non", "oui"], ["Budget 3", "bon, voyage, FIN", "oui", "oui"], ["Budget 4", "bon, voyage, FIN", mark("oui", "green"), "non"],
      ]), "Le budget de quatre laisse la génération s’arrêter à la troisième position. Avec un budget de trois, les deux conditions deviennent vraies ensemble. Avec un budget de deux, le modèle n’a jamais l’occasion de choisir le troisième identifiant."),
      step("Décoder pour l’affichage", tokens("L’afficheur retire ici les tokens spéciaux", [
        ["Budget 2", "bon", "voyage"], ["Budget 3", "bon", "voyage"], ["Budget 4", "bon", "voyage"],
      ]), "Les trois traces donnent la même chaîne visible. Pour distinguer la fin choisie et la troncature par longueur, on peut examiner les identifiants réellement renvoyés et les métadonnées d’arrêt, selon le moteur."),
    ],
  },
  fragment: {
    title: "Vérifier si une preuve traverse la frontière d’un passage",
    source: source("DPR", "v3, § 4.1, Wikipedia Data Pre-processing, passage comme unité de recherche"),
    steps: [
      step("Situer les deux indices", tokens("Extrait d’une notice fictive, positions numérotées à partir de un", [
        ["Position", "4", "5", "6", "7", "8", "9"], ["Contenu", "fermeture", "du", mark("samedi"), mark("18h"), "dernier", "accueil"],
      ]), "La question demande l’horaire du samedi. Pour cet exercice, la preuve minimale requiert les mots 6 et 7. Le moteur renvoie un seul bloc. La première contrainte est donc qu’un bloc contienne effectivement ces deux mots."),
      step("Tracer les coupures", time("Blocs de six mots consécutifs dans les douze mots de la notice", "mots parcourus", 12, [
        ["Blocs disjoints", [[0, 6, "mots 1 à 6"], [6, 12, "mots 7 à 12", "green"]]], ["Deux indices", [[5, 7, "6 et 7", "amber"]]],
      ]), "La borne 6 représente ici la coupure juste après le sixième mot. Le samedi se trouve à gauche et 18h à droite. Même un classement parfait ne peut retourner un bloc unique porteur de la preuve complète dans cet index."),
      step("Rapprocher les débuts", matrix("Pour des blocs d’au plus six mots, faire partir un bloc tous les quatre mots", ["Intervalle inclusif", "Indices présents", "Occurrences indexées"], [
        ["A", "1 à 6", "samedi", "6"], ["B", "5 à 10", mark("samedi et 18h", "green"), "6"], ["C", "9 à 12", "aucun", "4"],
      ]), "Le bloc B réunit les éléments. Le nouveau découpage indexe seize occurrences au total pour douze mots du document. Le gain de couverture est possible parce que certains mots figurent dans deux blocs. Le moteur doit encore retrouver B pour cette question."),
    ],
  },
  outils: {
    title: "Situer la valeur calculée dans l’échange entre assistant et outil",
    source: source("CHAT", "Transformers 4.47.1, Tool use / function calling, Passing tool results to the model"),
    steps: [
      step("Lire la demande d’appel", matrix("Conversion fictive de la longueur d’un ruban", ["Valeur reçue", "Rôle"], [
        ["Fonction", "en_cm", "choix de l’assistant"], ["Argument m", "1,25", "quantité en mètres"], ["Résultat", "en attente", "application"],
      ]), "L’assistant propose un nom et un argument. À ce stade, le message ne contient aucune valeur calculée par la fonction. L’application interprète le nom et vérifie que l’argument convient à l’interface en_cm."),
      step("Exécuter puis rattacher", graph("L’application effectue la conversion et enrichit l’historique",
        [["Appel en_cm"], ["Lire 1,25 m"], ["Multiplier par 100"], ["Outil rend 125 cm"]],
        [["Appel en_cm", "Lire 1,25 m"], ["Lire 1,25 m", "Multiplier par 100"], ["Multiplier par 100", "Outil rend 125 cm"]]),
        "La valeur 125 provient de la fonction locale. Dans l’historique transmis au prochain pas figurent la demande d’appel et son résultat associé. Le modèle peut alors rédiger « Le ruban mesure 125 cm » à partir de ce résultat."),
      step("Omettre la quantité", tokens("Un second appel contient seulement l’unité", [
        ["Arguments", "unité = mètres"], ["Validation", mark("champ m manquant", "amber")], ["Réponse de l’application", "quantité nécessaire"],
      ]), "L’application n’a plus la donnée à multiplier par cent. Retourner une erreur explicite permet au prochain tour de demander la quantité. Fournir 125 de nouveau réutiliserait le résultat d’un autre appel sans justification."),
    ],
  },
  conversation: {
    title: "Reconstruire le référent de « ce nom » au deuxième tour",
    source: source("CHAT", "Transformers 4.47.1, Chat templates, historique des messages et add_generation_prompt"),
    steps: [
      step("Enregistrer le premier tour", tokens("Trois contenus d’un dialogue miniature avant sérialisation", [
        ["Utilisateur 1", "Donne une ville."], ["Assistant 1", mark("Lyon", "green")], ["Utilisateur 2", "Épelle ce nom."],
      ]), "Le dernier message contient une référence à un nom déjà donné. Pour que le prochain calcul ait accès à Lyon, l’application doit disposer d’une représentation de cette information dans le contexte utilisé par le modèle."),
      step("Sérialiser les rôles", tokens("Gabarit fictif où U et A ouvrent un tour et FIN le ferme", [
        ["Tour 1", "U", "Donne une ville.", "FIN", "A", mark("Lyon"), "FIN"], ["Tour 2", "U", "Épelle ce nom.", "FIN", mark("A")],
      ]), "Les lignes se concatènent en une seule entrée. Le dernier A ouvre la réponse suivante. Les marqueurs donnent la provenance des textes et occupent eux aussi des places dans la séquence réelle, selon le tokeniseur du modèle."),
      step("Retirer une réponse", matrix("Comparer ce que le modèle peut relire à ce pas", ["Question finale présente", "Nom présent", "Indice textuel disponible"], [
        ["Historique complet", "oui", "Lyon", mark("épeler L-y-o-n", "green")], ["Dernier tour seul", "oui", "absent", mark("référent manquant", "amber")],
      ]), "Les deux entrées demandent la même opération, mais seule la première nomme la ville. La présence de Lyon donne une raison textuelle de l’épeler sans garantir le résultat de la génération."),
    ],
  },
}
