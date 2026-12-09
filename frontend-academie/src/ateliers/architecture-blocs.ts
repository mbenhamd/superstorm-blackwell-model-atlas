import type { CaseStudy } from "./types"
import { plate, bars, caseFrom, hi, lanes, matrix, python, pytorch, ref, state } from "./architecture-schema"

export const blockCases: Record<string, CaseStudy> = {
  ffn: caseFrom(ref("ACA-LNG-ATTN", "§3.3, équation 2, position-wise feed-forward networks."), {
    simple: "Chaque mot est déjà représenté par plusieurs nombres. Un réseau position par position transforme les nombres d’un mot, puis applique la même recette au mot suivant.",
    application: ["FFN dans le Transformer de traduction", "Le modèle de base élargit chaque vecteur de 512 à 2 048 composantes, applique une rectification puis revient à 512. Les poids sont partagés entre les positions d’une couche."],
    title: "Transformer deux mots indépendamment",
    setup: "Réseau miniature à entrée scalaire. La première projection donne (x, −x). ReLU remplace tout nombre négatif par zéro. La dernière projection additionne les deux coordonnées.",
    states: [
      state("Traiter A et B", matrix("Une ligne par position", ["x", "Après ReLU", "Somme"], [["A", "−3", "(0, 3)", hi("3")], ["B", "+2", "(2, 0)", hi("2")]]), "Appliquer les deux projections à chaque ligne avec des poids identiques.", "Cette recette calcule la valeur absolue de chaque entrée."),
      state("Modifier A seulement", matrix("Les mêmes matrices sont réutilisées", ["x", "Après ReLU", "Somme"], [["A", hi("+5"), "(5, 0)", hi("5")], ["B", "+2", "(2, 0)", "2"]]), "Remplacer −3 par 5 à la position A. Aucun produit du FFN ne relie A à B.", "La réponse pour B reste 2. Un échange entre positions aurait besoin d’un autre chemin."),
    ],
    insight: "Sans la rectification intermédiaire, additionner x et −x donnerait zéro partout. L’élargissement fournit ici deux directions et la non-linéarité choisit laquelle conserve le signal.",
    transfer: ["Pour x = −7, quelle composante transporte la sortie ?", "La seconde. (−7, 7) devient (0, 7), puis la somme donne 7."],
    code: pytorch("Faire passer les deux positions dans les mêmes matrices", `import torch

entrees = torch.tensor([[-3.], [2.]])
montee = torch.tensor([[1., -1.]])
descente = torch.tensor([[1.], [1.]])
for a in (-3., 5.):
    entrees[0, 0] = a
    sortie = torch.relu(entrees @ montee) @ descente
    print(sortie.flatten().tolist())`,
      "[3.0, 2.0]\n[5.0, 2.0]", "Avec PyTorch installé, la dimension des lignes représente ici les positions. Aucune matrice du FFN ne multiplie une ligne par une autre."),
  }),
  swiglu: caseFrom(ref("ACA-ARCH-SWIGLU", "§2, équations 5–6 pour SwiGLU. §3, essais dans T5."), {
    simple: "Une branche fabrique un contenu et une autre décide comment le multiplier. Le mot « porte » désigne ici un nombre calculé, qui peut même être négatif.",
    application: ["Variantes de FFN évaluées dans T5", "Shazeer remplace le FFN par deux projections parallèles dont les résultats se multiplient, suivies d’une projection de sortie. L’étude ajuste la largeur interne pour tenir compte de cette troisième matrice."],
    title: "Faire changer de signe un contenu positif",
    setup: "Une seule coordonnée intermédiaire. Le contenu u vaut toujours 4 et la projection finale est l’identité. On change seulement l’entrée g de la porte SiLU(g) = g/(1 + exp(−g)).",
    states: [
      state("Porte positive", plate("swiglu-0", "Sortie de la porte pour g = 1", "Courbe y = 4 × SiLU(g). Le point marqué à g = 1 est à y ≈ 2,924."), "La sigmoïde de 1 vaut environ 0,731. La multiplier par 1 puis par le contenu.", "La contribution transmise est positive."),
      state("Porte négative", plate("swiglu-1", "Sortie de la porte pour g = −1", "Même courbe. À g = −1, la sortie se trouve sous l’axe horizontal à y ≈ −1,076."), "La sigmoïde de −1 vaut environ 0,269. Le facteur g donne un multiplicateur négatif.", "Le même contenu arrive au mélangeur final avec un signe opposé."),
    ],
    insight: "Assimiler cette porte à un simple pourcentage entre zéro et un ferait manquer le changement de signe et l’amplification possible pour une grande valeur positive.",
    transfer: ["Que devient la sortie si u = 0 et g = 100 ?", "Elle vaut zéro. Une grande porte ne crée aucun contenu lorsqu’elle multiplie une branche nulle."],
    code: pytorch("Évaluer SiLU avec PyTorch", `import torch
from torch.nn.functional import silu

g = torch.tensor([1., -1.])
u = torch.tensor([4., 4.])
print([round(y, 3) for y in (silu(g) * u).tolist()])`,
      "[2.924, -1.076]", "Avec PyTorch installé, silu calcule g × sigmoïde(g). La multiplication finale par u se fait coordonnée par coordonnée."),
  }),
  rmsnorm: caseFrom(ref("ACA-ARCH-RMSNORM", "§4, équation 4, puis §4.1, invariance à une remise à l’échelle positive."), {
    simple: "Pour comparer deux profils qui ont la même forme à des amplitudes différentes, on peut diviser tous leurs nombres par une même mesure de taille. Le profil conserve alors ses proportions.",
    application: ["Root Mean Square Layer Normalization", "Zhang et Sennrich évaluent une normalisation par racine de la moyenne des carrés. L’opération garde un gain appris par coordonnée et évite le calcul d’une moyenne à soustraire."],
    title: "Doubler le signal avant la normalisation",
    setup: "Deux composantes, gain (1, 1). On prend ε = 0 pour rendre l’invariance exacte sur ces vecteurs non nuls. La moyenne des carrés divise la somme par deux.",
    states: [
      state("Entrée (0, 2)", lanes("De l’énergie à la sortie", [["Carrés", "0", "4"], ["Moyenne", "2", "racine", "√2"], ["Sortie", "0", hi("√2")]]), "Diviser chaque composante par √2.", "Pour la sortie (0, √2), la moyenne des carrés vaut (0 + 2)/2 = 1."),
      state("Entrée (0, 4)", lanes("Même direction, amplitude doublée", [["Carrés", "0", "16"], ["Moyenne", "8", "racine", "2√2"], ["Sortie", "0", hi("√2")]]), "Doubler l’entrée quadruple la moyenne des carrés et double le diviseur.", "La seconde sortie est identique. Sa moyenne arithmétique demeure positive."),
    ],
    insight: "Le terme ε évite une division par zéro. Dans une implémentation qui l’ajoute avant la racine, son influence devient visible lorsque la moyenne des carrés est très petite.",
    transfer: ["Si le gain de la seconde coordonnée vaut 3, que deviennent les deux résultats ?", "Les deux deviennent (0, 3√2). Le gain appris agit après la mise à l’échelle commune."],
    code: python("Tester l’effet du terme de stabilisation", `from math import sqrt

def normer(x, epsilon):
    diviseur = sqrt(sum(v*v for v in x)/len(x) + epsilon)
    return [round(v/diviseur, 6) for v in x]

for epsilon in (0, 1):
    print(epsilon, normer([0, 2], epsilon), normer([0, 4], epsilon))`,
      "0 [0.0, 1.414214] [0.0, 1.414214]\n1 [0.0, 1.154701] [0.0, 1.333333]", "Le choix volontairement grand de ε rend visible pourquoi l’invariance exacte à l’amplitude dépend de cette constante."),
  }),
  moe: caseFrom(ref("ACA-ARCH-MOE", "§2, équation 1, somme conditionnelle des sorties d’experts. §5.1, expérience de modélisation du langage."), {
    simple: "Un expert est un petit réseau qui transforme un vecteur. Un bloc avec plusieurs experts peut en appeler seulement quelques-uns pour un mot donné puis combiner leurs réponses.",
    application: ["Sparsely-Gated Mixture-of-Experts", "Shazeer et al. introduisent une couche conditionnelle dans des modèles de langage et de traduction. La contribution d’un expert est multipliée par le coefficient fourni par le routeur."],
    title: "Suivre la contribution d’un deuxième expert",
    setup: "Pour le même token, l’expert A renvoie 2 et B renvoie 8. Leurs scores exponentiés valent 3 et 1. On change seulement le nombre k de branches retenues et normalise entre celles-ci.",
    states: [
      state("k = 1", lanes("Seul le meilleur expert est appelé", [["A", hi("retenu"), "1 × 2", hi("2")], ["B", "écarté"]]), "A a la plus grande masse. Après sélection, son coefficient normalisé vaut 1.", "Le mélange renvoie 2."),
      state("k = 2", lanes("Deux résultats pondérés", [["A", "¾ × 2", "1,5"], ["B", "¼ × 8", "2"], ["Somme", hi("3,5")]]), "Répartir la masse totale 4 entre A et B, puis additionner leurs sorties pondérées.", "Le calcul exécute deux experts et la sortie passe à 3,5."),
    ],
    insight: "L’effet d’ouvrir une branche dépend de ce qu’elle retourne et de la normalisation du routage. Le nombre d’experts actifs ne permet pas à lui seul de prédire une amélioration.",
    transfer: ["Si B renvoyait également 2, que changerait l’ouverture de la deuxième branche ?", "Les deux experts seraient calculés, mais ¾ × 2 + ¼ × 2 vaudrait encore 2."],
    code: python("Calculer la contribution des seuls experts retenus", `masses = {"A": 3, "B": 1}
reponses = {"A": 2, "B": 8}
for k in (1, 2):
    retenus = sorted(masses, key=masses.get, reverse=True)[:k]
    total = sum(masses[e] for e in retenus)
    sortie = sum(masses[e]/total * reponses[e] for e in retenus)
    print(retenus, sortie)`,
      "['A'] 2.0\n['A', 'B'] 3.5", "Les masses sont déjà exponentiées dans l’exercice. La somme effectuée après le choix des experts normalise le mélange sur les seules branches admises."),
  }),
  "actif-resident": caseFrom(ref("kimi-k3-CARD", "§2 Model Summary, paramètres totaux, actifs et experts du MoE latent."), {
    simple: "Quatre livres peuvent tenir sur une étagère alors qu’on n’en ouvre qu’un pour répondre. De même, les poids disponibles sur un dispositif et les poids sollicités par un token sont deux quantités qui se comptent séparément.",
    application: ["Experts disponibles dans Kimi K3", "La carte distingue 896 experts routés et 16 experts routés sélectionnés par token. Elle publie séparément les paramètres totaux et actifs, qui incluent aussi d’autres parties du réseau."],
    title: "Compter les poids touchés par un lot",
    setup: "Miniature avec trois experts A, B et C de 2 Mio chacun, présents sur le même dispositif. Chacun des deux tokens choisit exactement un expert. Seul le choix du second token change.",
    states: [
      state("Même expert", bars("Poids experts dans ce scénario", "Mio", 6, [["Pour un token", 2], ["Distincts du lot", 2], ["Résidents", 6, "green"]]), "Les deux tokens utilisent A. L’union des experts appelés contient seulement A.", "Le lot touche 2 Mio de poids différents, même si les deux tokens effectuent un calcul."),
      state("Experts différents", bars("Le second token choisit C", "Mio", 6, [["Pour un token", 2], ["Distincts du lot", 4, "amber"], ["Résidents", 6, "green"]]), "Remplacer le second choix A par C étend l’union à {A,C}.", "Le lot touche désormais 4 Mio différents. La résidence reste 6 Mio selon le placement fixé."),
    ],
    insight: "Ce décompte distingue les tenseurs uniques. Mesurer les octets réellement lus exige aussi de connaître la réutilisation en cache, la distribution et l’implémentation.",
    transfer: ["Un troisième token réutilise C dans le second scénario. Quel compte augmente ?", "Le lot passe de deux à trois évaluations d’expert, toujours une par token. L’union reste {A,C} et les poids distincts du lot restent à 4 Mio."],
  }),
  routeur: caseFrom(ref("ACA-ARCH-MOE", "§2.1, KeepTopK puis softmax du routeur, équations 3–5."), {
    simple: "Le routeur attribue une note à chaque expert. Près de la limite des places disponibles, une toute petite différence peut envoyer le même mot vers un autre calcul.",
    application: ["Routeur clairsemé de Shazeer et al.", "La fonction KeepTopK conserve les k plus grandes entrées et exclut les autres du softmax. L’article étudie aussi un bruit d’entraînement. L’exemple isole le classement déterministe."],
    title: "Faire passer une branche juste au-dessus du seuil",
    setup: "Budget k = 2. Scores bruts construits pour A, B et C. On change seulement le score de C. Les sorties de ces experts pourraient être très différentes.",
    states: [
      state("C troisième", matrix("Deux places disponibles", ["A", "B", "C"], [["Score", "2,00", "1,01", "1,00"], ["Retenu", hi("oui"), hi("oui"), "non"]]), "Trier les scores avant toute pondération. La deuxième place revient à B avec 0,01 d’avance.", "Les indices transmis au calcul sont A et B."),
      state("C deuxième", matrix("Le seuil change de côté", ["A", "B", "C"], [["Score", "2,00", "1,01", hi("1,02")], ["Retenu", hi("oui"), "non", hi("oui")]]), "Ajouter 0,02 au score de C suffit à dépasser B. A garde sa place.", "La sélection devient A et C. Le changement de branche est discret."),
    ],
    insight: "L’écart entre les notes autour du seuil compte pour la stabilité de la sélection. Prédire l’effet sur le résultat exige ensuite les coefficients et les sorties des experts retenus.",
    transfer: ["Si les scores de B et C sont exactement égaux, peut-on nommer le deuxième expert ?", "Il faut connaître la règle de départage. Le classement strict ne distingue plus B et C."],
    code: python("Observer le basculement top-k", `for score_c in (1.00, 1.02):
    scores = {"A": 2.00, "B": 1.01, "C": score_c}
    route = sorted(scores, key=scores.get, reverse=True)[:2]
    print(route)`,
      "['A', 'B']\n['A', 'C']", "Les scores diffèrent sans égalité à la frontière. Le changement de deux centièmes affecte uniquement la deuxième place."),
  }),
  "expert-partage": caseFrom(ref("ACA-ARCH-SHARED", "§3.2, Shared Expert Isolation, formule de combinaison des experts."), {
    simple: "Un calcul commun peut accompagner chaque token tandis qu’un deuxième calcul dépend du routage. Les deux réponses sont ensuite réunies dans le même vecteur.",
    application: ["Branche partagée de DeepSeekMoE", "Les auteurs réservent des experts communs à tous les tokens puis sélectionnent des experts spécialisés. Leur motivation est de limiter la répétition de connaissances communes entre experts routés."],
    title: "Changer la destination sans perdre la branche commune",
    setup: "À entrée fixe, la branche commune renvoie (2, 1). Le routeur pédagogique donne un poids unitaire à un seul expert. A renvoie (3, 0), B renvoie (0, 4).",
    states: [
      state("Destination A", matrix("Addition coordonnée par coordonnée", ["x", "y"], [["Commun", hi("2"), hi("1")], ["Routé A", "3", "0"], ["Total", "5", "1"]]), "Ajouter le résultat de A au vecteur commun.", "Le résultat vaut (5, 1), dont la seconde coordonnée vient entièrement de la branche commune."),
      state("Destination B", matrix("Le routage remplace A par B", ["x", "y"], [["Commun", hi("2"), hi("1")], ["Routé B", "0", "4"], ["Total", "2", "5"]]), "Changer seulement l’indice routé. L’entrée du réseau commun et sa sortie sont identiques.", "Le résultat devient (2, 5). Le premier 2 est toujours fourni par le commun."),
    ],
    insight: "Une branche partagée traite des entrées différentes avec les mêmes poids. Sa sortie peut donc varier d’un token à l’autre, même si son exécution est systématique.",
    transfer: ["Si le routeur sélectionne deux experts, doit-on compter deux fois la contribution commune ?", "Dans la combinaison décrite, le commun est calculé une fois pour le token puis ajouté à la somme routée."],
  }),
  "moe-latent": caseFrom(ref("kimi-k3-CFG", "text_config.hidden_size, routed_expert_hidden_size, moe_intermediate_size."), {
    simple: "On peut envoyer une description raccourcie à plusieurs spécialistes. Les informations effacées en fabriquant cette description sont alors indistinguables pour les spécialistes qui ne voient qu’elle.",
    application: ["Largeurs de la branche routée Kimi K3", "La configuration distingue le flux de 7 168 composantes, l’espace routé de 3 584 et la largeur intermédiaire des experts de 3 072. Ces trois nombres désignent trois endroits du calcul."],
    title: "Deux entrées deviennent indiscernables pour un expert",
    setup: "Projection miniature de deux dimensions vers une, z = x + y. On garde le même expert E(z) = 2z puis la même remontée r ↦ (r, −r). Seule l’entrée change.",
    states: [
      state("Entrée (1, 3)", lanes("Descendre puis remonter", [["Projection", "(1, 3)", "1 + 3", hi("z = 4")], ["Expert", "2 × 4", "8", "(8, −8)"]]), "La somme de deux coordonnées fabrique le seul nombre visible à cette branche routée.", "La contribution reconstruite vaut (8, −8)."),
      state("Entrée (2, 2)", lanes("Une autre entrée partage le même latent", [["Projection", "(2, 2)", "2 + 2", hi("z = 4")], ["Expert", "2 × 4", "8", "(8, −8)"]]), "Déplacer une unité de la seconde coordonnée vers la première. La projection additionne toujours les deux.", "Le même expert produit exactement la même contribution. Un autre chemin du bloc peut encore distinguer les entrées."),
    ],
    insight: "La compression réduit la largeur du travail routé, au prix de deux projections et d’un espace d’entrée restreint. Le rapport de largeurs seul ne décrit ni le coût total ni la qualité.",
    transfer: ["Quelle direction de modification disparaît toujours dans cet exemple ?", "Toute variation (a, −a). Sa somme est nulle, donc elle ne change pas z."],
  }),
  rope: caseFrom(ref("ACA-ARCH-ROPE", "§3.2.1, construction bidimensionnelle et produit des vecteurs tournés."), {
    simple: "Deux flèches tournent selon leur position. Les tourner ensemble conserve l’angle entre elles. Le produit qui mesure leur alignement peut ainsi dépendre de leur distance dans le texte.",
    application: ["RoFormer et les positions relatives", "Su et al. dérivent une rotation appliquée à chaque paire de composantes Q et K. Dans leur produit, les deux angles se soustraient, ce qui encode un déplacement relatif."],
    title: "Déplacer une paire entière d’un cran",
    setup: "On isole la rotation avant application d’un masque. Chaque position avance d’un quart de tour. Q et K ont le même contenu initial (1, 0). On change l’origine absolue tout en conservant un écart de deux positions.",
    states: [
      state("Positions 0 et 2", plate("rope-0", "Deux directions opposées sur le cercle unité", "Q pointe à droite vers (1, 0), K à gauche vers (−1, 0). Le produit vaut −1."), "Le produit scalaire vaut 1 × (−1) + 0 × 0.", "Le score brut vaut −1 pour ces flèches opposées."),
      state("Positions 1 et 3", plate("rope-1", "Tourner les deux flèches d’un même quart de tour", "Q pointe vers le haut, K vers le bas. Leur produit est encore −1."), "Avancer les deux positions de 1 revient à appliquer la même rotation aux deux vecteurs.", "0 × 0 + 1 × (−1) = −1. L’écart de deux positions suffit à expliquer l’égalité."),
    ],
    insight: "Dans un vrai réseau, chaque paire peut avoir une fréquence propre et les contenus peuvent différer. Une seule paire périodique ne permet pas de retrouver toutes les distances.",
    transfer: ["Avec cette fréquence, quel est le score aux positions 0 et 6 ?", "−1 à nouveau. Six quarts de tour correspondent à un tour complet plus un demi-tour."],
    code: python("Vérifier le produit invariant sous un décalage commun", `from math import cos, sin, pi
def vecteur(position):
    angle = position * pi/2
    return (cos(angle), sin(angle))

for i, j in [(0, 2), (1, 3), (0, 6)]:
    produit = sum(a*b for a, b in zip(vecteur(i), vecteur(j)))
    print(i, j, round(produit, 5))`,
      "0 2 -1.0\n1 3 -1.0\n0 6 -1.0", "Le dernier essai montre aussi la périodicité. Un seul plan ne suffit pas pour distinguer tous les écarts."),
  }),
  yarn: caseFrom(ref("ACA-ARCH-YARN", "§3.2, formule d’interpolation NTK-by-parts, et §3.3, température."), {
    simple: "Un cadran rapide distingue deux voisins. Un cadran lent décrit de plus grands déplacements. Pour étendre la portée, YaRN ajuste le rythme différemment selon la bande de fréquence.",
    application: ["Extension des modèles LLaMA et Llama 2", "Peng et al. combinent une interpolation par bande avec un réglage de la température d’attention. Les hautes fréquences peuvent conserver leur résolution locale pendant que les basses fréquences sont ralenties."],
    title: "Suivre deux bandes aux extrêmes de la rampe",
    setup: "Fréquences illustratives exprimées en radians par position. On choisit une paire tout en haut de la bande préservée et une paire tout en bas de la bande interpolée. Comparaison des angles à l’écart Δ = 8.",
    states: [
      state("Facteur 1", matrix("Angles accumulés sur huit positions", ["Vitesse", "Angle"], [["Rapide", "1", "8 rad"], ["Lente", "¼", "2 rad"]]), "Multiplier chaque vitesse de rotation par le déplacement relatif.", "Dans la bande lente, l’angle de référence vaut 2 radians."),
      state("Facteur 4", matrix("Interpolation aux deux extrêmes", ["Vitesse", "Angle"], [["Rapide", "1", "8 rad"], ["Lente", hi("1/16"), hi("½ rad")]]), "Conserver la vitesse rapide. Diviser la vitesse lente par quatre. Le mélange des bandes intermédiaires est omis dans ce dessin.", "La paire lente doit désormais parcourir 32 positions pour accumuler 2 radians."),
    ],
    insight: "Au milieu de la rampe, YaRN mélange les deux vitesses. Pour une fréquence initiale de ½ radian par position et une pondération moitié-moitié, la vitesse devient (½ + ⅛)/2 = 5/16. À huit positions, cela donne 2,5 radians. Cette interpolation ne mesure pas la qualité de rappel.",
    transfer: ["Après extension, l’écart Δ = 32 reproduit-il tous les anciens angles à Δ = 8 ?", "Seulement celui de la paire lente dans cet exemple. La paire rapide atteint 32 radians au lieu de 8."],
  }),
  nope: caseFrom(ref("glm-5.3-flash-CFG", "text_config.mla_use_nope, qk_rope_head_dim et qk_nope_head_dim."), {
    simple: "Une couche peut comparer les contenus directement, sans faire tourner les flèches selon leur position. L’ordre peut encore compter ailleurs, par exemple dans la façon dont les contenus ont été construits.",
    application: ["Branche MLA de GLM 5.3 Flash", "Sa configuration porte mla_use_nope = true, qk_rope_head_dim = 0 et qk_nope_head_dim = 256. Ces champs caractérisent les composantes de la comparaison principale de cette branche."],
    title: "Déplacer une clé à contenu strictement identique",
    setup: "Q = (1, 2), K = (3, 1). On isole le produit brut dans une couche sans rotation ni biais de position et on suppose les deux positions visibles. Les vecteurs sont artificiellement fixés.",
    states: [
      state("Clé à l’indice 1", lanes("Chemin direct dans la comparaison", [["Q", "1", "2"], ["K · indice 1", "3", "1"], ["Produits", "3", "2", hi("somme 5")]]), "Multiplier les coordonnées correspondantes. Aucun angle ni écart d’indice n’entre dans cette opération.", "Le score brut est 5."),
      state("Clé à l’indice 8", lanes("La position change, le contenu est repris", [["Q", "1", "2"], ["K · indice 8", "3", "1"], ["Produits", "3", "2", hi("somme 5")]]), "Déplacer la même clé à une autre position admissible en maintenant ses composantes.", "Le score de cette paire reste 5. Une clé recalculée en contexte pourrait avoir d’autres composantes."),
    ],
    insight: "L’absence d’un terme de position dans ce produit est une propriété locale. Masque causal, récurrence et couches précédentes peuvent transmettre une information d’ordre.",
    transfer: ["Et si la position 8 est future pour cette requête ?", "Le masque causal l’exclut. Le score de contenu brut peut valoir 5 sans que cette clé contribue à la sortie."],
  }),
  "etat-recurrent": caseFrom(ref("ACA-ARCH-GDN", "§2–3, mémoire matricielle et récurrence de la règle delta à porte."), {
    simple: "À chaque signe reçu, une mémoire peut mettre à jour un résumé. Si deux histoires donnent le même résumé, une lecture de ce résumé seul ne peut plus les distinguer.",
    application: ["Mémoire matricielle de Gated DeltaNet", "Yang et al. font évoluer une matrice de taille fixe à chaque étape. Ses coefficients permettent de relire des associations. L’exercice réduit l’état à un scalaire pour rendre visible la perte possible d’information."],
    title: "Deux historiques convergent vers le même état",
    setup: "Règle pédagogique S ← S/2 + x, initialisée à zéro. On change l’ordre et la valeur des entrées en choisissant deux historiques qui se rencontrent au deuxième pas.",
    states: [
      state("Historique A", lanes("Deux mises à jour successives", [["Entrées", "2", "0"], ["État", "0 au départ", "2", hi("1")]]), "La première entrée produit 2. La suivante conserve la moitié de 2 et ajoute zéro.", "Après deux pas il reste le nombre 1."),
      state("Historique B", lanes("Un autre chemin atteint le même état", [["Entrées", "0", "1"], ["État", "0 au départ", "0", hi("1")]]), "Remplacer l’historique par (0, 1). La dernière mise à jour conserve zéro et ajoute 1.", "Le nouvel état vaut aussi 1. Tout futur identique donnera les mêmes états dans cette récurrence."),
    ],
    insight: "Cette collision illustre ce qu’une représentation peut perdre. Les véritables mémoires ont de nombreuses coordonnées, des portes et des règles apprises. Les autres couches peuvent conserver une trace différente.",
    transfer: ["Les deux historiques reçoivent ensuite x = 4. Quelle différence reste observable ici ?", "Aucune dans cet état. Les deux calculent 1/2 + 4 = 4,5."],
    code: python("Construire deux historiques de même état final", `def suivre(observations):
    etat = 0
    trace = []
    for x in observations:
        etat = etat/2 + x
        trace.append(etat)
    return trace

print(suivre([2, 0, 4]))
print(suivre([0, 1, 4]))`,
      "[2.0, 1.0, 4.5]\n[0.0, 1.0, 4.5]", "Dès le deuxième pas, l’unique nombre conservé ne peut plus indiquer lequel des deux préfixes a été reçu."),
  }),
  "etat-convolution": caseFrom(ref("TOPK-LINEAR-PAPER-PIN", "§4, figure 3, convolutions du bloc. §5.2, tableau 1, ablation de la convolution."), {
    simple: "Un filtre peut avoir besoin des observations précédentes pour traiter la prochaine. Quand on interrompt puis reprend une suite, ces observations font partie de ce qu’il faut conserver.",
    application: ["Convolutions courtes de Kimi Linear", "La figure 3 place une convolution sur les chemins des projections du bloc. Le tableau 1 étudie la suppression de cette opération. Son petit historique intervient à côté de la mémoire récurrente."],
    title: "Reprendre un filtre après une coupure",
    setup: "Filtre causal construit yₜ = xₜ − xₜ₋₂. Avant l’interruption, les deux dernières entrées sont 7 puis 4. La prochaine entrée est 9. On change seulement la restauration du tampon.",
    states: [
      state("Tampon restauré", lanes("Fenêtre utile au redémarrage", [["Position", "t−2", "t−1", "t"], ["Entrée", hi("7"), "4", hi("9")], ["Poids", "−1", "0", "+1"]]), "La nouvelle observation utilise la valeur de deux pas plus tôt.", "9 − 7 = 2, exactement comme dans le traitement continu."),
      state("Tampon remis à zéro", lanes("Même nouvelle entrée après restauration incomplète", [["Position", "t−2", "t−1", "t"], ["Entrée", hi("0", "amber"), "0", "9"], ["Poids", "−1", "0", "+1"]]), "Remplacer les deux observations sauvegardées par le remplissage zéro utilisé en début de séquence.", "Le filtre donne 9. La différence de 7 provient uniquement de l’historique manquant."),
    ],
    insight: "Avec un filtre de largeur trois et de pas un, deux anciennes observations suffisent ici. La taille d’un tampon physique peut différer selon la façon dont un moteur effectue ses écritures.",
    transfer: ["Après combien de nouvelles entrées le tampon de ce filtre ne contient-il plus d’ancien échantillon ?", "Après deux nouvelles entrées, les deux positions mémorisées sont nouvelles. Le calcul du troisième pas après reprise utilise uniquement la suite reçue depuis la coupure."],
    code: python("Comparer la reprise continue et la reprise à zéro", `def filtrer(tampon, suite):
    sorties = []
    for x in suite:
        sorties.append(x - tampon[0])
        tampon = [tampon[1], x]
    return sorties

print(filtrer([7, 4], [9, 6, 8]))
print(filtrer([0, 0], [9, 6, 8]))`,
      "[2, 2, -1]\n[9, 6, -1]", "Les deux premières sorties dépendent du tampon initial. Au troisième pas, les deux filtres comparent 8 au même 9."),
  }),
  gdn: caseFrom(ref("ACA-ARCH-GDN", "§3.1, équation 10, règle delta avec oubli scalaire et correction ciblée."), {
    simple: "On peut corriger ce qu’une mémoire prédit déjà. La nouvelle valeur attendue indique une cible, et un coefficient décide quelle fraction de l’écart écrire.",
    application: ["Correction ciblée de Gated DeltaNet", "La règle de Yang et al. combine un oubli de l’état précédent et une correction dans la direction de la clé. Cette décomposition permet de suivre séparément ce qui s’efface et ce qui s’écrit."],
    title: "Réécrire une association en laissant l’autre intacte",
    setup: "Deux clés orthogonales A = (1, 0), B = (0, 1), avec valeurs scalaires. La mémoire prédit A ↦ 6 et B ↦ 3. Pas d’oubli dans cette limite construite. La cible pour A est 2.",
    states: [
      state("Écriture partielle", matrix("β = ½, prédictions après correction", ["A", "B"], [["Avant", "6", "3"], ["Correction", hi("−2"), "0"], ["Après", hi("4"), "3"]]), "L’erreur sur A vaut 2 − 6 = −4. Écrire la moitié de cette erreur le long de la clé A.", "A se rapproche de la cible. La direction B est orthogonale et conserve sa prédiction."),
      state("Écriture complète", matrix("β = 1 à partir du même état initial", ["A", "B"], [["Avant", "6", "3"], ["Correction", hi("−4"), "0"], ["Après", hi("2"), "3"]]), "Changer seulement le coefficient d’écriture. La clé de norme un donne ici une correction exacte à β = 1.", "La lecture de A atteint 2 en un seul pas."),
    ],
    insight: "L’absence d’interférence sur B provient de l’orthogonalité des clés dans ce cas. Une autre clé contenant une composante le long de A serait touchée par la même écriture.",
    transfer: ["Avec β = 0 et la même absence d’oubli, quelle sortie pour A ?", "Toujours 6. Le réseau calcule une erreur de −4, mais la mise à jour lui donne un poids nul."],
    code: python("Écrire une correction sur une clé unitaire", `memoire = [6, 3]
cle = [1, 0]
cible = 2
prediction = sum(s*k for s, k in zip(memoire, cle))
for beta in (0.5, 1):
    delta = beta * (cible - prediction)
    print([s + delta*k for s, k in zip(memoire, cle)])`,
      "[4.0, 3.0]\n[2, 3]", "Chaque essai repart de la même mémoire. Seule la composante alignée avec la clé reçoit la correction."),
  }),
  kda: caseFrom(ref("TOPK-LINEAR-PAPER-PIN", "§3, équation 1, multiplication par Diag(α) avant la correction delta."), {
    simple: "Deux traces peuvent vieillir à des rythmes différents. Une porte diagonale applique un coefficient distinct à chaque direction de la mémoire, avant même d’y écrire la nouveauté.",
    application: ["L’oubli par direction dans Kimi Delta Attention", "Le rapport Kimi Linear place une matrice diagonale devant l’ancien état dans la règle de mise à jour. C’est la différence étudiée ici par rapport à une même atténuation sur toute la tête."],
    title: "Changer la persistance d’une seule trace",
    setup: "État initial (8, 8). On isole l’étape d’oubli avant correction. Pour rendre l’effet visible, deux étapes successives ont les mêmes coefficients et aucune écriture nouvelle (β = 0 dans cet exemple limite).",
    states: [
      state("Même oubli partout", matrix("Portes (½, ½)", ["A", "B"], [["Départ", "8", "8"], ["Un pas", "4", "4"], ["Deux pas", "2", "2"]]), "Multiplier chaque coordonnée deux fois par ½.", "Les deux traces perdent les trois quarts de leur amplitude."),
      state("Oubli propre à B", matrix("Portes (½, ¼)", ["A", "B"], [["Départ", "8", "8"], ["Un pas", "4", hi("2")], ["Deux pas", "2", hi("0,5")]]), "Changer seulement la porte de B. Après deux pas elle applique (¼)².", "A conserve 2 et B seulement 0,5. A est quatre fois plus grande au moment de la lecture."),
    ],
    insight: "Le produit des portes au fil du temps détermine la persistance avant les autres écritures. En présence de corrections, les clés peuvent modifier ces mêmes directions.",
    transfer: ["Quel poids de mémoire ancienne reste sur B au troisième pas avec une porte ¼ ?", "La fraction est (¼)³ = 1/64. À partir de 8, il reste 0,125 avant toute nouvelle écriture."],
  }),
  mhc: caseFrom(ref("ACA-ARCH-MHC", "§4.1–4.2, mélange résiduel bistochastique et projection par Sinkhorn–Knopp."), {
    simple: "Un mélange peut envoyer une partie de chaque flux vers les autres. Si chaque ligne et chaque colonne distribue une unité au total, le mélange seul préserve la somme des signaux.",
    application: ["Connexions résiduelles contraintes de mHC", "Xie et al. contraignent la matrice du chemin résiduel à être bistochastique. Leur algorithme approche la contrainte par normalisations successives. Les projections de lecture et de réinjection jouent d’autres rôles."],
    title: "Déceler une duplication dans la matrice",
    setup: "Deux flux scalaires, 12 et 0. Une ligne correspond à un destinataire. On isole la multiplication par la matrice, sans ajout de sous-bloc.",
    states: [
      state("Colonnes déséquilibrées", matrix("Chaque ligne somme déjà à 1", ["Flux A", "Flux B", "Sortie"], [["Vers A", "¾", "¼", "9"], ["Vers B", "¾", "¼", "9"], ["Sommes colonnes", hi("1,5", "amber"), "0,5", "18 au total"]]), "Les deux destinataires prélèvent chacun trois quarts du même flux A.", "Bien que chaque sortie soit une moyenne, leur total atteint 18."),
      state("Mélange bistochastique", matrix("Un autre choix de seconde ligne", ["Flux A", "Flux B", "Sortie"], [["Vers A", "¾", "¼", "9"], ["Vers B", hi("¼"), hi("¾"), "3"], ["Sommes colonnes", "1", "1", hi("12 au total")]]), "Remplacer la seconde ligne pour que chaque colonne distribue en tout une unité.", "La somme des sorties retrouve 12. Le dessin donne une matrice admissible, sans simuler les itérations de Sinkhorn."),
    ],
    insight: "Les lignes bornent séparément les sorties entre les valeurs extrêmes. Les colonnes imposent la conservation de leur somme pour cette branche. Ajouter une sortie de sous-bloc peut ensuite changer cette somme.",
    transfer: ["Avec des entrées (5, 5), quelle matrice de cet exercice permet de détecter le déséquilibre ?", "Aucune par ce seul essai. Toute matrice dont les lignes somment à un renvoie (5, 5) pour une entrée constante."],
    code: python("Contrôler les deux contraintes de la matrice", `flux = [12, 0]
for m in ([[.75, .25], [.75, .25]], [[.75, .25], [.25, .75]]):
    sortie = [sum(a*b for a, b in zip(ligne, flux)) for ligne in m]
    print("colonnes", [sum(c) for c in zip(*m)])
    print("sortie", sortie, "total", sum(sortie))`,
      "colonnes [1.5, 0.5]\nsortie [9.0, 9.0] total 18.0\ncolonnes [1.0, 1.0]\nsortie [9.0, 3.0] total 12.0", "Pour une matrice agissant sur un vecteur colonne, les sommes de colonnes contrôlent la somme des sorties."),
  }),
  ple: caseFrom(ref("qwen3.8-flash-next-CFG", "text_config.ple_layer_ids, ngram_size, heads_per_ngram et ple_embed_dim."), {
    simple: "« Pomme de terre » et « tas de terre » finissent par la même paire de mots. Une table peut recevoir à la fois un indice du couple final et un indice du triplet, afin d’apporter deux niveaux de contexte lexical.",
    application: ["Table PLE dans Qwen 3.8 Flash Next", "Le champ ple_layer_ids vaut [2]. L’initialisation du bloc dans vLLM compare layer_idx + 1 à cette liste, d’où une PLE au deuxième bloc, à l’indice 1. Avec huit lectures par ordre et 160 composantes par ligne, le contenu concaténé compte 2 560 composantes."],
    realSource: ref("RR-QWEN-VLLM-PIN-NVIDIA", "Initialisation du bloc Qwen4Exp, lignes 218–225, convention layer_idx + 1 pour ple_layer_ids."),
    title: "Remplacer le premier token d’un triplet",
    setup: "Identifiants construits pour trois positions. Pour voir le calcul, employer h(a,b) = (10a+b) modulo 7 et h(a,b,c) = (100a+10b+c) modulo 7. Ces deux hachages miniatures sont propres à l’exercice.",
    states: [
      state("Suite 1, 2, 3", lanes("Adresses au dernier token", [["Couple (2,3)", "23 modulo 7", hi("ligne 2")], ["Triplet (1,2,3)", "123 modulo 7", hi("ligne 4")]]), "Le couple utilise les deux dernières positions. Le triplet inclut aussi le premier identifiant.", "On consulte une ligne de chacune des deux tables illustrées."),
      state("Suite 4, 2, 3", lanes("Une seule adresse change", [["Couple (2,3)", "23 modulo 7", "ligne 2"], ["Triplet (4,2,3)", "423 modulo 7", hi("ligne 3")]]), "Remplacer 1 par 4 dans le plus ancien token. Le couple conserve exactement la même entrée.", "La lecture du triplet se déplace vers la ligne 3, tandis que celle du couple est réutilisable."),
    ],
    insight: "Des motifs différents peuvent partager une adresse après hachage. Les différentes têtes et longueurs fournissent plusieurs indices appris. Le coût d’une lecture par token ne donne pas la taille totale des tables.",
    transfer: ["Remplacer 1 par 8 dans le triplet initial change-t-il l’adresse de cet exemple ?", "Non. 823 − 123 = 700 est divisible par 7. Les deux triplets entrent en collision pour ce hachage."],
    code: python("Reproduire un changement et une collision", `def adresse(ids):
    resultat = 0
    for identifiant in ids:
        resultat = (10 * resultat + identifiant) % 7
    return resultat

for debut in [1, 4, 8]:
    suite = [debut, 2, 3]
    print(suite, adresse(suite[-2:]), adresse(suite))`,
      "[1, 2, 3] 2 4\n[4, 2, 3] 2 3\n[8, 2, 3] 2 4", "Le petit modulo explique la collision. Cette fonction est celle du dessin pédagogique, distincte des hachages de l’implémentation Qwen."),
  }),
  engram: caseFrom(ref("deepseek-v4.1-flash-1017-INFER-SRC", "Classe Engram.forward, gate.masked_fill, et construction d’engram_mask pour les positions image."), {
    simple: "Une suite courte de mots peut retrouver une information apprise dans une table. Une porte règle la quantité ajoutée au contexte courant. Certaines positions peuvent fermer complètement cette voie.",
    application: ["Masque des positions image dans DeepSeek V4.1 Flash 1017", "La référence utilise le complément du masque image pour Engram. Dans Engram.forward, la porte est mise à zéro aux positions exclues avant l’addition de la valeur au flux."],
    title: "Isoler l’effet du masque sur une écriture",
    setup: "Exercice sur la dernière addition du code, après calcul du hachage et de la porte. Une composante du flux vaut 3, la valeur projetée vaut 8 et la porte calculée vaut ¼. On bascule uniquement le masque.",
    states: [
      state("Position admise", lanes("Écriture dans le flux", [["Valeur", "8", "× ¼", hi("+2")], ["Flux", "3", "+ 2", hi("5")]]), "La porte calculée passe le contrôle du masque. L’addition conserve une fraction de la valeur retrouvée.", "La composante finale vaut 5."),
      state("Position exclue", lanes("Le masque ferme la porte", [["Porte", "¼", hi("masque → 0")], ["Flux", "3", "+ 0 × 8", hi("3")]]), "Mettre la porte à zéro juste avant l’addition, comme le fait la référence pour une position image.", "Cette voie d’écriture laisse le flux à 3."),
    ],
    insight: "La présence d’une grande table de poids ne signifie pas que chaque position reçoit une contribution. Le masque décide de l’admissibilité et la porte tient aussi compte de l’accord entre la clé projetée et le flux.",
    transfer: ["Si l’on double la valeur à 16 dans la position exclue, que devient le résultat ?", "Il reste 3. La multiplication par la porte masquée annule toute valeur finie."],
  }),
}
