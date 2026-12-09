import type { CaseStudy } from "./types"
import { plate, caseFrom, hi, lanes, matrix, python, pytorch, ref, state } from "./architecture-schema"

const transformer = (at: string) => ref("ACA-LNG-ATTN", at)
const score = transformer("§3.2.1, équation 1. §5.1, traduction WMT 2014.")

export const attentionCases: Record<string, CaseStudy> = {
  "requete-attention": caseFrom(score, {
    simple: "Dans « le vase bleu », on peut chercher de quel objet on parle ou sa couleur. Une requête est une suite de nombres qui oriente cette recherche. Changer sa direction peut changer la réponse en gardant les sources identiques.",
    application: ["Traduction anglais–allemand du Transformer", "Dans le modèle de Vaswani et al., chaque position de sortie projette son état en une requête. Le produit avec chaque clé détermine comment combiner les informations accessibles."],
    title: "Poser deux questions à la même paire de clés",
    setup: "Dessin construit en deux dimensions. La clé Objet vaut (1, 0), la clé Couleur vaut (0, 1). On isole une tête et on ne change que la requête.",
    states: [
      state("Chercher l’objet", matrix("Poids obtenus avec Q = (√2, 0)", ["Objet", "Couleur"], [["Produit / √2", hi("1"), "0"], ["Poids", hi("0,731"), "0,269"]]), "Le produit avec Objet capte toute la première coordonnée. Après division par √2, les scores valent 1 et 0.", "Le softmax alloue e¹/(e¹+1) du poids à Objet."),
      state("Chercher la couleur", matrix("Poids obtenus avec Q = (0, √2)", ["Objet", "Couleur"], [["Produit / √2", "0", hi("1")], ["Poids", "0,269", hi("0,731")]]), "Tourner la requête échange les produits. Les clés et leurs positions restent fixées.", "La lecture privilégie maintenant Couleur, bien que chaque clé ait gardé sa longueur."),
    ],
    insight: "Les noms Objet et Couleur servent à suivre ce calcul construit. Identifier une telle spécialisation dans un modèle entraîné demande de tester ses projections et ses sorties.",
    transfer: ["Que donne Q = (0, 0) avec ces deux clés visibles ?", "Les deux produits valent zéro. Les deux exponentielles valent un, donc chaque clé reçoit la moitié du poids."],
    code: python("Calculer la ligne de poids", `from math import exp, sqrt
cles = [(1, 0), (0, 1)]
for q in [(sqrt(2), 0), (0, sqrt(2))]:
    scores = [sum(a*b for a, b in zip(q, k))/sqrt(2) for k in cles]
    masses = [exp(s) for s in scores]
    print([round(m/sum(masses), 3) for m in masses])`, "[0.731, 0.269]\n[0.269, 0.731]", "Le dénominateur fait entrer les deux clés dans chacun des poids."),
  }),
  "cle-attention": caseFrom(score, {
    simple: "Une clé décrit comment une source peut être retrouvée. Deux descriptions peuvent avoir la même taille et répondre différemment à la même recherche.",
    application: ["Les clés d’une tête du Transformer", "Dans l’équation 1, chaque colonne du tableau QKᵀ correspond à une clé. Pour une requête donnée, modifier une clé modifie un score brut et la normalisation commune de la ligne."],
    title: "Retourner une clé, suivre les deux poids",
    setup: "Deux sources A et B portent respectivement les valeurs 0 et 10. Largeur de clé 1. La requête vaut +1 et la clé B vaut 0.",
    states: [
      state("Clé A positive", matrix("Compatibilité avec la requête +1", ["A", "B"], [["Clé", hi("+1"), "0"], ["Poids", "0,731", "0,269"]]), "Multiplier les clés par +1 puis normaliser les exponentielles de 1 et 0.", "La sortie vaut environ 0,269 × 10 = 2,69."),
      state("Clé A négative", matrix("Même longueur, direction opposée", ["A", "B"], [["Clé", hi("−1"), "0"], ["Poids", "0,269", hi("0,731")]]), "Remplacer uniquement la clé A par −1. Le score B vaut toujours 0, mais son concurrent a perdu deux points.", "B apporte maintenant environ 7,31 à la sortie."),
    ],
    insight: "Une clé intervient en concurrence avec toutes les autres clés visibles. Son signe peut compter même si sa norme et la valeur qu’elle accompagne restent identiques.",
    transfer: ["Si les deux valeurs valent 10, que devient l’effet sur la sortie ?", "Le classement des clés change toujours, mais toute moyenne pondérée de 10 et 10 vaut 10."],
    code: python("Mesurer le changement de clé et la renormalisation", `from math import exp

for cle_a in (1, -1):
    masses = [exp(cle_a), exp(0)]
    poids = [masse/sum(masses) for masse in masses]
    sortie = poids[0]*0 + poids[1]*10
    print(round(poids[1], 3), round(sortie, 2))`,
      "0.269 2.69\n0.731 7.31", "Le score brut de B vaut 0 dans les deux essais. Le diviseur commun change parce que la clé de A a changé."),
  }),
  "valeur-attention": caseFrom(score, {
    simple: "Le coefficient d’attention indique quelle part prélever. La valeur indique ce que cette part contient. On peut suivre séparément le dosage et le contenu du mélange.",
    application: ["Le produit Attention(Q, K, V)", "Le Transformer applique la matrice des poids normalisés à V. Chaque coordonnée d’une même valeur reçoit le même coefficient, même si les coordonnées ont des signes différents."],
    title: "Changer le contenu d’une source déjà choisie",
    setup: "La tête lit deux sources avec des poids fixés à ¼ et ¾. Les valeurs sont des couples de nombres. On modifie uniquement la seconde coordonnée de B.",
    states: [
      state("Contenu initial", matrix("Contributions à la somme", ["Coord. 1", "Coord. 2"], [["¼ × A (8, 4)", "2", "1"], ["¾ × B (4, 0)", "3", "0"], ["Sortie", hi("5"), hi("1")]]), "Multiplier chaque vecteur par sa part et additionner colonne par colonne.", "La sortie de la tête est (5, 1)."),
      state("Modifier B", matrix("B porte maintenant (4, 8)", ["Coord. 1", "Coord. 2"], [["¼ × A", "2", "1"], ["¾ × B", "3", hi("6")], ["Sortie", "5", hi("7")]]), "La modification +8 traverse la lecture avec le coefficient ¾.", "La seconde coordonnée de sortie augmente de 6. Les scores et la première coordonnée gardent leurs valeurs."),
    ],
    insight: "Des poids d’attention identiques peuvent donner des états différents. Lire les coefficients seuls laisse de côté le contenu effectivement transmis.",
    transfer: ["Si le poids de B tombe à zéro, quel effet aura ce même changement +8 ?", "Aucun sur cette tête à cette position. La contribution supplémentaire sera 0 × 8."],
    code: pytorch("Faire lire deux matrices de valeurs par les mêmes poids", `import torch

poids = torch.tensor([[.25, .75]])
for y_b in (0., 8.):
    valeurs = torch.tensor([[8., 4.], [4., y_b]])
    print((poids @ valeurs).tolist())`,
      "[[5.0, 1.0]]\n[[5.0, 7.0]]", "Avec PyTorch installé, le produit 1 × 2 par 2 × 2 ressemble à celui qui suit le softmax. Changer une colonne des valeurs agit sur une seule coordonnée de sortie."),
  }),
  "tete-attention": caseFrom(score, {
    simple: "Une tête calcule une recette de mélange pour chaque position qui lit. Plusieurs lecteurs peuvent donc tirer des résultats différents des mêmes deux sources.",
    application: ["Une lecture dans le décodeur de traduction", "L’équation d’attention de Vaswani et al. s’applique simultanément à une matrice de requêtes. Le softmax agit séparément sur les clés accessibles de chaque ligne."],
    title: "Une tête, deux lecteurs, deux sorties",
    setup: "Exemple scalaire sans masque. Les clés A, B valent 0 et ln(3), les valeurs associées valent 2 et 10. On change seulement la requête du second lecteur.",
    states: [
      state("Lecteurs identiques", matrix("Poids par lecteur et réponse", ["A", "B", "Sortie"], [["Q₁ = 1", "¼", "¾", hi("8")], ["Q₂ = 1", "¼", "¾", hi("8")]]), "Exponentier les scores 0 et ln(3) donne 1 et 3. Chaque ligne lit (2 + 3 × 10)/4.", "Les deux sorties valent 8 malgré deux positions de lecture."),
      state("Inverser Q₂", matrix("Un lecteur change de direction", ["A", "B", "Sortie"], [["Q₁ = 1", "¼", "¾", "8"], ["Q₂ = −1", hi("¾"), "¼", hi("4")]]), "Sur la seconde ligne les masses deviennent 1 et ⅓. Après normalisation, elles valent ¾ et ¼.", "Le second lecteur obtient ¾ × 2 + ¼ × 10 = 4."),
    ],
    insight: "Calculer les lignes ensemble est une organisation du travail. Chaque requête conserve sa propre normalisation. Ajouter une ligne de requête ne dilue pas les précédentes.",
    transfer: ["Quelle sortie produit une troisième requête égale à zéro ?", "Elle donne deux scores nuls, donc un poids ½ par source et une réponse égale à 6."],
  }),
  "attention-causale": caseFrom(transformer("§3.1 et §3.2.3, masquage du décodeur et décalage d’un token"), {
    simple: "Pour apprendre à compléter « le ciel est… », la position qui doit prédire la suite ne doit pas voir cette suite. Le masque indique quelles cases ont le droit de contribuer à chaque lecture.",
    application: ["Décodage autorégressif en traduction", "Le Transformer décale les entrées de sortie et masque les positions suivantes dans l’auto-attention du décodeur. Il peut ainsi entraîner plusieurs prédictions en parallèle tout en respectant l’ordre temporel."],
    title: "Rendre visible ou invisible la dernière case",
    setup: "Trois positions contiennent les valeurs pédagogiques 2, 4 et 90. Tous les scores autorisés valent zéro. On observe la sortie de la position 2.",
    states: [
      state("Toutes les cases visibles", matrix("Ligne de lecture 2 sans masque", ["1", "2", "3"], [["Valeur", "2", "4", hi("90")], ["Poids", "⅓", "⅓", hi("⅓")]]), "À scores égaux, le softmax répartit le poids sur les trois positions.", "La moyenne vaut (2 + 4 + 90)/3 = 32. Le futur a pesé sur la prédiction."),
      state("Activer la causalité", matrix("Ligne de lecture 2 sous masque", ["1", "2", "3"], [["Score", "0", "0", hi("−∞", "muted")], ["Poids", "½", "½", hi("0", "muted")]]), "Exclure la position 3 avant le softmax. Seules deux exponentielles contribuent au dénominateur.", "La moyenne autorisée vaut (2 + 4)/2 = 3."),
    ],
    insight: "Mettre à zéro le dernier poids après normalisation donnerait ici 2, faute de redistribuer la masse. L’emplacement du masque dans le calcul change donc la réponse.",
    transfer: ["Quel serait l’effet de remplacer 90 par un million dans la dernière case masquée ?", "La sortie de la position 2 resterait 3. Aucun chemin direct de cette ligne ne lit la troisième valeur."],
    code: pytorch("Activer le masque dans PyTorch sur CPU", `import torch
from torch.nn.functional import scaled_dot_product_attention

# Dimensions : lot, tête, positions, largeur.
q = torch.zeros(1, 1, 3, 1)
k = torch.zeros_like(q)
v = torch.tensor([2., 4., 90.]).reshape(1, 1, 3, 1)
for causal in (False, True):
    y = scaled_dot_product_attention(q, k, v, is_causal=causal)
    print(causal, round(y[0, 0, 1, 0].item(), 3))`,
      "False 32.0\nTrue 3.0", "Avec PyTorch installé, les trois valeurs existent dans le même tenseur. Le masque suffit à modifier la deuxième ligne de sortie."),
  }),
  "attention-croisee": caseFrom(transformer("§3.2.3, attention encodeur–décodeur. §5.1, jeux de traduction."), {
    simple: "Pour écrire un mot dans une autre langue, le décodeur peut relire plusieurs morceaux de la phrase de départ. Le lecteur et les mots lus appartiennent à deux suites différentes.",
    application: ["Traduction anglais–français du Transformer", "L’encodeur représente la phrase source entière. Dans la couche d’attention encodeur–décodeur, les requêtes viennent du décodeur et les clés et valeurs viennent de la sortie de l’encodeur."],
    title: "Deux mots produits relisent la même source",
    setup: "Source construite « the red cup ». Chaque colonne représente un état de l’encodeur, avec une valeur scalaire qui sert de trace. Les étiquettes « tasse » et « rouge » nomment les mots à prédire. La requête de chaque ligne vient du préfixe cible déjà fourni. On ajoute une ligne en gardant la première.",
    states: [
      state("Écrire « tasse »", matrix("Une ligne cible et trois colonnes sources", ["the", "red", "cup"], [["Valeur", "0", "4", "8"], ["tasse", "0,1", "0,1", hi("0,8")]]), "Additionner les valeurs de source pondérées par la requête « tasse ». Les poids sont choisis pour l’exercice.", "0,1 × 4 + 0,8 × 8 = 6,8."),
      state("Ajouter « rouge »", matrix("Deux lignes cibles et les mêmes trois sources", ["the", "red", "cup"], [["tasse", "0,1", "0,1", "0,8"], ["rouge", "0,1", hi("0,8"), "0,1"]]), "Ajouter une requête orientée vers la couleur. La matrice passe de 1 × 3 à 2 × 3.", "La nouvelle ligne produit 0,8 × 4 + 0,1 × 8 = 4,0. Le premier résultat reste 6,8."),
    ],
    insight: "La seconde position cible peut relire une position source antérieure à celle que privilégiait la première. Il n’existe ici aucune contrainte imposant une diagonale entre les deux langues.",
    transfer: ["En ajoutant un quatrième token source, quelle dimension augmente ?", "Chaque requête gagne une colonne. La normalisation de chaque ligne peut alors changer, même si les anciennes clés restent identiques."],
  }),
  mha: caseFrom(transformer("§3.2.2, concaténation suivie de Wᴼ. §6.2, tableau 3(A)."), {
    simple: "Deux têtes peuvent examiner la même phrase de deux façons. Pour fabriquer le résultat commun, on place leurs réponses côte à côte puis une matrice apprise les combine.",
    application: ["Les huit têtes du Transformer de base", "Vaswani et al. utilisent huit têtes de dimension 64 dans le modèle de base. La concaténation forme une largeur de 512 avant la projection de sortie. Le tableau 3(A) étudie plusieurs nombres de têtes."],
    title: "Suivre deux réponses dans la projection finale",
    setup: "Modèle réduit. À une même position, la tête A renvoie 2 et B renvoie 5. On garde ces deux lectures et change uniquement le coefficient appliqué à B dans une coordonnée de sortie.",
    states: [
      state("Additionner", lanes("Projection de la concaténation [2, 5]", [["Tête A", "2", "× 1", "2"], ["Tête B", "5", "× 1", "5"], ["Somme", hi("7")]]), "Appliquer la colonne (1, 1) de la matrice de sortie aux deux coordonnées concaténées.", "Les deux contributions entrent avec le même signe."),
      state("Soustraire B", lanes("Autre colonne de projection", [["Tête A", "2", "× 1", "2"], ["Tête B", "5", hi("× −1"), "−5"], ["Somme", hi("−3")]]), "Remplacer le second coefficient par −1. La concaténation porte toujours [2, 5].", "Le changement de signe déplace la sortie de 7 à −3."),
    ],
    insight: "Moyenner les deux têtes avant la projection détruirait leur identité. La projection peut apprendre des combinaisons différentes pour chaque coordonnée du réseau.",
    transfer: ["Que produit cette seconde projection si les deux têtes renvoient 4 ?", "4 − 4 = 0. Deux réponses fortes peuvent s’annuler pour une coordonnée de sortie."],
    code: pytorch("Projeter deux réponses de tête avec PyTorch", `import torch
from torch.nn.functional import linear

tetes = torch.tensor([[2., 5.]])
# Une ligne de poids par coordonnée de sortie.
sortie = linear(tetes, torch.tensor([[1., 1.], [1., -1.]]))
print(sortie.tolist())`,
      "[[7.0, -3.0]]", "Avec PyTorch installé, une seule projection calcule côte à côte la somme et la différence des mêmes réponses de tête."),
  }),
  mqa: caseFrom(ref("ACA-ARCH-MQA", "§3, multi-query attention. §4.1, expérience WMT anglais–allemand."), {
    simple: "Plusieurs lecteurs peuvent consulter les mêmes fiches avec des questions différentes. En MQA, on stocke une seule collection de clés et valeurs pour toutes les têtes d’une couche.",
    application: ["Le décodeur multi-query de Shazeer", "L’article modifie les projections de clés et de valeurs partagées entre les têtes et évalue cette architecture en traduction WMT. Les projections de requêtes restent distinctes."],
    title: "Partager le stockage tout en distinguant les lectures",
    setup: "Deux têtes et trois positions. Chaque paire KV contient une clé et une valeur scalaires. Les deux jeux de KV du témoin sont délibérément identiques.",
    states: [
      state("Deux copies identiques", lanes("KV écrits dans la couche", [["Tête A", "KV₁", "KV₂", "KV₃"], ["Tête B", "KV₁", "KV₂", "KV₃"]]), "En MHA, chaque tête conserve ses trois paires. On compte deux scalaires par paire.", "2 × 3 × 2 = 12 scalaires écrits."),
      state("Une collection partagée", lanes("Les deux têtes utilisent la même collection", [["KV communs", hi("KV₁"), hi("KV₂"), hi("KV₃")], ["Lecteur A", "sa requête", "ses poids"], ["Lecteur B", "sa requête", "ses poids"]]), "Faire pointer les deux lecteurs vers une seule collection identique aux précédentes.", "3 × 2 = 6 scalaires écrits. Chaque tête retrouve exactement ses anciennes valeurs dans ce cas particulier."),
    ],
    insight: "Si les projections KV originales diffèrent, les partager modifie généralement les réponses. Le gain en nombre d’éléments stockés et la qualité du modèle demandent deux vérifications distinctes.",
    transfer: ["Avec quatre têtes et trois positions, combien de scalaires dans le MQA de cet exercice ?", "Toujours 6. Les quatre requêtes entraînent davantage de lectures logiques de la collection commune."],
    code: python("Interroger les mêmes clés dans deux directions", `from math import exp, log

cles = [-log(2), 0, log(2)]
valeurs = [1, 4, 10]
for requete in (1, -1):
    masses = [exp(requete * cle) for cle in cles]
    sortie = sum(m*v for m, v in zip(masses, valeurs))/sum(masses)
    print(requete, round(sortie, 3))`,
      "1 7.0\n-1 3.143", "Les deux têtes utilisent la même collection de trois clés et trois valeurs scalaires. La requête +1 donne davantage de poids à la valeur 10."),
  }),
  gqa: caseFrom(ref("ACA-ARCH-GQA", "§2.2 et figure 2, groupes distincts et projections KV partagées."), {
    simple: "Un groupe de lecteurs partage ses fiches. Un autre groupe peut garder des fiches différentes. Le nombre de groupes fixe combien de fiches distinctes sont conservées à chaque position.",
    application: ["Grouped-query attention de T5.1.1", "La figure 2 d’Ainslie et al. relie chaque groupe de têtes Q à une tête K et une tête V. Aux deux extrêmes, un seul groupe donne MQA et un groupe par requête donne MHA."],
    title: "Répartir quatre requêtes sur deux collections",
    setup: "Largeurs K et V de deux composantes chacune. On observe un seul nouveau token. Seul le nombre de groupes change. La disposition des lignes montre quel groupe écrit une paire.",
    states: [
      state("Quatre groupes", matrix("Une écriture KV par tête", ["Q₁", "Q₂", "Q₃", "Q₄"], [["Groupe KV", "A", "B", "C", "D"]]), "Chaque lettre représente deux vecteurs de deux composantes.", "Quatre groupes écrivent 4 × (2 + 2) = 16 composantes."),
      state("Deux groupes", matrix("Deux requêtes par collection", ["Q₁", "Q₂", "Q₃", "Q₄"], [["Groupe KV", hi("A"), hi("A"), hi("B", "green"), hi("B", "green")]]), "Q₁ et Q₂ interrogent A, Q₃ et Q₄ interrogent B. Chaque paire n’est écrite qu’une fois par token.", "Deux groupes écrivent 8 composantes. Les quatre têtes continuent de calculer quatre réponses."),
    ],
    insight: "Pour T positions, ce nombre est multiplié par T. Une réplication du cache sur plusieurs dispositifs peut augmenter le stockage physique par rapport à ce décompte logique.",
    transfer: ["Quatre requêtes d’un même groupe doivent-elles rendre la même réponse ?", "Elles partagent les mêmes sources. Leurs propres produits Q·K peuvent différer et donner quatre moyennes différentes."],
    code: python("Associer chaque requête à son groupe KV", `tetes_q = 4
largeur = 2
for groupes in (4, 2, 1):
    par_groupe = tetes_q // groupes
    adresses = [q // par_groupe for q in range(tetes_q)]
    elements_kv = groupes * largeur * 2
    print(adresses, elements_kv)`,
      "[0, 1, 2, 3] 16\n[0, 0, 1, 1] 8\n[0, 0, 0, 0] 4", "Les cas extrêmes gardent le même nombre de requêtes et illustrent respectivement MHA et MQA. Le facteur deux du compte représente K et V."),
  }),
  mla: caseFrom(ref("ACA-ARCH-MLA", "DeepSeek-V2, §2.1.2–2.1.3, compression conjointe et clé rotative découplée."), {
    simple: "Si deux grandeurs varient toujours ensemble, un seul nombre peut suffire pour retrouver les deux. MLA apprend des projections pour faire tenir le contenu des clés et des valeurs dans un vecteur plus court.",
    application: ["Cache latent de DeepSeek-V2", "Le modèle conserve une représentation comprimée commune aux clés et aux valeurs. Sa construction découple une partie positionnelle rotative, qui s’ajoute au latent dans l’historique."],
    title: "Reconstruire deux nombres depuis une seule coordonnée",
    setup: "Petit reconstructeur de contenu, sans rotation. Il transforme z en (K,V) = (2z, −z). Pour un token représenté par z = 3, on compare les deux façons de conserver la même information.",
    states: [
      state("Stocker après projection", lanes("Deux coordonnées en mémoire", [["Projection", "z = 3", "2 × 3", hi("K = 6")], ["Projection", "z = 3", "−1 × 3", hi("V = −3")]]), "Conserver séparément les deux résultats calculés.", "Deux scalaires stockés. Une lecture retrouve (6, −3)."),
      state("Stocker avant projection", lanes("Une coordonnée, deux reconstructions", [["Cache", hi("z = 3")], ["Lecture K", "3", "× 2", "6"], ["Lecture V", "3", "× −1", "−3"]]), "Conserver le nombre commun et garder les deux coefficients comme paramètres partagés du modèle.", "Un scalaire par token suffit sur cette droite, car K et V vérifient K = −2V."),
    ],
    insight: "On peut même lire sans reconstruire chaque paire. Ici q × Kⱼ = (2q) × zⱼ. Après le softmax, la somme des aⱼVⱼ vaut −Σⱼ aⱼzⱼ. Le facteur 2 passe du côté de la requête et le signe moins s’applique une fois à la somme. La partie rotative découplée de DeepSeek-V2 suit son propre chemin.",
    transfer: ["Peut-on reconstruire exactement (6, 1) avec ce reconstructeur ?", "K = 6 impose z = 3 et donc V = −3. Cette paire sort de la droite accessible."],
    code: python("Trouver les paires reconstructibles", `for k, v in [(6, -3), (6, 1), (-4, 2)]:
    z = k / 2
    print((k, v), "candidat", z, "exact", -z == v)`,
      "(6, -3) candidat 3.0 exact True\n(6, 1) candidat 3.0 exact False\n(-4, 2) candidat -2.0 exact True", "Fixer K impose le latent ici. Vérifier V permet alors de détecter les informations impossibles à représenter avec ce seul degré de liberté."),
  }),
  dsa: caseFrom(ref("glm-5.3-CFG", "index_topk = 2048 et indexer_types sur les 78 blocs cibles."), {
    simple: "On peut présélectionner des pages avant d’en lire le contenu en détail. Si une page utile manque dans la sélection, la lecture suivante ne peut pas la récupérer par ce chemin.",
    application: ["Attention indexée de GLM 5.3", "La configuration fixe un budget de 2 048 positions pour la sélection et décrit les blocs qui réutilisent des indices. Le budget borne les positions accessibles à la lecture sélective."],
    title: "Une position décisive franchit le seuil",
    setup: "Miniature avec trois pages A, B, C et une seule place de lecture. Leurs valeurs valent 0, 3 et 9. On change seulement le score d’index de C. Les valeurs sont construites.",
    states: [
      state("B arrive première", matrix("Classement de l’index", ["A", "B", "C"], [["Score", "1", hi("4"), "3"], ["Lecture", "—", hi("3"), "—"]]), "Classer les pages et lire la valeur de l’unique gagnante.", "Avec un seul candidat, son poids vaut 1. La sortie est 3."),
      state("C dépasse B", matrix("Nouveau classement", ["A", "B", "C"], [["Score", "1", "4", hi("5")], ["Lecture", "—", "—", hi("9")]]), "Augmenter le score de présélection de C de 3 à 5. Rien ne change dans le contenu des pages.", "L’ensemble lu bascule de {B} à {C}. La sortie devient 9."),
    ],
    insight: "L’indexeur oriente la lecture avant le calcul des poids d’attention principaux. À plusieurs places, l’attention peut encore départager les pages retenues.",
    transfer: ["Si la couche suivante réutilise la liste {C}, sa sortie vaudra-t-elle forcément 9 ?", "Elle lira l’indice C, mais sa propre représentation de cette position peut porter une autre valeur."],
  }),
  qsa: caseFrom(ref("qwen3.8-flash-next-CARD", "Model Overview, Qwen Sparse Attention, 4-token microblocks et top-512."), {
    simple: "On choisit parfois un paquet entier pour accéder à l’un de ses éléments. La sélection des paquets et la pondération de leur contenu opèrent alors à deux échelles.",
    application: ["Microblocs de Qwen 3.8 Flash Next", "La carte fixe un budget de 512 microblocs complets de quatre tokens. Le chemin cible de SGLang y ajoute la fin de séquence quand son microbloc est incomplet. Les valeurs lues viennent des tokens d’origine."],
    realSource: ref("TOPQ-SGL-BLOG", "Qwen Sparse Attention, sélection des 512 blocs complets et ajout des 0 à 3 positions de fin."),
    title: "À budget constant, déplacer le microbloc lu",
    setup: "Miniature à huit positions causales déjà disponibles. Le budget pédagogique est d’un microbloc complet. A contient les positions 1 à 4 et B les positions 5 à 8.",
    states: [
      state("Sélection A", lanes("Positions adressables dans le bloc choisi", [["A · score 8", hi("1"), hi("2"), hi("3"), hi("4")], ["B · score 7", "5", "6", "7", "8"]]), "Conserver le microbloc au meilleur score d’index. Un seul score ouvre quatre positions.", "Les positions 1 à 4 entrent dans la lecture détaillée."),
      state("Sélection B", lanes("Un score modifie quatre candidats", [["A · score 8", "1", "2", "3", "4"], ["B · score 9", hi("5"), hi("6"), hi("7"), hi("8")]]), "Changer seulement le score de B de 7 à 9. Le nombre de paquets et leur taille restent fixés.", "Les positions 5 à 8 sont maintenant admissibles. Leurs poids finaux peuvent être très différents."),
    ],
    insight: "Le regroupement rend la sélection plus compacte mais impose une granularité. Deux détails utiles placés dans deux microblocs différents exigent deux places dans ce modèle réduit.",
    transfer: ["Dans le chemin cible de SGLang, trois microblocs complets sont retenus et un quatrième contient déjà deux tokens. Combien de positions sont lues ?", "3 × 4 + 2 = 14. Douze proviennent des blocs classés et les deux positions visibles du bloc en cours sont ajoutées séparément."],
    code: python("Lister les tokens d’un microbloc retenu", `blocs = [(1, 2, 3, 4), (5, 6, 7, 8)]
for scores in ([8, 7], [8, 9]):
    gagnant = max(range(len(blocs)), key=lambda i: scores[i])
    print("bloc", gagnant, "positions", blocs[gagnant])`,
      "bloc 0 positions (1, 2, 3, 4)\nbloc 1 positions (5, 6, 7, 8)", "La comparaison de deux scores de bloc déplace les quatre positions accessibles en une seule décision."),
  }),
  "fenetre-glissante": caseFrom(ref("gemma-4-31b-it-CFG", "text_config.sliding_window et layer_types, alternance de couches locales et globales."), {
    simple: "Une position peut ne voir directement que ses voisines récentes. Lire un voisin qui a lui-même lu ses voisins permet néanmoins à une information plus ancienne de progresser.",
    application: ["Couches locales de Gemma 4 31B IT", "La configuration donne une fenêtre locale de 1 024 et intercale des couches globales dans la pile texte. Elle distingue ainsi portée d’une lecture locale et chemins disponibles dans toute la pile."],
    title: "Une information franchit deux couches locales",
    setup: "Fenêtre miniature de trois positions, courante incluse. On suit le chemin de la position 1 jusqu’à la position 5. Une case listée indique un accès possible, indépendamment du poids appris.",
    states: [
      state("Une couche", plate("fenetre-0", "Parents directs de la position 5", "Les entrées 3, 4 et 5 alimentent directement la position 5 de la première couche. L’entrée 1 est hors fenêtre."), "Les deux points verts marquent le départ recherché (entrée 1) et la destination (sortie 5). Seules les flèches indiquent un accès. En une couche, elles remontent au plus de deux indices.", "La position 1 est hors de portée directe."),
      state("Deux couches", plate("fenetre-1", "Dépendance à deux couches de distance", "Trajet mis en évidence de l’entrée 1 à la position 3 de la première couche, puis à la position 5 de la seconde."), "Ajouter une seconde couche locale identique. L’état intermédiaire en 3 peut déjà dépendre de 1.", "Le chemin 1 → 3 → 5 couvre un décalage de quatre positions."),
    ],
    insight: "La portée théorique avec L couches identiques vaut au plus 1 + L(W − 1) positions, hors bord de séquence. La présence d’un chemin permet une influence sans garantir sa force.",
    transfer: ["Dans cet exemple, combien de couches locales au minimum pour relier 1 à 6 ?", "Trois. Le déplacement à couvrir vaut 5, chaque couche permet au plus 2, donc il faut arrondir 5/2 vers le haut."],
    code: python("Remonter le graphe des accès locaux", `parents = {5}
for profondeur in range(1, 4):
    parents = {
        source
        for position in parents
        for source in range(max(1, position - 2), position + 1)
    }
    print(profondeur, sorted(parents))`,
      "1 [3, 4, 5]\n2 [1, 2, 3, 4, 5]\n3 [1, 2, 3, 4, 5]", "Les ensembles calculent toutes les positions atteignables même si plusieurs chemins mènent à la même entrée."),
  }),
  "cache-compresse": caseFrom(ref("deepseek-v4-flash-0731-INFER-SRC", "Classes Compressor et Attention, cadence compress_ratio et voie de fenêtre locale."), {
    simple: "Un résumé peut être produit tous les quatre instants même si on lit un nouvel élément à chaque instant. Entre deux résumés, la partie récente reste utile.",
    application: ["Compresseur temporel de DeepSeek V4 Flash 0731", "Le code de référence maintient une fenêtre récente et construit des entrées comprimées à une cadence propre à la couche. Le compresseur appris combine des représentations avec des pondérations."],
    title: "Observer le moment où apparaît une entrée",
    setup: "On suit un compresseur de pas 4 depuis un début aligné. Les groupes dessinés marquent les frontières d’émission. Le contenu exact du résumé dépend des poids et peut incorporer un recouvrement.",
    states: [
      state("Sept tokens reçus", lanes("Une frontière complète", [["Positions", "1–4", hi("5–7", "amber")], ["Émissions cumulées", hi("1 entrée"), "en cours"]]), "Sept divisé par quatre donne un groupe complet et trois positions vers la prochaine frontière.", "Une entrée d’historique comprimé a été émise."),
      state("Huitième token", lanes("La seconde frontière est atteinte", [["Positions", "1–4", hi("5–8")], ["Émissions cumulées", "1 entrée", hi("2 entrées")]]), "Ajouter uniquement la huitième position. La division entière 8 // 4 donne deux.", "Le nombre d’entrées augmente d’une unité pour ce token. À la position 9, il restera égal à deux."),
    ],
    insight: "La cadence détermine combien de représentations apparaissent. La précision numérique de chacune, la fenêtre et les états de calcul du compresseur interviennent aussi dans la mémoire totale.",
    transfer: ["Que vaut la différence entre les comptes à 15 et 17 tokens ?", "17 // 4 − 15 // 4 = 4 − 3 = 1. Une seule nouvelle frontière a été franchie, à 16."],
    code: python("Retrouver les frontières d’émission", `rapport = 4
for longueur in (7, 8, 9, 15, 17):
    entrees, reste = divmod(longueur, rapport)
    print(longueur, entrees, reste)`,
      "7 1 3\n8 2 0\n9 2 1\n15 3 3\n17 4 1", "Le reste indique le nombre de nouveaux tokens depuis la dernière frontière dans ce préfixe aligné."),
  }),
}
