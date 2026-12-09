import type { CaseStudy } from "./types"
import { bars, mark, matrix, python, real, source, state, test, tokens } from "./language-format"

export const learningCases: Record<string, CaseStudy> = {
  perte: {
    simple: "La perte donne une note d’erreur au modèle. Sa formule décide du poids qu’une grosse erreur prendra face à plusieurs petites.",
    real: real("Estimer le prix d’une maison dans Dive into Deep Learning", "Le manuel relie surface et âge au prix de vente observé. Sa perte est la moitié du carré de l’écart entre le prix prédit et le prix observé. Le facteur un demi simplifie le calcul de la pente.", "REGR","§ 2.1.1, Features and Labels et The Squared Loss"),
    title: "Deux prévisions de livraison, deux façons de les noter", setup: "On mesure sur deux colis l’écart en heures entre prévision et arrivée. Le système A se trompe de 0 et 4 h. Le système B de 2 et 2 h.",
    states: [
      state("Distance absolue", matrix("Une heure d’erreur a le même prix partout", ["Colis 1","Colis 2","Moyenne"], [["A","0","4",mark("2 h")],["B","2","2",mark("2 h")]]), "On prend la valeur absolue de chaque écart et on moyenne les deux valeurs.", "La note donne les deux systèmes à égalité."),
      state("Demi-carré", matrix("Le retard concentré sur un colis pèse davantage", ["Colis 1","Colis 2","Moyenne"], [["A","0²/2 = 0","4²/2 = 8",mark("4 h²","amber")],["B","2²/2 = 2","2²/2 = 2",mark("2 h²","green")]]), "On change seulement la formule de notation. Doubler une erreur multiplie son carré par quatre.", "B a désormais la plus petite perte."),
    ],
    insight: "Choisir la perte implique un choix sur les erreurs qui méritent l’effort d’apprentissage. Les notes obtenues avec deux unités différentes se comparent à l’intérieur de leur propre colonne.",
    challenge: test("Remplacer 4 h de retard par 4 h d’avance change-t-il les deux classements ?", "Non. La valeur absolue et le carré effacent le signe. Pour pénaliser davantage le retard il faudrait une perte asymétrique."),
    source: source("REGR","§ 2.1.1, The Squared Loss"),
    code: python("Changer uniquement la règle de notation", `for nom, ecarts in {"A": [0, 4], "B": [2, 2]}.items():
    absolue = sum(abs(e) for e in ecarts) / len(ecarts)
    quadratique = sum(e * e / 2 for e in ecarts) / len(ecarts)
    print(nom, absolue, quadratique)`, "A 2.0 4.0\nB 2.0 2.0", "La première colonne moyenne les distances. La seconde fait ressortir l’erreur concentrée."),
  },
  "entropie-croisee": {
    simple: "Pour un exemple à une seule bonne réponse, on regarde la probabilité accordée à cette réponse. La pénalité grandit fortement quand le modèle la juge presque impossible.",
    real: real("Les trois classes du manuel Dive into Deep Learning", "Le chapitre Softmax Regression représente une image de poule par une cible ayant un 1 sur poule et des 0 sur chat et chien. Dans la somme qui définit l’entropie croisée, seule la classe étiquetée contribue alors directement.", "CLASS","§ 3.1.1.1, Class Labels, et § 3.1.2, The Cross-Entropy Loss"),
    title: "Même erreur de classement, gravité différente", setup: "L’image est une poule. Le modèle choisit la classe la plus probable pour produire son étiquette. Les probabilités des graphiques sont construites.",
    states: [
      state("Hésitation", bars("Probabilité par animal","%",100,[["chat",51],["poule · cible",45,"green"],["chien",4]]), "Chat arrive en tête. La perte lit pourtant la barre poule et calcule −ln(0,45).", "La prédiction est fausse. La perte vaut environ 0,799 nat."),
      state("Quasi-certitude", bars("La classe correcte tombe à un pour cent","%",100,[["chat",95],["poule · cible",1,"amber"],["chien",4]]), "On déplace 44 points de poule vers chat. Le gagnant et l’étiquette correcte restent les mêmes.", "La perte atteint −ln(0,01) ≈ 4,605 nats, malgré la même exactitude nulle."),
    ],
    insight: "La perte d’une cible unique lit une seule probabilité. Le softmax la calcule à partir de tous les logits. Augmenter le logit de chat, en laissant les autres scores fixes, réduit la probabilité de poule et augmente la perte. Le logarithme naturel donne des nats.",
    challenge: test("Et si chat et chien échangeaient leurs probabilités mais que poule restait à 1 % ?", "L’entropie croisée resterait 4,605 nats. Pour cette cible unique, seul le nombre affecté à poule entre dans −ln(p)."),
    source: source("CLASS","§ 3.1.2, maximum de vraisemblance et entropie croisée"),
    code: python("Passer d’une probabilité à une perte", `from math import log
for p in (0.45, 0.01):
    print(f"{-log(p):.3f}")`, "0.799\n4.605", "Le logarithme convertit une faible probabilité de la bonne réponse en une forte pénalité."),
  },
  gradient: {
    simple: "Chaque composante du gradient donne la pente de la perte quand on augmente légèrement un seul poids, les autres restant fixes. Une pente négative signifie qu’une petite augmentation de ce poids réduit la perte.",
    real: real("La pente du prix prédit dans une régression", "Dans le modèle de prix du manuel, chaque caractéristique multiplie son coefficient. Pour le demi-carré, la dérivée par rapport au coefficient multiplie l’erreur signée par la caractéristique de la maison.", "REGR","§ 2.1.1, modèle affine, et § 2.1.2, Minibatch Stochastic Gradient Descent"),
    title: "Quel bouton tourne le plus vite le volume ?", setup: "Une lecture de deux capteurs vaut [3, 1]. Le volume prédit est 3a + b. Avec a = 1 et b = 0, le modèle prédit 3 pour une cible de 5. La perte vaut (3 − 5)²/2 = 2.",
    states: [
      state("Bouger a de 0,1", matrix("Trois fois la variation du bouton a", ["Avant","Après"],[["Prévision","3","3,3"],["Écart","−2","−1,7"],["Demi-carré","2",mark("1,445")]]), "Une variation de a traverse le coefficient 3 du capteur. Au départ la dérivée vaut (−2) × 3 = −6.", "La prédiction linéaire locale prévoit une baisse de 0,6. La baisse exacte vaut 0,555."),
      state("Bouger b de 0,1", matrix("Une fois la variation du bouton b", ["Avant","Après"],[["Prévision","3","3,1"],["Écart","−2","−1,9"],["Demi-carré","2",mark("1,805")]]), "On repart du même point et on déplace maintenant b. Sa dérivée initiale vaut (−2) × 1 = −2.", "La baisse exacte vaut 0,195. Le gradient initial complet était [−6, −2]."),
    ],
    insight: "Le gradient dit comment agir autour du point de départ. Le demi-carré est courbe, donc une variation finie s’écarte de l’approximation locale.",
    challenge: test("Que deviendrait le gradient du coefficient a pour un premier capteur égal à zéro ?", "Il serait nul pour cet exemple. Modifier a ne changerait alors aucune prédiction, puisque a serait multiplié par zéro."),
    source: source("REGR","§ 2.1.2, dérivation de la mise à jour des poids"),
    code: python("Mesurer les pentes avec deux petits déplacements", `def perte(a, b):
    return (3 * a + b - 5) ** 2 / 2

h = 0.0001
print(round((perte(1+h, 0) - perte(1-h, 0)) / (2*h), 3))
print(round((perte(1, h) - perte(1, -h)) / (2*h), 3))`, "-6.0\n-2.0", "La différence centrée observe la pente d’un bouton à la fois."),
  },
  retropropagation: {
    simple: "Pour mesurer comment une petite variation d’un réglage changerait la perte, on remonte les calculs. Quand le même réglage a servi deux fois, il faut lui rapporter la contribution de chacun des chemins.",
    real: real("Une matrice utilisée à deux endroits dans le graphe du manuel", "Dive into Deep Learning relie chaque matrice de poids à sa couche et à un terme de régularisation. Le parcours inverse additionne les contributions de ces branches au gradient du même poids.", "BACKPROP","§ 4.3.1, graphe du MLP, et § 4.3.2, gradients des poids"),
    title: "Un même volume règle deux haut-parleurs", setup: "Dans ce circuit miniature, les deux branches produisent 2w et 3w. On additionne leurs sorties. Avec w = 1, la cible vaut 4. La perte est la moitié du carré de l’écart.",
    states: [
      state("Les deux branches", matrix("Remonter la sensibilité de la somme",["Pente locale","Signal reçu","Retour à w"],[["Branche 2w","2","5 − 4 = 1","+2"],["Branche 3w","3","5 − 4 = 1","+3"],["Total","—","—",mark("+5")]]), "Le signal de perte vaut +1 à la sortie 5. Il se propage à chaque terme de la somme, puis se multiplie par la pente de la branche.", "Le gradient de w vaut +5."),
      state("Seconde branche constante", matrix("Même sortie, autre dépendance à w",["Pente locale","Signal reçu","Retour à w"],[["Branche 2w","2","+1","+2"],["Constante 3",mark("0"),"+1","0"],["Total","—","—",mark("+2")]]), "On remplace seulement 3w par la constante 3. À w = 1, le volume final vaut toujours 5. La constante a une pente nulle.", "La perte actuelle reste 0,5. Le gradient tombe à +2."),
    ],
    insight: "Les valeurs du calcul direct peuvent être identiques tout en donnant des gradients différents. Il faut connaître les dépendances qui ont produit ces valeurs.",
    challenge: test("Si la branche fixe redevenait 3w, additionner aussi une constante 0 créerait-il un troisième retour utile ?", "Non. Le chemin passant par une constante a toujours une dérivée nulle par rapport à w."),
    source: source("BACKPROP","§ 4.3.2, parcours inverse et contributions des branches"),
  },
  sgd: {
    simple: "Au lieu de relire toute la collection, SGD prend quelques exemples et se déplace selon leur pente moyenne. Deux petits lots peuvent proposer des déplacements opposés.",
    real: real("Le mini-lot dans Dive into Deep Learning", "Pour la régression, le manuel échantillonne des exemples, additionne leurs gradients, divise par la taille du mini-lot puis multiplie par le taux d’apprentissage. Cette moyenne estime la pente sur la collection.", "REGR","§ 2.1.2, Minibatch Stochastic Gradient Descent"),
    title: "Ajuster une estimation de durée après un tirage", setup: "Un seul réglage w prédit la même durée pour toutes les livraisons. Deux durées observées valent 2 et 8. Avec la perte (w − durée)²/2, la pente d’un colis vaut w − durée. Départ 4, pas 0,5.",
    states: [
      state("Tirer le colis court", tokens("Un exemple pousse l’estimation vers 2", [["Départ","4"],["Pente","4 − 2",mark("+2")],["Mise à jour","4 − 0,5 × 2",mark("3")]]), "Le colis de deux heures trouve la prévision trop haute. Soustraire sa pente positive réduit l’estimation.", "La nouvelle prévision vaut 3 h."),
      state("Tirer le colis long", tokens("L’autre exemple pousse dans le sens opposé", [["Départ","4"],["Pente","4 − 8",mark("−4")],["Mise à jour","4 − 0,5 × (−4)",mark("6")]]), "On change seulement l’exemple tiré au même point de départ. Sa pente négative fait monter le réglage.", "La nouvelle prévision vaut 6 h. Avec les deux exemples équiprobables, l’espérance des mises à jour est 4,5 h."),
    ],
    insight: "Sur le lot complet la pente vaut (2 − 4)/2 = −1, donc le nouveau réglage vaut aussi 4,5. La moyenne des tirages coïncide ici avec le pas complet, tandis qu’un tirage individuel fluctue.",
    challenge: test("Traiter d’abord le colis court puis le long donne-t-il la même chose qu’un seul pas complet ?", "Après le premier pas w vaut 3. Le second emploie la pente 3 − 8 = −5 et porte w à 5,5. Le point auquel on calcule la pente a changé."),
    source: source("REGR","§ 2.1.2, gradient moyen d’un mini-lot"),
  },
  adamw: {
    simple: "AdamW combine deux décisions. Les erreurs récentes indiquent un déplacement adapté à chaque poids. Une seconde opération réduit directement la taille du poids.",
    real: real("Une comparaison sur les images CIFAR-10", "Loshchilov et Hutter comparent un ResNet entraîné avec Adam et pénalité L2 à AdamW avec décroissance séparée. Leur algorithme 2 situe la différence au moment où le terme proportionnel au poids entre dans la mise à jour.", "ADAMW","§ 2, algorithme 2, et figure 1, ResNet sur CIFAR-10"),
    title: "Deux poids égaux, deux échelles de correction", setup: "Instantané pédagogique du calcul. Les deux poids valent 2. Le gradient de tâche est nul. Le pas est 0,1 et la force de décroissance 0,5. Pour isoler le rôle de l’échelle adaptative, on la fixe à 1 ou ¼ selon la coordonnée.",
    states: [
      state("Pénalité dans le gradient", matrix("Le même terme traverse deux échelles",["Terme λw","Échelle","Nouveau poids"],[["A","1","1",mark("1,900")],["B","1","¼",mark("1,975")]]), "Dans cette illustration à échelles figées, le terme 0,5 × 2 est traité comme un gradient ordinaire. Le poids B ne perd que 0,1 × ¼.", "Des poids égaux sont réduits différemment."),
      state("Décroissance séparée", matrix("Appliquer directement la contraction",["Retrait ηλw","Échelle appliquée au retrait","Nouveau poids"],[["A","0,100","aucune",mark("1,900")],["B","0,100","aucune",mark("1,900")]]), "Avec la convention w ← w − ηλw, la contraction ne traverse plus l’échelle adaptative. Le pas de tâche est supposé nul ici.", "Les deux poids perdent 5 % de leur valeur."),
    ],
    insight: "L’exercice isole le placement de la décroissance. Un pas complet d’Adam met aussi à jour deux moyennes historiques et applique leur correction de biais. Une pénalité couplée influence ces moyennes.",
    challenge: test("Après deux contractions séparées sans déplacement de tâche, quel poids reste-t-il ?", "Le facteur 0,95 agit deux fois sur la valeur courante. Il reste 2 × 0,95² = 1,805."),
    source: source("ADAMW","§ 2, proposition 2 et algorithme 2"),
    code: python("Isoler le chemin de la décroissance", `w, pas, force = 2.0, 0.1, 0.5
for echelle in (1, 0.25):
    couple = w - pas * echelle * force * w
    separe = w - pas * force * w
    print(f"{couple:.3f} {separe:.3f}")`, "1.900 1.900\n1.975 1.900", "Les échelles sont imposées pour comparer les chemins de calcul. Il s’agit d’une étape isolée du mécanisme adaptatif."),
  },
  preentrainement: {
    simple: "Le texte peut fournir son propre corrigé. On cache ce que l’on veut faire prédire et on compare ensuite la réponse au morceau réellement présent dans le livre.",
    real: real("Les livres utilisés pour entraîner GPT", "Radford et ses collègues utilisent BooksCorpus, une collection de plus de sept mille livres inédits. Des blocs contigus de 512 tokens alimentent l’objectif de prédiction du token suivant.", "GPT","§ 3.1 et § 4.1, Unsupervised pre-training"),
    title: "Construire le corrigé d’une petite bibliothèque", setup: "Notre jeu découpe aux espaces, compte uniquement les transitions entre mots d’une même phrase et estime les probabilités par fréquences. C’est une maquette du signal fourni par le texte.",
    states: [
      state("Deux phrases", matrix("Compter le corrigé après le mot lune",["Corpus","Après lune"],[["1","la lune brille",mark("brille")],["2","la lune monte",mark("monte")]]), "Dans la collection, une occurrence sur deux de lune a brille comme cible. L’autre a monte.", "Le petit modèle compte une moitié pour chaque suite."),
      state("Un exemplaire dupliqué", bars("Fréquence des cibles après lune","%",100,[["brille",66.67,"accent"],["monte",33.33]]), "On ajoute une seconde copie de la première phrase. Les trois cibles obtenues sont brille, monte, brille.", "À l’arrondi, brille passe à 66,67 % sans annotation humaine supplémentaire."),
    ],
    insight: "Une duplication change le poids d’un passage dans l’apprentissage. Un Transformer partage ses paramètres entre de nombreux contextes et apprend des dépendances plus riches qu’un simple comptage.",
    challenge: test("La phrase « le soleil brille » change-t-elle notre distribution après lune ?", "Non dans ce compteur. Elle apporte une cible après soleil. Dans un modèle aux paramètres partagés, elle pourrait influencer les représentations communes."),
    source: source("GPT","§ 3.1, objectif construit à partir d’un corpus non étiqueté"),
  },
  "teacher-forcing": {
    simple: "Pendant la correction, chaque prédiction reçoit le vrai début de la phrase. Ainsi on peut apprendre à écrire la suite correcte même si la prédiction précédente était fausse.",
    real: real("Les traductions cibles décalées d’une place", "Dans le Transformer de traduction, la sortie de référence est décalée et le décodeur applique un masque causal. Chaque position prédit le prochain élément à partir des mots cibles précédents.", "ATTN","§ 3.1 Decoder, figure 1, Outputs (shifted right)"),
    title: "La mauvaise gare au milieu d’une phrase", setup: "Le corrigé est « vers Lyon demain ». Une table miniature donne Paris comme premier choix après vers. Elle donne demain après Lyon et ce après Paris.",
    states: [
      state("Corriger avec la référence", tokens("Le corrigé alimente la position suivante", [["Entrée","vers",mark("Lyon")],["Cible",mark("Lyon"),"demain"],["Préféré","Paris",mark("demain","green")]]), "Le premier pronostic se trompe de ville. Pour la seconde prédiction on fournit quand même Lyon, qui figure dans la référence.", "On évalue séparément comment le réseau poursuit le bon préfixe vers Lyon."),
      state("Générer librement", tokens("La ville choisie devient une entrée", [["Entrée","vers",mark("Paris")],["Préféré","Paris",mark("ce")],["Suite écrite","vers","Paris","ce"]]), "On remplace seulement la provenance du deuxième token d’entrée. Paris provient du modèle, qui consulte alors une autre ligne de la table.", "La deuxième prédiction peut différer avant même toute mise à jour des poids."),
    ],
    insight: "Cette différence entre préfixes de référence et préfixes produits explique pourquoi une bonne performance pas à pas ne suffit pas à caractériser une suite générée librement.",
    challenge: test("Si le premier choix libre avait été Lyon, les deux distributions suivantes seraient-elles différentes ici ?", "Elles coïncideraient puisque les deux calculs verraient exactement le même préfixe vers Lyon avec le même modèle."),
    source: source("ATTN","§ 3.1, décalage d’entrée et masque causal"),
  },
  "fine-tuning": {
    simple: "Après avoir appris sur beaucoup de texte, on peut montrer au réseau des entrées avec le résultat attendu pour une tâche précise. Les poids autorisés à bouger apprennent alors à produire ce résultat.",
    real: real("Les démonstrations écrites pour InstructGPT", "À la première étape, les annotateurs rédigent des réponses à des instructions. Ouyang et ses collègues utilisent ces démonstrations pour ajuster GPT-3 avant de collecter des classements de réponses.", "RLHF","§ 3.1, Step 1, et figure 2"),
    title: "Apprendre le format demandé sur une étiquette", setup: "Pour « Classer : poire », une tête à deux sorties doit choisir fruit. Ses scores sont w pour fruit et 0 pour autre. On met seulement w à jour, avec un pas de un sur une démonstration.",
    states: [
      state("Avant démonstration", bars("Probabilité des deux réponses","%",100,[["fruit · attendu",50,"accent"],["autre",50]]), "À w = 0, les deux scores sont égaux. Le gradient de la perte par rapport au score de fruit vaut p(fruit) − 1 = −0,5.", "Un pas de descente porte w à 0,5."),
      state("Relire après le pas", bars("La même entrée relue avec le poids ajusté","%",100,[["fruit · attendu",62.25,"green"],["autre",37.75]]), "La même entrée produit les scores 0,5 pour fruit et 0 pour autre. Le softmax donne exp(0,5)/(exp(0,5)+1) pour fruit.", "La perte sur cette démonstration baisse de 0,693 à environ 0,474 nat."),
    ],
    insight: "Cette petite tête montre comment une démonstration change les paramètres. Elle ne contient aucune caractéristique qui distingue poire de chaise. Mesurer la généralisation demande de nouvelles entrées.",
    challenge: test("Dans cette tête qui n’observe aucun indice du mot, que se passe-t-il pour « chaise » ?", "La probabilité de fruit monte aussi à 62,25 %. Pour apprendre la distinction, il faut des représentations différentes et des exemples des deux catégories."),
    source: source("CLASS","§ 3.1.2, gradient de l’entropie croisée avec softmax"),
    code: python("Rejouer le pas sur le score de fruit", `from math import exp, log
w = 0.0
for etape in range(2):
    p = 1 / (1 + exp(-w))
    print(f"{w:.1f} {p:.4f} {-log(p):.3f}")
    w -= p - 1`, "0.0 0.5000 0.693\n0.5 0.6225 0.474", "On retrouve successivement le poids, la probabilité de fruit et la perte."),
  },
  lora: {
    simple: "LoRA garde la transformation apprise W₀ et ajoute en parallèle un détour ajustable B(Ax). Dans un détour de rang un, toutes les entrées passent par un unique scalaire s avant de modifier les sorties.",
    real: real("Une correction ajoutée aux projections de GPT-3", "Hu et ses collègues appliquent des adaptateurs à des matrices de l’attention, notamment celles des requêtes et des valeurs. La formule de la section 4.1 additionne la sortie du poids gelé et le produit de deux petits facteurs appliqué à l’entrée.", "LORA","§ 4.1, équation (3), et § 4.2"),
    title: "Ce qu’un détour de rang 1 laisse passer ou efface", setup: "Le poids gelé W₀ copie le vecteur d’entrée x. Le facteur A calcule s = x₁ + x₂. Le facteur B renvoie [2s, −s] avec une échelle α/r = 1.",
    states: [
      state("Entrée [1, 0]", { kind: "image", title: "Le détour actif ajoute [+2, −1] à la base", alt: "Branche parallèle W₀ donnant [1, 0] et détour LoRA A→s=1→B donnant [+2, -1], somme [3, -1].", file: "figures/ateliers/lora-bypass-0.svg" }, "Le signal s = 1 + 0 = 1 traverse le goulot et active la colonne B = [2, −1], ajoutée à W₀x = [1, 0].", "La sortie adaptée vaut [3, −1]."),
      state("Entrée [1, −1]", { kind: "image", title: "Le noyau de A annule le détour (s = 0)", alt: "Pour x = [1, -1], la branche W₀ donne [1, -1] mais A donne s = 0, donc B(Ax) = [0, 0] et la sortie reste [1, -1].", file: "figures/ateliers/lora-bypass-1.svg" }, "On inverse seulement la deuxième coordonnée. A calcule 1 + (−1) = 0, donc B(Ax) renvoie [0, 0] tandis que W₀ conserve [1, −1].", "Le détour se tait sur tout le noyau de A ; la base gelée préserve le rang complet."),
    ],
    insight: "Le rang r borne la dimension du sous-espace corrigé par ΔW, mais W₀ + ΔW conserve la richesse du modèle de base. Pendant l’entraînement, les gradients traversent encore W₀ pour remonter aux couches précédentes.",
    challenge: test("L’adaptateur seul peut-il ajouter [0, 1] à une autre entrée ?", "Aucune valeur de s ne donne [0, 1] dans [2s, −s]. Obtenir zéro sur la première coordonnée impose s = 0 et donc aussi zéro sur la seconde."),
    source: source("LORA","§ 4.1, décomposition de la correction et facteur α/r"),
    code: python("Vérifier passe avant et fusion exacte LoRA", `W0 = [[1.0, 0.0], [0.0, 1.0]]
A = [[1.0, 1.0]]          # forme (r=1, k=2)
B = [[2.0], [-1.0]]       # forme (d=2, r=1)
scale = 1.0               # alpha / r

def matvec(M, v):
    return [sum(m * x for m, x in zip(row, v)) for row in M]

for x in ([1.0, 0.0], [1.0, -1.0]):
    base = matvec(W0, x)
    s = matvec(A, x)
    delta = [scale * v for v in matvec(B, s)]
    h = [b + d for b, d in zip(base, delta)]
    W_merged = [[W0[i][j] + scale * B[i][0] * A[0][j] for j in range(2)] for i in range(2)]
    print(x, "-> s=", s[0], "h=", h, "fusion=", matvec(W_merged, x))`, "[1.0, 0.0] -> s= 1.0 h= [3.0, -1.0] fusion= [3.0, -1.0]\n[1.0, -1.0] -> s= 0.0 h= [1.0, -1.0] fusion= [1.0, -1.0]", "Les deux sorties coïncident exactement en arithmétique flottante ici ; pour x = [1, −1], s = 0 annule la branche LoRA."),
  },
  preferences: {
    simple: "Un jugement par préférence dit laquelle de deux réponses convient le mieux à une même demande. Il peut exister un ordre même sans note absolue.",
    real: real("Les classements de quatre à neuf réponses dans InstructGPT", "Pour économiser du travail d’annotation, les évaluateurs ordonnent plusieurs réponses à une même demande. Les auteurs en dérivent toutes les paires et expliquent pourquoi les comparaisons d’un classement sont corrélées.", "RLHF","§ 3.5, Reward modeling, K réponses classées"),
    title: "Transformer un classement de résumés en paires", setup: "À la demande « résumer en une ligne », une personne classe trois réponses A, B et C. Le symbole > signifie « préférée à ».",
    states: [
      state("A devant B", tokens("Une liste ordonnée fournit trois paires", [["Classement","A","B","C"],["Comparaisons",mark("A > B"),"A > C","B > C"]]), "On associe la première à chacune des suivantes, puis la deuxième à la troisième.", "Trois paires proviennent d’un seul classement humain."),
      state("B devant A", tokens("Un échange de voisines inverse une seule paire", [["Classement","B","A","C"],["Comparaisons",mark("B > A"),"A > C","B > C"]]), "On échange seulement les deux premières places. Chacune reste devant C.", "La cible entre A et B change. Les deux autres préférences restent les mêmes."),
    ],
    insight: "Les trois comparaisons partagent le même contexte et la même personne. Les compter comme trois opinions indépendantes déformerait l’interprétation du jeu d’annotations.",
    challenge: test("Une quatrième réponse placée tout en bas ajoute combien de comparaisons ?", "Trois, car chacune des trois réponses existantes la précède. Le nouveau classement donne six paires au total."),
    source: source("RLHF","§ 3.5, regroupement des comparaisons d’un même prompt"),
    code: python("Énumérer les comparaisons supervisées", `from itertools import combinations
for ordre in ("ABC", "BAC"):
    print(", ".join(a + ">" + b for a, b in combinations(ordre, 2)))`, "A>B, A>C, B>C\nB>A, B>C, A>C", "Chaque paire conserve le sens du classement saisi par la personne."),
  },
  rlhf: {
    simple: "Après avoir appris quels textes plaisent aux évaluateurs, un modèle de récompense peut noter d’autres réponses. L’entraînement favorise cette note tout en limitant l’écart à une politique de référence.",
    real: real("La troisième étape d’InstructGPT", "Ouyang et ses collègues utilisent PPO pour ajuster la politique avec un modèle de récompense appris sur des comparaisons. Une pénalité par token liée à la politique supervisée limite l’optimisation excessive de ce score.", "RLHF","§ 3.5, Reinforcement learning, équation (2)"),
    title: "Combien vaut un gain de récompense ?", setup: "Pour chaque politique, on moyenne les récompenses sur ses propres réponses aux mêmes prompts. La référence a une récompense moyenne de 1 et un écart KL nul. Une politique candidate donne 1,4 et un écart KL de 0,5 nat. On évalue récompense − β × KL, sans terme de préentraînement.",
    states: [
      state("Faible pénalité", matrix("Calcul avec β = 0,2",["Récompense","Coût","Objectif"],[["Référence","1","0","1"],["Candidate","1,4","0,2 × 0,5",mark("1,3","green")]]), "Le prix de l’écart vaut 0,1. Le surplus de récompense de 0,4 le couvre.", "La politique candidate a le meilleur objectif."),
      state("Forte pénalité", matrix("Calcul avec β = 1",["Récompense","Coût","Objectif"],[["Référence","1","0",mark("1","green")],["Candidate","1,4","1 × 0,5","0,9"]]), "On change seulement β. Le coût monte à 0,5, plus que le surplus de 0,4.", "Les deux politiques et leurs scores sont fixes. Le changement de β inverse leur classement."),
    ],
    insight: "Le KL mesure l’écart des distributions sur les sorties. Le coefficient β traduit cet écart en unités de récompense. L’exemple compare un objectif moyen, sans simuler les pas de PPO.",
    challenge: test("À partir de quel β les deux objectifs sont-ils égaux ?", "On résout 1,4 − 0,5β = 1. L’égalité a lieu à β = 0,8."),
    source: source("RLHF","§ 3.5, objectif régularisé, équation (2)"),
  },
  dpo: {
    simple: "Pour une paire dont on connaît la gagnante, DPO regarde de combien les chances relatives des deux réponses ont changé depuis le modèle de référence. Ce changement fournit directement l’erreur d’apprentissage.",
    real: real("Des paires pour résumer des publications Reddit", "Rafailov et ses collègues évaluent DPO sur TL;DR. La méthode utilise la réponse préférée, celle écartée et les probabilités de la politique de référence figée dans la perte de la paire.", "DPO","§ 4, équation (7), et § 6, Experiments, Tasks et TL;DR"),
    title: "Une réponse peut déjà gagner avant l’ajustement", setup: "A est préférée à B. La référence donne A quatre fois plus probable que B. On fixe β à 1. Il suffit de comparer les rapports A/B de la politique et de la référence.",
    states: [
      state("Politique à 2 contre 1", tokens("Un avantage plus faible que dans la référence", [["Rapport A/B","Politique 2","Référence 4"],["Rapport corrigé","2 ÷ 4",mark("0,5")],["Préférence prédite","0,5 / 1,5",mark("⅓")]]), "La politique favorise encore A en valeur absolue, mais la favorise deux fois moins que la référence. La perte de la paire vaut −ln(1/3).", "La perte est d’environ 1,099 nat."),
      state("Politique à 8 contre 1", tokens("Un avantage renforcé", [["Rapport A/B","Politique 8","Référence 4"],["Rapport corrigé","8 ÷ 4",mark("2")],["Préférence prédite","2 / 3",mark("⅔")]]), "Seul le rapport de la politique change. Avec β = 1, le rapport corrigé r devient r/(1+r) dans la probabilité implicite de préférence.", "La perte tombe à environ 0,405 nat."),
    ],
    insight: "Cette probabilité décrit la comparaison selon le modèle de préférences. Pour avoir la probabilité de générer A, il faut lire directement la distribution de génération.",
    challenge: test("Si politique et référence donnent toutes deux un avantage de 100 contre 1 à A ?", "Le rapport corrigé vaut 1. La préférence implicite vaut donc ½ et la perte ln 2, malgré le fort avantage initial de A."),
    source: source("DPO","§ 4, équations (6) et (7)"),
    code: python("Recalculer une perte DPO pour β = 1", `from math import log
for chances in (2, 8):
    r = chances / 4
    p = r / (1 + r)
    print(f"{p:.3f} {-log(p):.3f}")`, "0.333 1.099\n0.667 0.405", "Les chances sont ici celles des réponses complètes pour le même prompt."),
  },
  distillation: {
    simple: "Un élève peut recevoir toute la distribution d’un enseignant. Il apprend alors aussi quelles réponses alternatives se ressemblent aux yeux de cet enseignant.",
    real: real("Transférer des connaissances sur les chiffres MNIST", "Hinton et ses collègues étudient la distillation sur les images de chiffres, jusqu’à retirer les exemples de 3 du jeu de transfert dans une expérience. Les probabilités attribuées aux classes secondaires continuent de transmettre un signal sur ces classes.", "DISTILL","§ 3, Preliminary experiments on MNIST"),
    title: "Deux élèves d’accord sur le gagnant", setup: "Le maître voit un chiffre et donne 0,7 à huit, 0,2 à trois et 0,1 à un. Les deux élèves donnent 0,7 à huit. On évalue une entropie croisée à température un.",
    states: [
      state("Étiquette huit seule", matrix("Le corrigé dur lit seulement huit",["huit","trois","un","Perte"],[["Élève A","0,7","0,2","0,1","0,357"],["Élève B","0,7","0,1","0,2","0,357"]]), "Les deux élèves donnent la même probabilité à la classe correcte. L’étiquette seule produit donc −ln(0,7) dans les deux cas.", "La notation dure les met à égalité."),
      state("Distribution du maître", matrix("Chaque classe contribue selon son poids",["Poids huit","Poids trois","Poids un","Perte"],[["Maître","0,7","0,2","0,1","—"],["Élève A","0,7","0,2","0,1",mark("0,802")],["Élève B","0,7","0,1","0,2","0,871"]]), "On change seulement le corrigé. La perte pondère chaque −ln(probabilité élève) par la probabilité de cette classe chez le maître.", "Échanger les deux alternatives coûte environ 0,069 nat à B."),
    ],
    insight: "Même l’élève qui reproduit exactement le maître a une entropie croisée positive. La différence avec l’entropie du maître mesure l’écart supplémentaire, appelé divergence KL.",
    challenge: test("Et si le maître partageait sa probabilité restante également entre trois et un ?", "L’échange de ces deux probabilités chez les élèves donnerait la même perte. Le maître ne manifesterait aucune préférence entre ces alternatives."),
    source: source("DISTILL","§ 2, Soft targets, température et distillation"),
    code: python("Comparer deux élèves sur les trois classes", `from math import log
maitre = [0.7, 0.2, 0.1]
for eleve in (maitre, [0.7, 0.1, 0.2]):
    print(f"{-sum(p*log(q) for p, q in zip(maitre, eleve)):.3f}")`, "0.802\n0.871", "La première valeur mesure l’incertitude du maître, la seconde inclut le désaccord."),
  },
  mtp: {
    simple: "Une tête de prédiction lit ce que le réseau a compris jusqu’ici et vise un mot futur. Avec plusieurs têtes, certaines visent directement un mot situé plus loin, depuis le même endroit.",
    real: real("Les horizons de Gloeckle et ses collègues", "Dans la figure 1, un tronc commun alimente des têtes indépendantes. La tête i doit prédire le token en position t+i depuis le contexte arrêté en t. Les auteurs entraînent notamment ces modèles sur du code.", "MTP","§ 2, architecture et équation (2), figure 1"),
    title: "Combien de corrigés trouve-t-on avant la fin ?", setup: "La séquence complète est « la / lune / se / lève ». Pour ce décompte, aucune étiquette ne dépasse la fin et on utilise toutes les paires disponibles pour chaque horizon.",
    states: [
      state("Viser à un pas", matrix("Étiquette attachée à la dernière position lue",["Après la","Après lune","Après se","Après lève"],[["Horizon +1","lune","se","lève",mark("—","muted")]]), "Chacun des trois premiers préfixes a un prochain token dans la séquence.", "On obtient trois cibles de supervision."),
      state("Ajouter un second horizon", matrix("Les nouvelles étiquettes s’arrêtent une case plus tôt",["Après la","Après lune","Après se","Après lève"],[["+1","lune","se","lève","—"],["+2",mark("se"),mark("lève"),"—","—"]]), "La deuxième tête doit prédire se depuis la et lève depuis la lune. Pour les deux derniers préfixes, aucun token n’existe à +2.", "Il y a désormais cinq paires préfixe–cible. Le mot lève apporte un signal depuis deux préfixes différents."),
    ],
    insight: "Chaque cible a une position précise et chaque tête a une distance fixe. Une implémentation qui découpe ou masque autrement aux frontières peut comptabiliser un autre nombre de termes.",
    challenge: test("Ajouter un horizon +3 ferait apparaître quel corrigé ?", "Il reste une seule paire. Depuis la, la troisième position future est lève. Les horizons +1 à +3 donnent alors six paires au total."),
    source: source("MTP","§ 2, objectif de prédiction à plusieurs horizons"),
    code: python("Lister les couples plutôt que les compter à la main", `mots = "la lune se lève".split()
for h in (1, 2, 3):
    print(h, list(zip(mots, mots[h:])))`, "1 [('la', 'lune'), ('lune', 'se'), ('se', 'lève')]\n2 [('la', 'se'), ('lune', 'lève')]\n3 [('la', 'lève')]", "La première colonne d’un couple désigne le dernier mot lu dans le préfixe."),
  },
}
