import type { CaseStudy } from "./types"
import { bars, mark, matrix, python, real, source, state, test, time, tokens } from "./language-format"

const retrievalScoreMax = 9

export const generationCases: Record<string, CaseStudy> = {
  logits: {
    simple: "Pour écrire le prochain token, le modèle attribue d’abord une note à chaque candidat. Ces notes brutes, les logits, peuvent être négatives. Elles deviennent des probabilités après normalisation.",
    real: real("La dernière projection de GPT", "L’équation (2) de Radford et ses collègues multiplie l’état de sortie du décodeur par la table des embeddings transposée avant d’appliquer softmax. Chaque ligne du vocabulaire participe donc à la note de son token.", "GPT","§ 3.1, équation (2)"),
    title: "Calculer le prochain mot d’un bulletin météo", setup: "Trois candidats possèdent des vecteurs fixes. Chaque logit est la somme des produits coordonnée par coordonnée avec l’état du texte. Le petit modèle omet le biais.",
    states: [
      state("État [1, 0]", matrix("La première coordonnée détermine les scores",["Vecteur candidat","Calcul","Logit"],[["soleil","[2, −1]","2 × 1 − 1 × 0",mark("2")],["pluie","[−1, 2]","−1 × 1 + 2 × 0","−1"],["brume","[0, 0]","0","0"]]), "Quand la seconde coordonnée est nulle, la tête de sortie ne lit que la première composante de chaque ligne.", "Soleil arrive en tête."),
      state("État [1, 2]", matrix("La seconde coordonnée bascule le classement",["Vecteur candidat","Calcul","Logit"],[["soleil","[2, −1]","2 − 2","0"],["pluie","[−1, 2]","−1 + 4",mark("3")],["brume","[0, 0]","0","0"]]), "On ne change que la seconde composante de l’état. Le terme positif de pluie gagne quatre points.", "Pluie passe en tête avec 3, ce qui correspond à environ 90,9 % après softmax sur ces trois possibilités."),
    ],
    insight: "La forme [trois candidats, deux coordonnées] fixe le nombre de logits. Une ligne inchangée peut devenir gagnante quand le contexte produit un autre état.",
    challenge: test("Si l’on ajoute 7 aux trois logits du deuxième essai, quelle probabilité change ?", "Aucune. Le softmax multiplie alors tous les numérateurs et leur somme par le même facteur exp(7)."),
    source: source("GPT","§ 3.1, équation (2), multiplication de l’état par la table transposée"),
    code: python("Reconstruire les scores à partir des deux coordonnées", `table = [[2, -1], [-1, 2], [0, 0]]
for etat in ([1, 0], [1, 2]):
    print([sum(a*b for a, b in zip(etat, ligne)) for ligne in table])`, "[2, -1, 0]\n[0, 3, 0]", "Chaque résultat garde l’ordre soleil, pluie, brume."),
  },
  echantillonnage: {
    simple: "Pour tirer un token, on attribue à chaque candidat un morceau d’une règle graduée. Un candidat plus probable occupe un morceau plus long. Le point tiré décide du résultat.",
    real: real("Les continuations échantillonnées de GPT-2 Large", "Holtzman et ses collègues présentent des suites d’un même début avec plusieurs méthodes. Parmi elles, l’échantillonnage sans troncature conserve toutes les probabilités du vocabulaire pour le prochain tirage.", "NUCLEUS","figures 1 et 3, exemples de pure sampling"),
    title: "Tirer une couleur sur cent graduations", setup: "Le modèle attribue 50 % à bleu, 30 % à vert et 20 % à ocre. Notre règle utilise les entiers de 0 à 99 et garde le même ordre de candidats.",
    states: [
      state("Tirage 49", time("49 appartient encore à la première plage","graduation",100,[["Couleur",[[0,50,"Bleu","accent"],[50,80,"Vert","green"],[80,100,"Ocre","amber"]]],["Tirage",[[49,50,"49","accent"]]]]), "Bleu reçoit les 50 entiers de 0 à 49. Le tirage donné tombe sur sa dernière graduation.", "La réponse est bleu."),
      state("Tirage 50", time("50 franchit la première frontière","graduation",100,[["Couleur",[[0,50,"Bleu","accent"],[50,80,"Vert","green"],[80,100,"Ocre","amber"]]],["Tirage",[[50,51,"50","green"]]]]), "Le modèle et ses probabilités restent identiques. Changer seulement l’entier tiré déplace le point jusqu’à la première graduation verte.", "La réponse devient vert malgré son score inférieur à celui de bleu."),
    ],
    insight: "Sur des tirages uniformes indépendants avec la même distribution, les fréquences observées se rapprochent des longueurs des plages. Les bornes doivent partager la règle sans chevauchement ni trou.",
    challenge: test("Si on permute l’ordre des plages tout en conservant leurs longueurs, les fréquences ou les réponses à tirage fixé changent-elles ?", "Les fréquences restent déterminées par les longueurs. La couleur associée à un entier précis peut en revanche changer."),
    source: source("NUCLEUS","§ 2–3, échantillonnage d’une distribution conditionnelle"),
    code: python("Tester la convention aux frontières", `from bisect import bisect_right
couleurs = ["bleu", "vert", "ocre"]
for point in (49, 50, 79, 80):
    print(point, couleurs[bisect_right([50, 80], point)])`, "49 bleu\n50 vert\n79 vert\n80 ocre", "Une borne appartient à la plage qui commence à cet entier."),
  },
  glouton: {
    simple: "Le choix glouton prend la plus grande note à chaque étape. Un seul candidat strictement en tête est choisi à coup sûr, quelle que soit son avance.",
    real: real("Le mode glouton de Transformers", "La documentation 4.47.1 définit ce mode avec do_sample=False et num_beams=1. Le premier réglage désactive le tirage et le second conserve un seul chemin.", "GEN","GenerationMixin, génération gloutonne et combinaisons de paramètres"),
    title: "Pourquoi une petite avance peut-elle prolonger une répétition ?", setup: "Dans ce générateur construit pour l’exercice, chaque nouveau « encore » ramène à la même distribution entre encore et FIN. On impose une limite de quatre nouvelles positions.",
    states: [
      state("Encore à 51 %", tokens("Le même gagnant à chaque nouvelle étape", [["Probabilités","encore 51 %","FIN 49 %"],["Choix successifs",mark("encore"),mark("encore"),mark("encore"),mark("encore")]]), "À chaque position, encore possède strictement la plus grande probabilité. La procédure revient au même état après l’avoir écrit.", "La limite de quatre positions arrête cette sortie."),
      state("Encore à 49 %", tokens("Le marqueur final passe en tête", [["Probabilités","encore 49 %","FIN 51 %"],["Choix successifs",mark("FIN","green")]]), "Déplacer deux points de masse vers FIN inverse l’ordre. Le premier choix déclenche l’arrêt.", "La sortie utilise une seule position, qui peut être retirée du texte affiché."),
    ],
    insight: "Le franchissement d’une égalité peut changer brutalement une sortie gloutonne. Dans un vrai décodeur, les probabilités sont recalculées sur chaque préfixe et peuvent évoluer même après une répétition.",
    challenge: test("Et si encore et FIN avaient exactement le même score ?", "Le classement ne suffirait plus à dire lequel sort. Il faudrait connaître la convention de départage du moteur."),
    source: source("GEN","GenerationMixin et GenerationConfig, do_sample, num_beams, eos_token_id"),
  },
  temperature: {
    simple: "La température règle l’importance des écarts de notes lors d’un tirage. Plus elle est grande, moins une petite avance favorise le premier candidat.",
    real: real("La formule de température utilisée en distillation", "Hinton et ses collègues divisent chaque logit par T avant softmax. Pendant la distillation ils peuvent augmenter T pour donner plus de poids aux classes secondaires. La même transformation mathématique sert aussi au décodage par tirage.", "DISTILL","§ 2, équation (1), softmax à température T"),
    title: "Faire varier la chance des trois desserts", setup: "À température un, les forces relatives tarte, flan et fruit valent 9, 4 et 1. Les logits correspondants sont ln 9, ln 4, ln 1.",
    states: [
      state("Température 1", bars("Partager un total de quatorze parts","%",100,[["tarte",64.29,"accent"],["flan",28.57],["fruit",7.14,"green"]]), "Le softmax partage les parts selon 9/14, 4/14 et 1/14. Tarte est neuf fois plus probable que fruit.", "Fruit obtient environ 7,14 % des tirages."),
      state("Température 2", bars("Les parts deviennent les racines 3, 2 et 1","%",100,[["tarte",50,"accent"],["flan",33.33],["fruit",16.67,"green"]]), "Diviser chaque logarithme par deux transforme les forces en racines carrées. Les six parts se répartissent en 3/6, 2/6 et 1/6.", "Tarte est encore première mais seulement trois fois plus probable que fruit."),
    ],
    insight: "Une température positive finie conserve l’ordre des logits. Elle modifie les tirages quand plusieurs candidats restent autorisés.",
    challenge: test("Avec un filtre ne conservant que la tarte après le calcul, augmenter T permet-il d’obtenir le fruit ?", "Non. Après exclusion et renormalisation, la seule issue possible reste la tarte."),
    source: source("DISTILL","§ 2, équation (1)"),
    code: python("Transformer les forces et les renormaliser", `for t in (1, 2):
    masses = [p ** (1 / t) for p in (9, 4, 1)]
    print([round(100*p/sum(masses), 2) for p in masses])`, "[64.29, 28.57, 7.14]\n[50.0, 33.33, 16.67]", "Élever les forces à 1/T revient à diviser leurs logarithmes par T."),
  },
  "top-k": {
    simple: "Top-k garde un nombre fixé de candidats les mieux classés. Il répartit ensuite tout le tirage entre eux, même si la différence de score au bord de la liste est minuscule.",
    real: real("Deux tailles de liste dans les continuations de Holtzman", "La figure 3 présente notamment une suite produite avec k=640 et une autre avec k=40 et température 0,7. Ces lignes sont des exemples de sorties, avec plusieurs réglages qui peuvent différer.", "NUCLEUS","figure 3 et § 3.2, Top-k Sampling"),
    title: "Une frontière étroite entre vert et or", setup: "La distribution de départ est bleu 50 %, vert 26 %, or 24 %. En changeant uniquement k, on observe le sort du troisième choix.",
    states: [
      state("Deux places", matrix("Une masse de 76 points reste autorisée",["Avant","Statut","Après"],[["bleu","50 %","gardé","65,79 %"],["vert","26 %","gardé","34,21 %"],["or","24 %","écarté",mark("0 %","amber")]]), "Les deux plus grandes masses valent ensemble 0,76. On divise chacune par ce total. L’écart de deux points entre vert et or suffit à exclure or.", "Le choix bleu passe de 50 % à environ 65,79 %."),
      state("Trois places", matrix("Toutes les couleurs reprennent leur masse initiale",["Avant","Statut","Après"],[["bleu","50 %","gardé","50 %"],["vert","26 %","gardé","26 %"],["or","24 %","gardé",mark("24 %","green")]]), "La masse conservée vaut maintenant un. La renormalisation laisse donc toutes les probabilités intactes.", "Le troisième candidat passe de zéro à près d’un quart des tirages."),
    ],
    insight: "Le rapport bleu/vert reste 50/26 dans les deux réglages. La coupure agit d’abord sur l’ensemble autorisé, puis la quantité retirée change les probabilités absolues.",
    challenge: test("Avec k=2, si or avait initialement 1 % et les deux autres 60 % et 39 %, quelle masse serait supprimée ?", "Seulement 1 %. Le même k peut enlever 24 % ou 1 % selon le profil des probabilités."),
    source: source("NUCLEUS","§ 3.2, comparaison de la troncature top-k et du noyau"),
  },
  "top-p": {
    simple: "Top-p demande aux premiers candidats de réunir une quantité donnée de probabilité. On prend le premier, puis le deuxième, jusqu’à atteindre le seuil.",
    real: real("Un noyau variable dans The Curious Case of Neural Text Degeneration", "Holtzman et ses collègues définissent le plus petit ensemble des tokens les plus probables dont la somme atteint p. Leur figure 3 donne une continuation avec p=0,95.", "NUCLEUS","§ 3.1, équation (2), et figure 3"),
    title: "Le candidat qui franchit 80 %", setup: "On garde p = 0,80. Les deux préfixes imaginés donnent deux distributions. On trie les candidats avant de cumuler leur masse.",
    states: [
      state("Début précis", matrix("Le premier mot suffit pour atteindre le seuil",["Masse","Cumul","Gardé"],[["lundi","82 %",mark("82 %"),"oui"],["mardi","12 %","94 %","non"],["jeudi","6 %","100 %","non"]]), "Le cumul dépasse déjà 80 % avec lundi. Le noyau s’arrête après cette première pièce.", "Après renormalisation, lundi a une probabilité de 1."),
      state("Début ambigu", matrix("Le troisième mot franchit le seuil",["Masse","Cumul","Gardé"],[["lundi","45 %","45 %","oui"],["mardi","30 %","75 %","oui"],["jeudi","15 %",mark("90 %"),"oui"],["samedi","10 %","100 %","non"]]), "Cette fois, les deux premiers ne pèsent que 75 %. On conserve jeudi en entier. La somme gardée atteint 90 %.", "Les probabilités de tirage deviennent 45/90, 30/90 et 15/90. Le seuil ne coupe jamais jeudi en deux."),
    ],
    insight: "Le nombre de candidats suit la forme de la distribution. Garder au moins 80 % peut vouloir dire garder 82 %, 90 % ou même 100 %.",
    challenge: test("Dans le deuxième essai, quel est le noyau pour p = 0,75 exactement ?", "Lundi et mardi suffisent puisque leur cumul atteint le seuil. Jeudi est alors écarté."),
    source: source("NUCLEUS","§ 3.1, noyau et redistribution de la masse"),
    code: python("S’arrêter dès que le seuil est atteint", `for masses in ([82, 12, 6], [45, 30, 15, 10]):
    total, gardes = 0, []
    for masse in masses:
        gardes.append(masse)
        total += masse
        if total >= 80:
            break
    print(gardes, total)`, "[82] 82\n[45, 30, 15] 90", "Les masses entières évitent toute ambiguïté d’arrondi à la frontière."),
  },
  eos: {
    simple: "Le modèle peut choisir un token qui signifie fin. Le programme peut aussi s’arrêter parce que le budget est épuisé. Ces deux événements donnent parfois le même texte à l’écran.",
    real: real("Les critères d’arrêt de Transformers 4.47.1", "GenerationConfig distingue eos_token_id, qui désigne le ou les symboles de fin, et max_new_tokens, qui limite les tokens ajoutés au prompt. Le décodeur peut masquer les tokens spéciaux lors de l’affichage.", "GEN","GenerationConfig, paramètres max_new_tokens et eos_token_id"),
    title: "Lire le reçu de génération de « bon voyage »", setup: "Dans le générateur pédagogique, la suite prévue est [bon, voyage, FIN]. L’afficheur retire FIN. Il n’y a aucun autre critère d’arrêt.",
    states: [
      state("Budget de trois", tokens("Le signal de fin a sa place", [["Modèle","bon","voyage",mark("FIN","green")],["Affichage","bon","voyage"],["Arrêt","FIN et limite au 3e pas"]]), "Le troisième token émis est FIN. La trace peut donc établir que le modèle a choisi son marqueur, même quand deux conditions sont réunies au même pas.", "Trois positions de sortie consommées. Deux pièces de texte visibles."),
      state("Budget de deux", tokens("Le compteur interrompt avant FIN", [["Modèle","bon",mark("voyage","amber")],["Affichage","bon","voyage"],["Arrêt","limite au 2e pas"]]), "Réduire le maximum à deux empêche le troisième choix. FIN n’apparaît jamais dans la trace retournée.", "Le même texte s’affiche en consommant deux positions."),
    ],
    insight: "Pour diagnostiquer une réponse tronquée, examiner les identifiants générés et la condition d’arrêt enregistrée par le moteur. Le texte décodé peut effacer cette distinction.",
    challenge: test("Porter le budget à huit impose-t-il huit nouvelles positions dans cet exemple ?", "Non. Le modèle produit toujours FIN à la troisième position et la génération s’arrête là."),
    source: source("GEN","GenerationConfig, paramètres contrôlant la longueur et les tokens spéciaux"),
  },
  fragment: {
    simple: "Découper un texte en passages donne au moteur de recherche des morceaux à examiner séparément. Si une frontière coupe une information en deux, récupérer un seul morceau peut laisser la réponse incomplète.",
    real: real("Les passages Wikipédia indexés par DPR", "Karpukhin et ses collègues découpent les articles du 20 décembre 2018 en blocs disjoints de cent mots. Le prétraitement aboutit à 21 015 324 passages. Chaque bloc est précédé du titre de son article.", "DPR","§ 4.1, Wikipedia Data Pre-processing"),
    title: "Où sont le guichet et son horaire ?", setup: "Dans une notice de douze mots, le nom « samedi » est en position 6 et l’horaire « 18h » en position 7. On cherche à quelle heure le guichet ferme le samedi. La figure montre les frontières des blocs.",
    states: [
      state("Pas de six", time("La frontière traverse le fait recherché","mots",12,[["Blocs",[[0,6,"1–6","accent"],[6,12,"7–12","green"]]],["Preuve",[[5,7,"6–7","amber"]]]]), "Avec des blocs de six au pas de six, le mot 6 finit le premier bloc et le mot 7 ouvre le suivant.", "Aucun bloc ne suffit seul à fournir les deux indices."),
      state("Pas de quatre", time("Un morceau supplémentaire réunit les deux indices","mots",12,[["Bloc A",[[0,6,"1–6","accent"]]],["Bloc B",[[4,10,"5–10","green"]]],["Bloc C",[[8,12,"9–12","accent"]]],["Preuve",[[5,7,"6–7","amber"]]]]), "La largeur maximale reste six. Le pas passe à quatre, avec un dernier bloc raccourci. Les deux indices sont maintenant présents dans B.", "On indexe 6 + 6 + 4 = 16 occurrences de mots pour 12 mots distincts par position."),
    ],
    insight: "Le recouvrement réduit certains effets de frontière et ajoute des occurrences à encoder. Les cent mots de DPR décrivent leur découpage, pas un optimum universel.",
    challenge: test("Augmenter le nombre de passages retournés aurait-il pu aider sans recouvrement ?", "Oui, si la recherche renvoie les deux blocs et que le générateur peut établir le lien. Cela utilise deux places parmi les résultats au lieu d’une."),
    source: source("DPR","§ 4.1, unités de recherche et construction des blocs"),
  },
  "embedding-passage": {
    simple: "Un encodeur transforme un passage entier en une liste de nombres de taille fixe. Le moteur peut stocker cette liste avant même de connaître les questions.",
    real: real("Les vecteurs de 768 dimensions du DPR publié", "Les encodeurs de question et de passage sont deux BERT indépendants. Les auteurs prélèvent la représentation finale de [CLS], de dimension 768. Ils précèdent aussi le contenu de chaque passage de son titre d’article.", "DPR","§ 3.1, Overview, et § 4.1, titre et passages"),
    title: "Deux passages identiques sous deux titres", setup: "Les deux passages disent « il faut attendre ». Un encodeur jouet additionne ici le vecteur du titre et celui du corps. Le corps vaut [1, 1], « gare » vaut [2, 0], « cuisine » vaut [0, 2].",
    states: [
      state("Corps seul", matrix("Le résumé numérique perd le contexte du titre",["Coordonnée rail","Coordonnée repas"],[["Passage gare","1","1"],["Passage cuisine","1","1"]]), "L’entrée contient exactement les mêmes mots dans les deux cas. Un encodeur déterministe donne donc le même vecteur.", "Le score avec une question [1, 0] vaut 1 pour chaque passage."),
      state("Avec le titre", matrix("Le titre déplace le vecteur avant indexation",["Coordonnée rail","Coordonnée repas"],[["Passage gare",mark("1 + 2 = 3"),"1"],["Passage cuisine","1",mark("1 + 2 = 3")]]), "Seule l’inclusion du titre change. L’addition donne [3, 1] pour la gare et [1, 3] pour la cuisine.", "La même question [1, 0] donne maintenant des scores de 3 et 1."),
    ],
    insight: "Dans DPR, un réseau contextualise toute la paire titre–passage. Les axes et l’addition explicites rendent seulement visible le rôle que peut jouer un titre.",
    challenge: test("Un titre corrigé après la construction de l’index y change-t-il immédiatement les scores ?", "Non si l’index contient encore l’ancien vecteur. Il faut recalculer puis remplacer la représentation concernée."),
    source: source("DPR","§ 3.1, représentation dense et produit scalaire"),
  },
  "recherche-dense": {
    simple: "La recherche dense donne une note à chaque passage à partir de sa liste de nombres et de celle de la question. Changer la direction de la question peut faire remonter un autre passage.",
    real: real("Retrouver un passage qui contient la réponse sur Natural Questions", "DPR compare le produit scalaire entre deux vecteurs appris et utilise un index pour chercher les scores élevés. Sur Natural Questions, au tableau 2, le DPR entraîné sur ce seul jeu retrouve la réponse dans au moins un des 20 premiers passages pour 78,4 % des questions de test. BM25 atteint 59,1 % au même seuil.", "DPR","§ 1, définition de top-k retrieval accuracy, § 3.1, § 5 et tableau 2, Single, NQ"),
    title: "Du quai de gare au quai du port", setup: "Les vecteurs jouets sont déjà indexés. Gare vaut [3, 0], port [0, 3], promenade [1, 1]. Le premier axe représente ici le train et le second le bateau.",
    states: [
      state("Question sur le train", bars("Scores avec la question [2, 1]","points",retrievalScoreMax,[["gare",6,"accent"],["port",3],["promenade",3]]), "La note de gare vaut 2×3 + 1×0 = 6. Les deux autres passages totalisent 3.", "La première place est gare."),
      state("Question sur le bateau", bars("Scores avec la question [2, 3]","points",retrievalScoreMax,[["gare",6],["port",9,"accent"],["promenade",5]]), "On change seulement la seconde coordonnée de la question, de 1 à 3. L’index est réutilisé. Port vaut maintenant 2×0 + 3×3.", "Port arrive premier à 9. Gare garde exactement son score 6."),
    ],
    insight: "Le moteur rapproche des représentations. Le texte en tête peut malgré tout manquer de preuve. Le rappel des passages et la qualité d’une réponse rédigée se mesurent séparément.",
    challenge: test("Multiplier seulement toutes les coordonnées de la question par deux change-t-il le classement ?", "Non pour cette recherche exacte par produit scalaire. Tous les scores sont multipliés par deux."),
    source: source("DPR","§ 3.1, équation (1), similarité question–passage"),
    code: python("Classer un index fixe avec deux questions", `index = {"gare": [3, 0], "port": [0, 3], "promenade": [1, 1]}
for q in ([2, 1], [2, 3]):
    scores = {nom: sum(a*b for a,b in zip(q, v)) for nom,v in index.items()}
    print(max(scores, key=scores.get), max(scores.values()))`, "gare 6\nport 9", "Les passages ne sont encodés qu’une fois dans cette maquette."),
  },
  reranker: {
    simple: "Après une première recherche rapide, un reclasseur relit ensemble la question et chacun des passages retenus. Il peut distinguer des textes qui contiennent les mêmes mots dans des rôles différents.",
    real: real("Relire les candidats BM25 de MS MARCO avec BERT", "Nogueira et Cho donnent la requête et le passage ensemble à BERT pour estimer leur pertinence. Le protocole part des candidats d’une recherche BM25 et évalue notamment le rang du premier passage pertinent.", "RERANK","§ 2, Method, et § 3.1, MS MARCO"),
    title: "Qui a prêté le vélo à Léa ?", setup: "Trois notices sont revenues de la recherche. Un lecteur humain sait que seule C répond. Les nombres du second essai sont des scores inventés pour illustrer le nouveau tri.",
    states: [
      state("Ordre initial", matrix("Les mêmes noms occupent des rôles différents",["Texte","Pertinent"],[["1 · A","Léa prête un vélo à Noé.","non"],["2 · B","Léa répare son vélo.","non"],["3 · C","Mia prête son vélo à Léa.",mark("oui")]]), "Le premier passage portant la réponse est troisième. Pour cette seule requête, le rang réciproque vaut 1/3.", "Un lecteur limité au tout premier passage lirait le prêt dans le sens inverse."),
      state("Relecture des trois paires", matrix("Le score conjoint change l’ordre",["Score","Pertinent"],[["1 · C",mark("0,92"),"oui"],["2 · A","0,18","non"],["3 · B","0,07","non"]]), "Le reclasseur peut exploiter ensemble la demande, le donneur et le destinataire. On ordonne les scores décroissants.", "Le premier passage utile monte au rang un. Son rang réciproque devient 1."),
    ],
    insight: "Le MRR@10 moyenne les rangs réciproques sur les questions. Si aucun passage jugé pertinent ne figure aux dix premières places, la question compte pour zéro. Ici, au rang trois puis au rang un, C contribue respectivement pour ⅓ puis 1.",
    challenge: test("Faire relire seulement A et B pourrait-il rendre le rang réciproque égal à 1 pour ces candidats ?", "Non. Aucun des deux ne répond. Si C a été exclue avant cette étape, le reclasseur ne peut pas la rajouter."),
    source: source("RERANK","§ 2–3.1, score relatif aux candidats et MRR@10"),
  },
  rag: {
    simple: "Un générateur peut consulter plusieurs fiches avant de répondre. Une fiche bien classée peut être peu informative pour une réponse précise, tandis qu’une autre donne un indice décisif.",
    real: real("Deux mémoires pour les questions de Natural Questions", "Le modèle RAG de Lewis et ses collègues récupère des passages de Wikipédia puis conditionne un générateur sur chacun. Dans RAG-Sequence, les contributions à la probabilité d’une réponse complète combinent poids de recherche et probabilité conditionnelle.", "RAG","§ 2.1, RAG-Sequence, et § 4.1, Open-domain Question Answering"),
    title: "Quelle fiche porte la réponse « 18 h » ?", setup: "Pour l’horaire de la piscine, le moteur trouve la fiche A, générale, et la fiche B, détaillée. Sur A le générateur donne 0,1 à la réponse complète « 18 h ». Sur B il lui donne 0,9.",
    states: [
      state("A devant B", matrix("Contribution au score de la réponse",["Poids recherche","P(18 h | fiche)","Produit"],[["A","0,75","0,1","0,075"],["B","0,25","0,9",mark("0,225")]]), "Additionner les produits donne 0,300. On divise la contribution de B par cette somme pour connaître sa part dans ce score.", "B ne reçoit qu’un quart du poids initial mais porte 75 % du score associé à cette réponse."),
      state("B devant A", matrix("Donner plus de poids à la source détaillée",["Poids recherche","P(18 h | fiche)","Produit"],[["A","0,25","0,1","0,025"],["B","0,75","0,9",mark("0,675")]]), "On inverse seulement les poids de recherche. Le générateur donne encore les mêmes probabilités par fiche.", "Le score total monte à 0,700. La part de B dans ce score vaut 0,675/0,700 ≈ 96,4 %."),
    ],
    insight: "La part d’un passage dans une probabilité aide à comprendre le mélange. Elle ne prouve ni l’exactitude d’un horaire ni que le texte constitue une citation fidèle du document.",
    challenge: test("Si les deux fiches donnent exactement 0,4 à la réponse, que peut changer leur reclassement dans cette formule ?", "Le total restera 0,4, car les poids de recherche somment à un. Les contributions individuelles changeront."),
    source: source("RAG","§ 2.1, marginalisation sur les passages dans RAG-Sequence"),
  },
  outils: {
    simple: "Le modèle peut écrire le nom d’une fonction et ses arguments. L’application lit cette demande, effectue le calcul, puis fournit le résultat comme nouveau message.",
    real: real("La demande de température pour Paris dans Transformers", "Le guide montre comment déclarer get_current_temperature, faire produire un appel, ajouter cet appel à l’historique puis fournir un message de rôle tool contenant le résultat. Cette séquence distingue la proposition et la réponse de l’outil.", "CHAT","Advanced: Tool use / function calling, Passing tool results to the model"),
    title: "Convertir la longueur d’un ruban", setup: "Notre application comprend la fonction locale en_cm qui multiplie un nombre de mètres par 100. Le modèle demande en_cm avec l’argument m = 1,25.",
    states: [
      state("Appel formulé", tokens("Ce qui se trouve dans l’historique", [["Utilisateur","1,25 m en cm ?"],["Assistant",mark("en_cm"),"m = 1,25"],["Résultat outil",mark("en attente","amber")]]), "Le texte du modèle désigne l’opération. Tant que l’application n’a pas appelé la fonction, aucun message de résultat n’existe.", "Le prochain travail relève de l’application."),
      state("Résultat ajouté", tokens("La fonction a rendu une valeur avec son unité", [["Assistant","en_cm","m = 1,25"],["Outil",mark("125"),mark("cm")],["Assistant suivant","peut lire 125 cm"]]), "L’application lit l’argument et calcule 1,25 × 100 = 125. Elle rattache la valeur à cet appel et fournit le nouvel historique au modèle.", "Une réponse en langage courant peut désormais s’appuyer sur la valeur calculée."),
    ],
    insight: "Le nom d’un champ et l’unité font partie du contrat. Un calcul correct sur une quantité en centimètres interprétée comme des mètres se tromperait d’un facteur cent.",
    challenge: test("Si l’application reçoit « unité : pouces » sans quantité en mètres, que peut-elle retourner ?", "Une erreur de validation précisant le champ attendu. Elle ne dispose pas de la valeur en mètres requise pour cet appel."),
    source: source("CHAT","Tool use / function calling, schéma et retour d’outil"),
    code: python("Exécuter localement l’appel de conversion", `import json
from decimal import Decimal
appel = json.loads('{"nom":"en_cm","arguments":{"m":"1.25"}}')
def en_cm(m):
    return Decimal(m) * 100

if appel["nom"] == "en_cm":
    valeur = en_cm(**appel["arguments"])
    print(f"{valeur:.2f} cm")`, "125.00 cm", "La valeur affichée provient du calcul exécuté sur les arguments lus par l’application."),
  },
  conversation: {
    simple: "Un dialogue devient une suite de tokens avec des marques qui indiquent qui parle. Commencer une réponse et terminer une réponse déjà entamée demandent deux fins d’entrée différentes.",
    real: real("Ouvrir ou continuer un tour dans Transformers", "Le guide 4.47.1 montre le marqueur assistant de Zephyr avec add_generation_prompt. Il explique aussi continue_final_message, qui retire la fin du dernier message pour que le modèle en poursuive le texte.", "CHAT","What are generation prompts? et What does continue_final_message do?"),
    title: "Compléter le nom de ville dans une réponse commencée", setup: "Le petit gabarit utilise U pour le début utilisateur, A pour le début assistant et FIN pour la fin d’un tour. Ces marques illustrent la structure sans reproduire une sérialisation réelle.",
    states: [
      state("Nouveau tour", tokens("Le modèle démarre juste après A", [["Entrée","U","Ville ?","FIN",mark("A")],["À écrire","réponse entière"]]), "On ajoute le marqueur A après la demande de l’utilisateur. Aucun mot de réponse n’a encore été fourni.", "Le modèle doit écrire le champ et sa valeur si l’on attend un format particulier."),
      state("Réponse amorcée", tokens("Le dernier contenu se prolonge", [["Entrée","U","Ville ?","FIN","A",mark("Ville =")],["À écrire","valeur après le signe ="]]), "Seule la fin du contexte change. L’application ouvre le tour assistant avec un début de contenu et le laisse sans FIN.", "Le prochain token est prédit après le signe égal. La forme est amorcée, la valeur reste à produire."),
    ],
    insight: "Le bon gabarit dépend des marqueurs appris par chaque modèle. Un début de réponse guide la continuation mais ne valide ni sa syntaxe finale ni l’exactitude de la ville.",
    challenge: test("Ajouter FIN puis un nouveau A après « Ville = » prolonge-t-il encore le champ ouvert ?", "Non. Le gabarit a clos le premier tour. Le prochain token démarrerait un autre tour assistant."),
    source: source("CHAT","add_generation_prompt et continue_final_message"),
  },
}
