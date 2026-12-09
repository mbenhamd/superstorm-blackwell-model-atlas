import type { CaseStudy } from "./types"
import { bars, mark, matrix, python, real, source, state, test, time, tokens } from "./language-format"

export const textCases: Record<string, CaseStudy> = {
  octet: {
    simple: "Le navigateur dessine des lettres. Le fichier conserve des nombres entre 0 et 255, les octets. En UTF-8, le nombre d’octets varie d’un caractère à l’autre.",
    real: real("Les sept octets du RFC 3629", "La section 7 encode successivement A, le signe ≢, la lettre grecque Α et le point. Les quatre points de code occupent respectivement un, trois, deux et un octet.", "UTF8", "§ 7, premier exemple, U+0041 U+2262 U+0391 U+002E"),
    title: "Pourquoi « café » peut-il occuper deux tailles ?", setup: "On ne change que la représentation Unicode de la dernière lettre. Chaque case hexadécimale représente un octet.",
    states: [
      state("Accent composé", tokens("Le é possède son propre numéro Unicode", [["Texte", "c","a","f",mark("é")],["Octets","63","61","66",mark("C3"),mark("A9")]]), "UTF-8 encode U+00E9 sur deux octets. Les trois lettres ASCII occupent chacune un octet.", "Quatre points de code, cinq octets."),
      state("Accent séparé", tokens("Le signe combinant suit la lettre e", [["Texte","c","a","f",mark("e"),mark("◌́")],["Octets","63","61","66",mark("65"),mark("CC"),mark("81")]]), "On encode un e ordinaire puis U+0301, l’accent aigu combinant. Le cercle pointillé sert seulement à montrer l’accent.", "Cinq points de code, six octets. Les deux chaînes peuvent afficher le même mot."),
    ],
    insight: "Comparer les octets avant une normalisation Unicode distingue ces deux écritures. La forme NFC les ramène ici à la même chaîne avant tokenisation.",
    challenge: test("Peut-on découper les cinq octets de la première version juste après C3 et décoder chaque moitié en UTF-8 ?", "Non. C3 annonce une suite de deux octets. Une coupure à cet endroit sépare la lettre é en deux fragments incomplets."),
    source: source("UTF8", "§ 3, tableau des séquences UTF-8 et § 10, normalisation"),
    code: python("Compter les octets d’une même inscription", `import unicodedata
for forme in ("NFC", "NFD"):
    texte = unicodedata.normalize(forme, "café")
    print(forme, len(texte), texte.encode().hex(" "))`, "NFC 4 63 61 66 c3 a9\nNFD 5 63 61 66 65 cc 81", "len compte les points de code d’une chaîne Python. hex montre chaque octet après encodage."),
  },
  token: {
    simple: "Un token occupe une case de la séquence lue par le modèle. Une même pièce du vocabulaire peut remplir plusieurs cases.",
    real: real("Une ligne réellement encodée par Qwen3", "Le guide Tokenizers montre que la salutation anglaise « Hello, world! » donne quatre identifiants. La virgule et le point d’exclamation occupent chacun une position. L’espace précédent appartient à la pièce correspondant à world.", "TOK", "What is a tokenizer?, exemple Hello, world!"),
    title: "Découper le refrain « la la ! »", setup: "Notre inventaire miniature contient la, ␠la, ␠ et !. Le signe ␠ rend un espace visible. À chaque position on choisit la pièce disponible la plus longue.",
    states: [
      state("Avec espace avant « ! »", tokens("Deux « la », un signe de ponctuation, quatre pièces", [["Texte","la","␠la","␠","!"],["Position","0","1","2","3"]]), "Après le deuxième la, l’espace suivi de ! ne commence aucune pièce longue. Le lecteur prend donc l’espace seul puis !.", "On doit réaliser quatre lectures de la table d’entrée."),
      state("Sans cet espace", tokens("Le point d’exclamation remonte d’une case", [["Texte","la","␠la",mark("!")],["Position","0","1",mark("2")]]), "Supprimer seulement l’espace devant ! retire sa pièce. Le même symbole de ponctuation garde son identifiant.", "Le refrain occupe désormais trois positions."),
    ],
    insight: "Un espace peut voyager avec le mot qui suit, ou compter seul. Le choix dépend des règles de ce tokeniseur.",
    challenge: test("Quel segment change si le refrain commence lui-même par un espace ?", "Le premier la devient ␠la. Dans ce petit inventaire, le début change d’identité et conserve une seule position."),
    source: source("TOK","What is a tokenizer? et Model"),
  },
  "sous-mot": {
    simple: "Une pièce apprise sur plusieurs mots peut resservir dans un mot inédit. Le modèle reçoit alors plusieurs positions pour ce seul mot.",
    real: real("Un mot anglais absent de la liste d’entraînement", "Sennrich et ses collègues apprennent des fusions sur low, lowest, newer et wider. Leurs règles permettent ensuite de découper lower en low et er avec la marque de fin du mot.", "BPE", "§ 3.2, figure 1 et exemple de lower au test"),
    title: "Écrire « replanter » avec des pièces déjà connues", setup: "Le jeu dispose des pièces re, plant, er, e et r. Le lecteur privilégie la pièce la plus longue. Le mot complet manque dans les deux essais.",
    states: [
      state("Terminaison disponible", tokens("Un seul morceau pour le son final", [["Mot","replanter"],["Lecture","re","plant",mark("er")],["Longueur","2 lettres","5 lettres","2 lettres"]]), "Les trois pièces couvrent le mot, de sa première à sa dernière lettre. Le lecteur a déjà rencontré er dans chanter.", "Trois positions suffisent pour un mot entier inédit."),
      state("Pièce er retirée", tokens("Deux pièces plus courtes couvrent la même fin", [["Mot","replanter"],["Lecture","re","plant",mark("e"),mark("r")]]), "On retire seulement er de l’inventaire. Comme e et r y figurent toujours, le lecteur peut continuer.", "La couverture est conservée au prix d’une position supplémentaire."),
    ],
    insight: "Des pièces courtes étendent la couverture. Des pièces longues réduisent la longueur de séquence quand elles correspondent au texte. Les frontières obtenues dépendent du corpus et de l’algorithme.",
    challenge: test("Si l’on ajoute « planter » et conserve la règle de la pièce la plus longue, combien de positions faut-il ?", "Deux. Après re, planter couvre tout le reste et gagne sur plant."),
    source: source("BPE", "§ 2 et § 3.2, composition de mots par unités déjà apprises"),
    code: python("Découper le même mot avant et après le retrait d’une pièce", `def segmenter(mot, pieces):
    resultat = []
    while mot:
        candidats = [p for p in pieces if mot.startswith(p)]
        piece = max(candidats, key=len)
        resultat.append(piece)
        mot = mot[len(piece):]
    return resultat

pieces = {"re", "plant", "er", "e", "r"}
print(segmenter("replanter", pieces))
print(segmenter("replanter", pieces - {"er"}))`, "['re', 'plant', 'er']\n['re', 'plant', 'e', 'r']", "La boucle choisit la plus longue pièce disponible à gauche. Ce mot est entièrement couvert. BPE, dans la leçon suivante, peut découper le même mot autrement car il suit les priorités de fusion apprises."),
  },
  bpe: {
    simple: "BPE apprend quelles pièces voisines coller ensemble. Une règle apprise tôt a priorité quand deux collages se disputent la même lettre.",
    real: real("Le dictionnaire de démonstration de Sennrich", "La figure 1 suit les fusions effectivement apprises sur un petit dictionnaire pondéré. L’algorithme 1 compte les voisinages en tenant compte du nombre d’occurrences de chaque mot.", "BPE", "§ 3.2, algorithme 1 et figure 1"),
    title: "Deux collages possibles dans « lac »", setup: "Corpus miniature, sans marque de fin pour ce calcul. On apprend une seule fusion. Chaque occurrence de lac contribue une fois à l·a et à a·c.",
    states: [
      state("Deux occurrences de la", matrix("Compter les voisinages avant de fusionner", ["lac × 1","la × 2","ac × 1","Total"], [["l · a","1","2","0",mark("3")],["a · c","1","0","1","2"]]), "La paire l·a remporte le comptage. En test, on remplace les deux premières lettres de lac par la.", "Nouvelle lecture de lac → [la, c]."),
      state("Trois occurrences de ac", matrix("Le corpus donne la priorité à l’autre paire", ["lac × 1","la × 2","ac × 3","Total"], [["l · a","1","2","0","3"],["a · c","1","0","3",mark("4")]]), "Seule la fréquence de ac change. a·c est désormais la paire la plus fréquente et absorbe le a dans la nouvelle pièce.", "Le même lac devient [l, ac] après apprentissage de cette autre règle."),
    ],
    insight: "Les coupures d’un mot dépendent aussi de mots rencontrés ailleurs. À l’encodage on rejoue les règles apprises sur le corpus.",
    challenge: test("Avec deux occurrences de ac, peut-on prédire la première fusion à partir des fréquences seules ?", "Les deux paires totalisent trois. Il faut connaître la règle utilisée pour départager les ex æquo."),
    source: source("BPE","§ 3.2, apprentissage des fusions et segmentation de test"),
    code: python("Compter les paires dans les deux corpus", `from collections import Counter
for ac in (1, 3):
    paires = Counter()
    for mot, nombre in {"lac": 1, "la": 2, "ac": ac}.items():
        for gauche, droite in zip(mot, mot[1:]):
            paires[gauche + droite] += nombre
    print(paires["la"], paires["ac"])`, "3 2\n3 4", "Les comptes s’additionnent sur les occurrences, même si on stocke chaque mot une seule fois."),
  },
  tokeniseur: {
    simple: "Le tokeniseur prépare le texte, le coupe puis remplace chaque pièce par un numéro. Une distinction effacée à la première étape ne peut plus être retrouvée à partir des numéros.",
    real: real("La normalisation dans Hugging Face Tokenizers", "Le guide illustre le retrait des accents par café devenu cafe. Il décrit aussi la mise en minuscules et explique que la préparation précède la segmentation.", "TOK","The tokenization pipeline, Normalization"),
    title: "Le café et le café sans accent dans le dictionnaire", setup: "Dans ce petit dictionnaire, cafe vaut 2 et café vaut 8. On traite les deux inscriptions avec le même dictionnaire.",
    states: [
      state("Garder les accents", matrix("Deux entrées restent distinctes", ["Après préparation","Numéro"],[["café","café",mark("8")],["cafe","cafe","2"]]), "Chaque inscription correspond directement à sa ligne. On peut reconstituer les deux graphies à partir de la sortie.", "Les deux chaînes donnent deux numéros différents."),
      state("Retirer les accents", matrix("Les chemins convergent avant la recherche", ["Après préparation","Numéro"],[["café",mark("cafe"),mark("2")],["cafe","cafe","2"]]), "On décompose les caractères puis on retire les accents combinants avant de consulter la table. Le dictionnaire possède encore la ligne 8.", "Les deux inscriptions donnent 2. Un décodeur recevant 2 ignore laquelle a été tapée."),
    ],
    insight: "Ce choix peut réunir des variantes orthographiques ou effacer une distinction de sens, par exemple entre sur et sûr. La réversibilité se décide à chaque étape.",
    challenge: test("Dans ce pipeline, suffirait-il d’ajouter une ligne « café » au dictionnaire consulté après normalisation ?", "La ligne existe déjà et la recherche reçoit cafe dans les deux cas. Hugging Face Tokenizers permet aussi de déclarer un token ajouté avec normalized=False. Il peut alors reconnaître littéralement « café » dans le texte brut, avant le retrait de l’accent."),
    source: source("TOK", "Extraction of added tokens, Normalization, Pre-tokenization, Model et Decoding"),
    code: python("Inspecter le texte qui atteint le dictionnaire", `import unicodedata
vocab = {"cafe": 2, "café": 8}
for texte in ("café", "cafe"):
    nfd = unicodedata.normalize("NFD", texte)
    simple = "".join(c for c in nfd if not unicodedata.combining(c))
    print(texte, vocab[texte], simple, vocab[simple])`, "café 8 cafe 2\ncafe 2 cafe 2", "La colonne du milieu révèle la chaîne après normalisation dans cet exemple français."),
  },
  vocabulaire: {
    simple: "Le vocabulaire est la liste des symboles possibles. L’agrandir peut raccourcir les phrases courantes et augmente le nombre de symboles auxquels la sortie doit attribuer un score.",
    real: real("Une liste partagée pour traduire de l’anglais en allemand", "Sur WMT 2014 anglais–allemand, le Transformer emploie environ 37 000 tokens dans un vocabulaire commun à la source et à la cible. Les auteurs partagent aussi les poids des tables d’entrée et de la transformation précédant le softmax.", "ATTN","§ 3.4 et § 5.1, vocabulaire BPE anglais–allemand"),
    title: "Une ligne de plus pour « bonjour »", setup: "Petit modèle à entrée et sortie partageant une seule table. Chaque symbole possède deux coordonnées. Le texte comporte deux occurrences du mot bonjour.",
    states: [
      state("Six symboles", tokens("Le mot occupe deux positions", [["Texte","bon","jour","bon","jour"],["Table","6 lignes","× 2","= 12 valeurs"],["Par position","6 scores"]]), "En l’absence d’une pièce complète, chaque occurrence utilise bon puis jour.", "Quatre positions dans l’entrée, six candidats à chaque décision."),
      state("Sept symboles", tokens("L’ajout réduit la longueur de la phrase", [["Texte",mark("bonjour"),mark("bonjour")],["Table","7 lignes","× 2",mark("= 14 valeurs")],["Par position",mark("7 scores")]]), "On ajoute bonjour et la segmentation miniature le choisit. La table commune gagne une seule ligne.", "Deux positions dans l’entrée, sept candidats à chaque décision."),
    ],
    insight: "La taille de la table et la longueur de cette phrase évoluent en sens opposés. Les coûts dépendent aussi de la fréquence du nouveau symbole et du coût par position.",
    challenge: test("Dupliquer cette phrase change-t-il les quatorze valeurs stockées ?", "Non. La table se réutilise pour toutes les occurrences. Le nombre de positions à traiter double."),
    source: source("ATTN", "§ 3.4, poids partagés entre embeddings et sortie"),
    code: python("Compter pièces lues, valeurs stockées et scores produits", `base = {"bon", "jour", "fin", "la", "mer", "sel"}
for vocab in (base, base | {"bonjour"}):
    mot = ["bonjour"] if "bonjour" in vocab else ["bon", "jour"]
    entree = mot * 2
    parametres = len(vocab) * 2
    scores = len(entree) * len(vocab)
    print(entree, parametres, scores)`, "['bon', 'jour', 'bon', 'jour'] 12 24\n['bonjour', 'bonjour'] 14 14", "La dernière colonne compte les scores si la tête traite toutes les positions. Ce nombre et la taille de la table décrivent deux coûts différents."),
  },
  "identifiant-token": {
    simple: "Un identifiant fonctionne comme un numéro de ligne. Pour lire le bon vecteur, la table et le dictionnaire doivent donner le même sens à ce numéro.",
    real: real("Les adresses de quatre pièces dans Qwen3", "Le guide Tokenizers donne 9707 à Hello, 11 à la virgule, 1879 à la pièce portant l’espace suivi de world et 0 à !. Dans cet exemple précis, le numéro zéro désigne donc une vraie ponctuation.", "TOK","What is a tokenizer?, exemple avec les identifiants de Qwen3"),
    title: "Aligner un dictionnaire avec sa table", setup: "On encode « thé ». Le dictionnaire révisé lui donne l’adresse 0. La coordonnée en colonne représente ici une valeur inventée, simplement pour observer la lecture.",
    states: [
      state("Ancienne table", matrix("Quel objet se trouve réellement à l’adresse 0 ?", ["Symbole de la table","Valeur"], [["Ligne 0",mark("sel","amber"),"−2"],["Ligne 1","thé","+5"]]), "La couche lit la ligne 0, car c’est le seul renseignement transmis par le tokeniseur.", "La valeur −2 voyage dans le réseau pour le mot thé."),
      state("Lignes réalignées", matrix("Les lignes suivent le nouveau dictionnaire", ["Symbole de la table","Valeur"], [["Ligne 0",mark("thé","green"),"+5"],["Ligne 1","sel","−2"]]), "On échange les deux lignes, en transportant avec chaque symbole sa valeur apprise. L’identifiant transmis reste 0.", "Le mot thé retrouve sa valeur +5."),
    ],
    insight: "Deux fichiers peuvent posséder le même nombre de lignes et réussir la vérification des dimensions tout en échangeant le sens des tokens.",
    challenge: test("Si la tête de sortie utilise une table séparée, que faut-il aussi réaligner ?", "Ses lignes de scores, et ses biais par symbole s’il y en a. Sinon le modèle peut recevoir thé correctement et émettre l’ancien identifiant pour thé."),
    source: source("GPT","§ 3.1, équation (2), correspondance entre E et les logits"),
    code: python("Rejouer une lecture avec les deux tables", `dictionnaire = {"thé": 0, "sel": 1}
ancienne_table = [-2, 5]
nouvelle_table = [5, -2]
texte = ["thé", "sel", "thé"]
ids = [dictionnaire[mot] for mot in texte]
print(ids)
for table in (ancienne_table, nouvelle_table):
    print([table[i] for i in ids])`, "[0, 1, 0]\n[-2, 5, -2]\n[5, -2, 5]", "La liste des identifiants reste fixe. L’essai isole la table utilisée quand ces adresses sont lues."),
  },
  "tokens-speciaux": {
    simple: "Un marqueur délimite les parties d’un message. Son emplacement dit au modèle où finit une phrase et où commence la suivante.",
    real: real("La paire de phrases publiée avec BERT", "Dans la figure 2, [CLS] précède une phrase sur un chien. Un premier [SEP] termine ce segment. Le second suit les pièces de la phrase suivante. La figure montre aussi à quel segment appartient chaque marqueur.", "BERT","§ 3, Input/Output Representations, figure 2"),
    title: "Déplacer la frontière sans changer les mots", setup: "On prépare les mots « demain matin pluie » pour l’entrée BERT à deux segments. A et B désignent deux vecteurs appris qui signalent le segment.",
    states: [
      state("Après demain", tokens("Le groupe matin pluie appartient à B", [["Entrée","[CLS]","demain",mark("[SEP]"),"matin","pluie","[SEP]"],["Segment","A","A","A",mark("B"),"B","B"]]), "Le premier [SEP] clôt A. Le mot qui suit reçoit le signal de segment B.", "La représentation de matin contient le vecteur B."),
      state("Après matin", tokens("Le mot matin rejoint A", [["Entrée","[CLS]","demain","matin",mark("[SEP]"),"pluie","[SEP]"],["Segment","A","A",mark("A"),"A","B","B"]]), "On déplace seulement la frontière. Le token matin remonte aussi d’une position car le séparateur passe après lui.", "Son embedding de mot est identique. Son signal de segment et son signal de position changent."),
    ],
    insight: "Un séparateur utilise une vraie position de la séquence. Le modèle peut donc distinguer deux découpages malgré un ordre identique des mots ordinaires.",
    challenge: test("Combien de positions confier à BERT pour une paire contenant, avant encadrement, trois et quatre pièces ?", "Dix. Les sept pièces de texte sont encadrées par un [CLS] et deux [SEP]."),
    source: source("BERT", "§ 3 et figure 2, embeddings des deux segments"),
    code: python("Assembler les pièces et leurs segments", `def paire(mots_a, mots_b):
    a = ["[CLS]", *mots_a, "[SEP]"]
    b = [*mots_b, "[SEP]"]
    pieces = a + b
    segments = ["A"] * len(a) + ["B"] * len(b)
    i = pieces.index("matin")
    print(" ".join(pieces), "| matin", i, segments[i])

paire(["demain"], ["matin", "pluie"])
paire(["demain", "matin"], ["pluie"])`, "[CLS] demain [SEP] matin pluie [SEP] | matin 3 B\n[CLS] demain matin [SEP] pluie [SEP] | matin 2 A", "Les positions commencent à zéro. Déplacer la séparation modifie deux composantes de l’entrée de matin."),
  },
  embedding: {
    simple: "Une table associe à chaque token une petite liste de nombres. Réutiliser le token réutilise sa ligne. Pendant l’apprentissage, plusieurs emplois peuvent donc pousser cette ligne dans des directions différentes.",
    real: real("Les entrées de BERT dans la figure 2", "BERT additionne le vecteur du token, celui de sa position et celui de son segment. Le symbole [SEP] apparaît deux fois avec la même entrée de token, à des positions et dans des segments différents.", "BERT","figure 2, lignes Token, Segment et Position Embeddings"),
    title: "Deux lectures contribuent à la même ligne", setup: "On isole la table d’entrée dans un calcul miniature. La ligne de « thé » vaut [1, 2]. Les lignes du tableau indiquent la correction déjà calculée pour chaque occurrence, avec un pas de un.",
    states: [
      state("Une occurrence", matrix("Appliquer une correction", ["Axe 1","Axe 2"],[["Avant","1","2"],["Correction","+1","0"],["Après",mark("2"),"2"]]), "Une occurrence utilisée par la perte demande de déplacer seulement la première coordonnée.", "La prochaine lecture de thé rend [2, 2]."),
      state("Deux occurrences", matrix("Additionner les corrections sur l’adresse commune", ["Axe 1","Axe 2"],[["Avant","1","2"],["Occurrence 1","+1","0"],["Occurrence 2","−1","+3"],["Après",mark("1"),mark("5")]]), "Une seconde occurrence de thé demande une correction [−1, +3]. Avec une perte sommée, les contributions s’ajoutent avant la mise à jour.", "La première coordonnée revient à 1. Les deux occurrences liront [1, 5] la prochaine fois."),
    ],
    insight: "La table stocke ce que les usages partagent. Les couches suivantes peuvent encore transformer différemment ces occurrences selon leur position et leurs voisins.",
    challenge: test("Si la deuxième occurrence était « sel », annulerait-elle la correction de thé ?", "Elle écrirait dans une autre ligne pour cette table d’entrée isolée. Thé passerait à [2, 2]."),
    source: source("ATTN","§ 3.4 et 3.5, embeddings de tokens et position"),
    code: python("Accumuler les contributions qui partagent une adresse", `def actualiser(corrections):
    table = {"thé": [1, 2], "sel": [4, 1]}
    for mot, delta in corrections:
        for i, quantite in enumerate(delta):
            table[mot][i] += quantite
    return table["thé"]

premiere = [("thé", [1, 0])]
print(actualiser(premiere))
print(actualiser(premiere + [("thé", [-1, 3])]))
print(actualiser(premiere + [("sel", [-1, 3])]))`, "[2, 2]\n[1, 5]\n[2, 2]", "On additionne des corrections déjà calculées et fixes. Le troisième essai change seulement la ligne de la seconde correction."),
  },
  padding: {
    simple: "Pour ranger des phrases dans un rectangle, on complète les plus courtes avec des cases vides. Lors d’une moyenne, il faut savoir quelles cases représentent du texte.",
    real: real("Deux phrases de huit et dix-neuf identifiants", "Le glossaire Transformers montre la sortie de BertTokenizer pour ces deux phrases. La ligne courte reçoit onze zéros de remplissage et son masque porte onze zéros aux mêmes positions.", "PAD","attention mask, encoded_sequence_a et padded_sequences"),
    title: "La moyenne d’une phrase dépend-elle de sa voisine ?", setup: "Pour obtenir un résumé numérique, on calcule la moyenne de quatre valeurs, une par position de la ligne courte. Ses deux mots utiles valent 2 et 6. Les deux cases ajoutées ont ici la valeur zéro.",
    states: [
      state("Diviseur physique", tokens("Compter toute la largeur de la grille", [["États","2","6",mark("0","muted"),mark("0","muted")],["Comptés","1","1",mark("1","amber"),mark("1","amber")]]), "Le calcul additionne 8 et divise par les quatre colonnes du lot.", "Le résumé vaut 2. Allonger une autre phrase pourrait encore le faire baisser."),
      state("Diviseur utile", tokens("Compter les entrées signalées par le masque", [["États","2","6","0","0"],["Masque","1","1",mark("0"),mark("0")]]), "On multiplie chaque valeur par son masque puis on divise par la somme des masques, 2.", "Le résumé vaut 4, comme si la phrase avait été traitée seule."),
    ],
    insight: "Exclure les clés de remplissage dans l’attention et exclure les cases de remplissage lors d’une moyenne sont deux opérations à vérifier séparément.",
    challenge: test("Si un état de remplissage vaut 100 après une couche, la moyenne masquée change-t-elle ?", "Non. Le produit 100 × 0 vaut zéro et le dénominateur reste égal à deux."),
    source: source("PAD","attention mask, convention du BertTokenizer"),
    code: python("Comparer deux réductions du même tableau", `x = [2, 6, 0, 0]
masque = [1, 1, 0, 0]
print(sum(x) / len(x))
print(sum(v * m for v, m in zip(x, masque)) / sum(masque))`, "2.0\n4.0", "Changer les deux dernières valeurs permet de vérifier à quelles positions chaque résultat est sensible."),
  },
  "masque-causal": {
    simple: "Pendant un exercice de prédiction, la réponse figure plus loin sur la même ligne de texte. On interdit à la position évaluée de regarder jusque-là.",
    real: real("La cible décalée dans le traducteur de Vaswani", "Pendant l’entraînement sur des paires de traduction, les tokens cibles sont fournis, décalés d’une position. Dans la première attention du décodeur, les futures positions sont bloquées avant le calcul des poids.", "ATTN","§ 3.1 Decoder et § 3.2.3, decoder self-attention"),
    title: "Une fuite dans la ligne de « mange »", setup: "Après « Léa mange », on veut prédire « ici ». Pour lire le masque, attribuons aux trois mots les valeurs 0, 0 et 9 et des scores d’attention égaux.",
    states: [
      state("Futur ouvert", matrix("La requête mange pourrait lire sa cible",["Léa","mange","ici"],[["Valeur","0","0","9"],["Poids","⅓","⅓",mark("⅓","amber")]]), "Sans masque, les trois poids sont identiques. La valeur de la réponse entre dans le mélange pour 9/3.", "Le résultat vaut 3 et dépend d’un mot encore inconnu à l’usage."),
      state("Futur fermé", matrix("La requête conserve deux clés autorisées",["Léa","mange","ici"],[["Valeur","0","0","9"],["Poids","½","½",mark("0","green")]]), "Bloquer la troisième clé laisse les deux premières se partager tout le poids.", "Le résultat vaut 0. Changer ici en dehors du préfixe n’a plus d’effet sur cette sortie."),
    ],
    insight: "Le texte entier peut être présent en mémoire pendant l’entraînement. C’est le masque de chaque ligne, dans chaque couche causale, qui rend les calculs compatibles avec une génération de gauche à droite.",
    challenge: test("Si on divisait encore par trois après avoir bloqué ici, les poids formeraient-ils une distribution ?", "Non. Deux fois un tiers vaut deux tiers. Le calcul normalise sur les clés autorisées."),
    source: source("ATTN","§ 3.1 et § 3.2.3, valeurs exclues avant softmax"),
    code: python("Perturber le futur, observer la ligne courante", `def melange(valeurs, i, causal):
    accessibles = valeurs[:i+1] if causal else valeurs
    return sum(accessibles) / len(accessibles)

for futur in (9, 90):
    valeurs = [0, 0, futur]
    print(futur, melange(valeurs, 1, False), melange(valeurs, 1, True))`, "9 3.0 0.0\n90 30.0 0.0", "Une moyenne représente ici l’attention avec des scores égaux. La même modification du futur affecte seulement la colonne non masquée."),
  },
  contexte: {
    simple: "Une fenêtre de contexte compte les places disponibles. Les instructions, les documents et la réponse utilisent ces mêmes places dans le décodeur causal étudié ici.",
    real: real("L’ordre des passages dans Lost in the Middle", "Liu et ses collègues déplacent le document contenant la réponse à une question parmi des distracteurs. Dans le protocole multi-documents, plusieurs modèles ont plus de difficultés quand le bon passage se trouve au milieu.", "LONG","§ 2, Multi-Document Question Answering, figure 1"),
    title: "Préparer une réponse qui doit tenir dans seize places", setup: "On conserve quatre positions d’instruction et deux positions de question. Il faut au moins quatre positions après l’entrée pour la réponse complète, fin incluse.",
    states: [
      state("Document de huit", time("Occupation des positions du décodeur","position",16,[["Fenêtre",[[0,4,"Consigne"],[4,12,"Document","accent"],[12,14,"Question"],[14,16,"Suite","amber"]]]]), "L’entrée occupe 4 + 8 + 2 = 14 places. Une limite totale de seize laisse seulement deux places à la suite.", "Il manque deux positions à la réponse demandée."),
      state("Document de six", time("Deux positions rendues à la réponse","position",16,[["Fenêtre",[[0,4,"Consigne"],[4,10,"Document","accent"],[10,12,"Question"],[12,16,"Suite","green"]]]]), "Retirer deux positions au document ramène la longueur d’entrée à douze.", "Les quatre positions de réponse tiennent. Il faut aussi vérifier que le passage raccourci conserve la preuve."),
    ],
    insight: "Le budget répond à la question « cela tient-il ? ». L’expérience sur l’ordre des documents demande en plus si le modèle exploite l’information présente.",
    challenge: test("Un gabarit ajoute un marqueur après la question. Combien de places restent dans le deuxième essai ?", "Trois. Le marqueur appartient à l’entrée, qui passe à treize positions."),
    source: source("GEN","GenerationConfig, max_length et max_new_tokens"),
  },
  encodeur: {
    simple: "Un encodeur bidirectionnel peut utiliser les deux côtés d’un mot pour le représenter. Son état final dépend alors de la phrase qui contient ce mot.",
    real: real("Le mot masqué dans BERT", "Dans le protocole Masked LM, BERT doit retrouver des tokens sélectionnés en consultant les positions restantes. La tâche peut tirer parti d’un indice qui suit le mot caché.", "BERT","§ 3.1, Task #1: Masked LM"),
    title: "À droite de « avocat », un indice change", setup: "Pour voir le calcul, on invente une tête qui attribue ¾ de son attention au mot de droite et ¼ à avocat. La coordonnée d’avocat vaut 0, celle de mûr +2 et celle de plaide −2.",
    states: [
      state("Fruit", bars("Contribution absolue à la lecture de « avocat mûr »","unité",2,[["avocat · ¼",0],["mûr · ¾",1.5,"green"]]), "La tête lit la valeur de mûr à droite. Le mélange signé donne ¼ × 0 + ¾ × 2.", "La coordonnée finale vaut +1,5."),
      state("Profession", matrix("Changer le voisin, garder le même poids",["Valeur","Poids","Contribution"],[["avocat","0","¼","0"],["plaide","−2","¾",mark("−1,5")]]), "Le même symbole avocat garde son vecteur de départ. Le voisin change de signe et le mélange le suit.", "La coordonnée finale vaut −1,5. Un lecteur sensible au signe peut distinguer les deux emplois."),
    ],
    insight: "Les poids et les valeurs ont été choisis pour rendre un chemin visible. Dans BERT réel, ils sont appris et la façon de coder une distinction peut être répartie entre plusieurs coordonnées.",
    challenge: test("Dans un décodeur causal, à la position du premier mot avocat, le remplacement du mot suivant pourrait-il produire cette bascule ?", "Non. Cette position ne peut pas lire le mot suivant. Une position plus tardive pourrait exploiter les deux mots."),
    source: source("BERT","§ 3, Model Architecture et § 3.1"),
  },
  decodeur: {
    simple: "Un décodeur causal répond à la question « que vient-il après les mots déjà choisis ? ». Le mot sélectionné aujourd’hui peut changer la réponse la plus plausible au tour suivant.",
    real: real("Le préentraînement du premier GPT", "Radford et ses collègues entraînent le décodeur sur BooksCorpus en découpant le texte en séquences contiguës. Pour chaque position, l’objectif utilise la probabilité du prochain token sachant son contexte précédent.", "GPT","§ 3.1, équation (1), et § 4.1, Unsupervised pre-training"),
    title: "Changer une seule décision après « le »", setup: "Notre petite table fixe les mêmes probabilités dans les deux essais. Après le, train a 0,6 et pain a 0,4. On impose un premier choix pour observer le second.",
    states: [
      state("Choisir train", bars("Ce qui suit le train","%",100,[["roule",80,"accent"],["cuit",20]]), "Le préfixe devient le train. La branche roule a alors une probabilité conditionnelle de 0,8.", "Le suffixe train roule a une probabilité de 0,6 × 0,8 = 0,48."),
      state("Choisir pain", bars("Ce qui suit le pain","%",100,[["roule",10],["cuit",90,"accent"]]), "Changer seulement le premier choix active la ligne le pain. La branche cuit reçoit maintenant 0,9.", "Le suffixe pain cuit a une probabilité de 0,4 × 0,9 = 0,36."),
    ],
    insight: "Le deuxième calcul dépend du premier token effectivement écrit. Ces deux lignes représentent le comportement d’un modèle pédagogique à deux choix.",
    challenge: test("Quelle est la probabilité totale de finir par cuit après le, en laissant les deux chemins ouverts ?", "On additionne les chemins qui finissent par cuit. Le train cuit apporte 0,6 × 0,2 et le pain cuit 0,4 × 0,9, soit 0,48 au total."),
    source: source("GPT","§ 3.1, probabilité conditionnelle des tokens"),
    code: python("Énumérer les chemins jusqu’au mot final", `premier = {"train": 0.6, "pain": 0.4}
suivant = {"train": {"roule": 0.8, "cuit": 0.2},
           "pain": {"roule": 0.1, "cuit": 0.9}}
total_cuit = 0.0
for mot, p in premier.items():
    for suite, q in suivant[mot].items():
        print(mot, suite, f"{p*q:.2f}")
        if suite == "cuit":
            total_cuit += p*q
print("cuit", f"{total_cuit:.2f}")`, "train roule 0.48\ntrain cuit 0.12\npain roule 0.04\npain cuit 0.36\ncuit 0.48", "Multiplier donne le poids d’un chemin. Additionner les chemins arrivant sur cuit donne la probabilité de cette fin."),
  },
  "encodeur-decodeur": {
    simple: "Dans ce traducteur, une partie lit toute la phrase d’origine. Une autre écrit la traduction et peut revenir vers les mots de départ à chaque nouveau mot.",
    real: real("Le traducteur anglais–allemand du Transformer", "Vaswani et ses collègues décrivent les requêtes provenant du décodeur et les clés et valeurs provenant de l’encodeur. Sur WMT 2014 anglais–allemand, l’entraînement utilise environ 4,5 millions de paires de phrases.", "ATTN","§ 3.2.3, Encoder-decoder attention, et § 5.1"),
    title: "Traduire « la voiture rouge » dans un autre ordre", setup: "La source possède trois positions. On suit une tête d’attention croisée fictive. Chaque ligne donne la part attribuée aux mots français au moment d’écrire le mot anglais suivant.",
    states: [
      state("Après the", matrix("Chercher l’indice de couleur",["la","voiture","rouge"],[["Poids","10 %","10 %",mark("80 %")],["Signal couleur","0","0","+5"]]), "La requête associée au préfixe the pondère fortement rouge. La coordonnée couleur du mélange vaut 0,8 × 5.", "Le signal de couleur vaut 4 et peut contribuer à proposer red."),
      state("Après the red", matrix("La source est identique, la requête change",["la","voiture","rouge"],[["Poids","10 %",mark("80 %"),"10 %"],["Signal couleur","0","0","+5"]]), "Ajouter red au préfixe modifie la requête. Dans cette seconde ligne, la plus grande part va maintenant à voiture.", "Le signal de couleur vaut 0,5. La coordonnée couleur diminue quand l’attention se déplace vers voiture. Pour prédire car, la tête de sortie doit encore exploiter d’autres informations sur le nom."),
    ],
    insight: "Les deux langues peuvent placer l’adjectif et le nom dans des ordres différents. Chaque position cible dispose de sa propre lecture de la source. Une attention seule ne suffit pas à calculer la sortie complète.",
    challenge: test("Faut-il réencoder les trois mots français pour lire la seconde ligne ?", "Leurs représentations source sont déjà calculées. La nouvelle ligne dépend de la requête produite avec le préfixe anglais prolongé."),
    source: source("ATTN","§ 3.1–3.2.3 et figure 1"),
    code: python("Relire la même mémoire avec deux lignes d’attention", `source = ["la", "voiture", "rouge"]
couleur = [0, 0, 5]
lectures = [("the", [0.1, 0.1, 0.8]),
            ("the red", [0.1, 0.8, 0.1])]
for prefixe, poids in lectures:
    meilleur = max(range(len(source)), key=poids.__getitem__)
    signal = sum(p*v for p, v in zip(poids, couleur))
    print(prefixe, "->", source[meilleur], signal)`, "the -> rouge 4.0\nthe red -> voiture 0.5", "La source et ses valeurs sont définies une fois. Le préfixe sélectionne une autre répartition des poids pour cet exercice."),
  },
}
