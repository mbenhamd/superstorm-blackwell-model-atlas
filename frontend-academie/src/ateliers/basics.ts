import type { CaseState, CaseStudy, Cell, MatrixScale, Visual } from "./types"
import type { Citation } from "../types"
import fashionSamples from "../../public/figures/ateliers/fashion-test-0-1.json"

const fashion = { id: "ACA-FASHION-TEST", at: "Fashion-MNIST · jeu de test officiel, images IDX 0 et 1 et étiquettes correspondantes" }
const quick = { id: "ACA-TORCH-QUICK", at: "Quickstart PyTorch · Creating Models, Optimizing the Model Parameters et Testing" }
const attention = (at: string, page: number): Citation => ({ id: "ACA-LNG-ATTN", at, page })
const python = (snippet: string, expected: string, why: string) => ({ title: "Refaire le calcul", language: "Python 3", snippet, expected, why })
const fashionDownload = {
  file: "figures/ateliers/fashion-test-0-1.json",
  label: "Télécharger les deux images en JSON",
  downloadUrl: "data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(fashionSamples) + "\n"),
}
function pixels(snippet: string, expected: string, why: string): NonNullable<CaseStudy["code"]> {
  return { ...python('import json\nfrom pathlib import Path\n\nsamples = json.loads(Path("fashion-test-0-1.json").read_text())\n' + snippet, expected, why),
    title: "Lire les pixels du jeu de test", asset: fashionDownload }
}
const state = (label: string, visual: Visual, operation: string, result: string): CaseState => ({ label, visual, operation, result })
const grid = (title: string, columns: string[], rows: [string, Cell[]][], scale?: MatrixScale): Visual => ({ kind: "matrix", title, columns, scale, rows: rows.map(([label, cells]) => ({label,cells})) })
const residualScale = { min: -1, max: 4, label: "Valeur du canal" }
const chart = (title: string, unit: string, min: number, max: number, rows: [string,number][]): Visual => ({kind:"bars",title,unit,min,max,bars:rows.map(([label,value]) => ({label,value,tone:value<0?"amber":"accent"}))})
const plate = (name: string, title: string, alt: string): Visual => ({ kind:"image", title, file:"figures/ateliers/fond-"+name+".svg", alt })
const real = (title: string, detail: string, source?: Citation) => ({title, detail, source})
const ask = (question: string, answer: string) => ({question, answer})

export const cases: Record<string,CaseStudy> = {
  scalaire: {
    simple:"Si je pointe un seul carré sur une photo en noir et blanc et demande « à quel point est-il clair ? », un nombre suffit pour répondre. Ce nombre est un scalaire. Les coordonnées du carré ont servi à le trouver.",
    real:real("Un pixel de la première bottine de Fashion-MNIST","Zalando publie des photos d’articles réduites à 28 × 28 intensités sur 8 bits. L’image de test d’indice 0 porte l’étiquette 9, « Ankle boot ». Les deux intensités indiquées ici se lisent dans ses octets d’origine."),
    title:"Descendre du fond à la semelle",setup:"Garde la colonne 17. Les numéros de ligne partent de zéro en haut. Le cadre orange repère exactement le pixel lu.",
    states:[
      state("Sur le fond",plate("scalaire-fond","Lire une seule case","La case ligne 2, colonne 17 se trouve dans le fond noir et contient zéro."),"On choisit la ligne 2 puis l’entrée 17 de cette ligne. Les deux indices sont consommés. Le code renvoie un entier sans axe.","L’intensité vaut 0. Le pixel existe bien, même si sa valeur vaut zéro."),
      state("Sur la semelle",plate("scalaire-semelle","Conserver la colonne","Même colonne sur la ligne 20, le pixel de la semelle vaut 255."),"Seule la ligne passe de 2 à 20. Sur l’image source, on arrive sur une partie claire de la semelle.","La valeur passe à 255. Les deux lectures sont des scalaires. La classe « bottine » porte sur l’image entière."),
    ],
    insight:"Pour calculer la luminosité moyenne de l’article, il faut agréger de nombreuses lectures. Un pixel très clair sur une image sombre et un pixel très clair sur une image presque blanche peuvent donner le même scalaire.",
    challenge:ask("Que contiendrait image[20][17:18] avec des listes Python ?","Une liste contenant 255. La tranche garde un axe de longueur un. L’index entier 17 enlève cet axe."),
    source:fashion,code:pixels("im = samples[0]['pixels']\nprint(im[2][17], im[20][17], im[20][17:18])","0 255 [255]","Enregistre le JSON à côté du script. Le dernier accès lit le même pixel avec une tranche et conserve la liste."),
  },
  vecteur: {
    simple:"Un vecteur garde plusieurs nombres dans un ordre convenu. Si quatre nombres décrivent quatre carrés voisins d’une chaussure, prendre le premier ou le dernier revient à regarder des endroits différents.",
    real:real("Une ligne de la semelle, conservée dans son ordre","La ligne 20 de la première image de test Fashion-MNIST contient les octets 195, 209, 208 et 255 aux colonnes 14 à 17. Ce sont les données publiées. Le détecteur de contraste qui suit est un exemple construit."),
    title:"Retourner quatre pixels change le sens du bord",setup:"On utilise les mêmes quatre valeurs dans les deux dessins. Pour résumer le bord, on calcule la dernière intensité moins la première.",
    states:[
      state("Lecture directe",plate("vecteur-direct","Quatre coordonnées dans l’ordre","Quatre pixels de la semelle lus aux colonnes 14 à 17, dans l’ordre 195, 209, 208, 255."),"Le premier nombre est attaché à la colonne de gauche. Le dernier est attaché à la colonne de droite. Le contraste signé est 255 − 195.","Le contraste vaut +60. Dans ce sens, l’extrémité droite est plus claire."),
      state("Lecture inversée",plate("vecteur-inverse","Mêmes valeurs, ordre opposé","Les mêmes pixels apparaissent de droite à gauche, avec leurs coordonnées et leurs intensités."),"Inverse l’ordre des quatre coordonnées, puis applique la même soustraction. L’extrémité de départ est maintenant celle qui vaut 255.","Le contraste devient 195 − 255 = −60. La somme des intensités reste 867."),
    ],insight:"Une somme oublie la place de chaque nombre. Une opération qui attribue un rôle différent à chaque coordonnée peut détecter une orientation. Dans un vecteur appris, le rôle d’une coordonnée dépend des opérations qui la lisent.",
    challenge:ask("Si tous les pixels valent 100, quel sens de lecture peut-on retrouver avec ce contraste ?","Aucun. Les deux soustractions donnent zéro. Une intensité constante ne révèle pas l’orientation."),
    source:fashion,code:pixels("row = samples[0]['pixels'][20][14:18]\nfor v in (row, row[::-1]):\n    print(v, v[-1] - v[0], sum(v))","[195, 209, 208, 255] 60 867\n[255, 208, 209, 195] -60 867","La somme est insensible à la permutation. La soustraction dépend de la position."),
  },
  matrice: {
    simple:"Une matrice peut jouer le rôle de plusieurs petites recettes rangées en lignes. Donne les mêmes ingrédients à chaque ligne. L’une peut chercher une différence, l’autre une moyenne.",
    real:real("Comment une couche lit une image aplatie","Dans le classifieur FashionMNIST du tutoriel PyTorch, la première couche dense associe 784 intensités à 512 sorties. Chaque sortie possède sa propre ligne de coefficients. Ici, on réduit la construction à deux pixels et deux lignes que l’on peut calculer à la main.",quick),
    title:"Mesurer la luminosité et le sens d’un bord en un seul produit",setup:"Deux intensités, 40 et 160. Notre matrice a pour lignes [−1, 1] et [½, ½]. Garde cette matrice et retourne seulement l’entrée.",
    states:[
      state("Sombre → clair",grid("Une ligne de poids, une sortie",["Pixel gauche","Pixel droit","Somme"],[["Contraste",["−1 × 40","+1 × 160","120"]],["Luminosité",["½ × 40","½ × 160","100"]]]),"On multiplie chaque poids par l’entrée de sa colonne, puis on additionne le long de la ligne. Le premier résultat est −40 + 160. Le deuxième est 20 + 80.","Les deux nombres de sortie sont [120, 100]. L’un décrit le sens du bord, l’autre la clarté moyenne."),
      state("Clair → sombre",grid("Les mêmes poids relisent deux pixels permutés",["Pixel gauche","Pixel droit","Somme"],[["Contraste",["−1 × 160","+1 × 40","−120"]],["Luminosité",["½ × 160","½ × 40","100"]]]),"Les colonnes ont un sens spatial. Permuter leurs entrées change le signe de la différence. Les deux poids de la moyenne étant identiques, les permuter dans cette somme ne change rien.","La sortie devient [−120, 100]. La première composante permet de distinguer les deux orientations."),
    ],insight:"Une même image peut donc alimenter des détecteurs différents. Une couche apprise règle ses coefficients lors de l’entraînement. Les deux lignes de cet exemple ont été choisies à la main pour rendre leur fonction identifiable.",
    challenge:ask("Les deux pixels augmentent de 10. Quelle sortie bouge ?","Le contraste demeure identique puisque −10 + 10 = 0. La moyenne augmente de 10 puisque ½ × 10 + ½ × 10 = 10."),
    source:quick,code:python("W = [[-1, 1], [0.5, 0.5]]\nfor x in ([40, 160], [160, 40]):\n    print([sum(a*b for a, b in zip(row, x)) for row in W])","[120, 100.0]\n[-120, 100.0]","La boucle extérieure conserve une sortie par ligne. La somme intérieure consomme les deux coordonnées d’entrée."),
  },
  tenseur: {
    simple:"Pour retrouver un nombre dans une pile de photos, il faut choisir la photo, la ligne et la colonne. Dans cet exemple, le tenseur possède trois axes. Un scalaire en a zéro et une image grise isolée peut en avoir deux. La forme précise la taille de chacun.",
    real:real("Deux produits du jeu de test Fashion-MNIST","Le jeu commence par une bottine puis un pull. Ici, les images sont empilées sans canal supplémentaire sous la forme [2, 28, 28]. Dans le tutoriel PyTorch épinglé, ToImage ajoute le canal de taille 1 et ToDtype(torch.float32, scale=True) convertit les octets en intensités sur [0, 1]. Les chiffres du dessin et du JSON sont les octets d’origine, sur [0, 255].",quick),
    title:"Remplacer la photo sans déplacer le point de lecture",setup:"Fixe la ligne à 14 et la colonne à 13. Le point orange reste au même endroit à l’écran. Seul l’indice de la photo change.",
    states:[
      state("Image 0",plate("tenseur-bottine","Premier élément de la pile","Le pixel ligne 14, colonne 13 sur la bottine sélectionnée vaut 136."),"X[0] sélectionne la bottine et possède encore deux axes. X[0][14] extrait une ligne de 28 valeurs. X[0][14][13] retourne une intensité.","On lit 136. Le numéro de classe 9 est rangé à part dans les étiquettes."),
      state("Image 1",plate("tenseur-pull","Deuxième élément de la pile","Même cadre sur le pull, où le pixel vaut 236."),"X[1] désigne le pull. Réutiliser les indices [14][13] y lit une autre matière au même emplacement géométrique.","On lit 236. La forme de la pile et les deux coordonnées spatiales sont identiques."),
    ],insight:"Le nombre d’axes et leur rôle dépendent de la représentation. Une image grise peut avoir les axes [hauteur, largeur] ou [canal, hauteur, largeur]. Avant de modifier un code, vérifie la convention de son entrée.",
    challenge:ask("Avec un tenseur PyTorch de forme [2, 1, 28, 28], quel accès désigne le pixel du pull ?","X[1, 0, 14, 13]. L’indice 1 sélectionne le pull et l’indice 0 son seul canal."),
    source:fashion,code:pixels("X = [s['pixels'] for s in samples]\nprint(len(X), len(X[0]), len(X[0][0]))\nprint(X[0][14][13], X[1][14][13])","2 28 28\n136 236","Le JSON stocke les trois axes dans le même ordre que le dessin. Pour comparer le pixel du pull au tenseur du tutoriel, il faut aussi convertir l’unité : 236 / 255 vaut environ 0,9255."),
  },
  axes: {
    simple:"Imagine un petit tableau dont les lignes sont des bandes horizontales d’une image. Additionner les cases de chaque ligne et additionner celles de chaque colonne répondent à deux questions différentes.",
    real:real("Un rectangle de six vrais pixels","Sur la bottine de Fashion-MNIST, lis les lignes 14 et 15 et les colonnes 12 à 14 incluses. Ce découpage extrait exactement les six valeurs du schéma. Les totaux décrivent seulement ce rectangle."),
    title:"Dans quelle direction la lumière se concentre-t-elle ?",setup:"Les lignes du rectangle valent [98, 136, 110] et [117, 99, 111]. On garde les pixels fixes et on change uniquement la direction de la somme.",
    states:[
      state("Sommer verticalement",grid("Une sortie sous chaque colonne",["x = 12","x = 13","x = 14"],[["y = 14",["98","136","110"]],["y = 15",["117","99","111"]],["Somme ↓",["215","235","221"]]]),"Garde x fixe et additionne les deux y. Au milieu, 136 + 99 donne 235. On a consommé l’axe des lignes.","Il reste trois totaux, un par colonne. La colonne centrale recueille le plus de lumière sur ces deux lignes."),
      state("Sommer horizontalement",grid("Une sortie au bout de chaque ligne",["x = 12","x = 13","x = 14","Somme →"],[["y = 14",["98","136","110","344"]],["y = 15",["117","99","111","327"]]]),"Garde y fixe et additionne les trois x. La première ligne donne 98 + 136 + 110. On a consommé l’axe des colonnes.","Deux totaux subsistent. Les deux parcours cumulent toujours 671 sur le rectangle entier."),
    ],insight:"Le contrôle du total global repère une valeur oubliée, mais pas un axe interverti. Pour vérifier ce dernier, nomme la quantité restante et compte le nombre de sorties attendues.",
    challenge:ask("Une autre image de forme [2, 2] rendrait-elle l’erreur d’axe visible en comptant les sorties ?","Les deux directions produiraient chacune deux sorties. Il faudrait vérifier à la main quelle ligne ou quelle colonne fournit la première."),
    source:fashion,code:pixels("r = [row[12:15] for row in samples[0]['pixels'][14:16]]\nprint(list(map(sum, zip(*r))))\nprint(list(map(sum, r)))","[215, 235, 221]\n[344, 327]","zip(*r) regroupe les valeurs de même colonne. La seconde ligne de calcul parcourt les lignes directement."),
  },
  lot: {
    simple:"Un lot permet de traiter plusieurs exemples ensemble. Quand on publie la moyenne d’une classe entière, un petit groupe d’un élève doit peser moins lourd qu’un groupe de deux.",
    real:real("Le dernier lot du tutoriel PyTorch","Le tutoriel regroupe les 10 000 exemples de test FashionMNIST par lots de 64. Avec ce découpage, le dernier contient 16 images. Pour son exactitude globale, la fonction de test cumule les réponses correctes puis divise par le nombre d’exemples.",quick),
    title:"Un dernier lot plus petit change la moyenne",setup:"Réduisons l’évaluation à trois articles. Le modèle classe bien les deux premiers et se trompe sur le troisième. Les prédictions restent identiques.",
    states:[
      state("Un vote par lot",grid("Le dernier groupe devient aussi lourd que le premier",["Corrects","Articles","Score du lot"],[["Lot A",["2","2","100 %"]],["Lot B",["0","1","0 %"]]]),"La moyenne des deux scores de lot vaut (100 + 0)/2. Le seul article du lot B reçoit autant de poids que les deux articles de A ensemble.","50 % est ici la moyenne des scores de groupes."),
      state("Un vote par article",grid("Additionner les comptes avant de diviser",["Corrects","Articles"],[["Lot A",["2","2"]],["Lot B",["0","1"]],["Total",["2","3"]]]),"Additionne d’abord les réponses correctes et les effectifs. Divise 2 par 3 une seule fois après le dernier lot.","L’exactitude par article vaut environ 66,7 %. Regrouper autrement les trois articles préserve ce résultat."),
    ],insight:"Un lot est un choix de calcul. La population à laquelle on attribue un poids égal est un choix de mesure. Confondre les deux peut faire varier un score sans changer une seule prédiction.",
    challenge:ask("Si les deux lots ont la même taille, les deux moyennes coïncident-elles ?","Oui. Quand les dénominateurs sont égaux, chaque score de lot représente le même nombre d’exemples."),
    source:quick,code:python("groups = [(2, 2), (0, 1)]\nprint(f'{sum(c/n for c,n in groups)/len(groups):.1%}')\nprint(f'{sum(c for c,n in groups)/sum(n for c,n in groups):.1%}')","50.0%\n66.7%","La seconde expression compte chaque image une fois. Le point décimal vient du formatage Python."),
  },
  poids: {
    simple:"Dans un score qui additionne plusieurs indices, un poids dit de combien le score bouge quand un indice augmente d’une unité. Un poids de +2 ajoute deux points. Un poids de −2 en retire deux, si les autres indices restent fixes.",
    real:real("Les paramètres du classifieur FashionMNIST","Dans le réseau du Quickstart, les dix lignes de la dernière couche transforment chacune les 512 activations en un score de classe. Après entraînement, ces lignes sont réutilisées pour chaque article. Le petit détecteur ci-dessous isole un seul coefficient.",quick),
    title:"Un bord vertical doit-il compter deux fois ?",setup:"Notre exemple construit mesure deux indices d’une silhouette, intensité de bord vertical v = 3 et horizontal h = 2. Son score simplifié est w × v − h. Le seuil de décision choisi ici vaut 3.",
    states:[
      state("Poids w = 1",chart("Contributions au score","points",-3,7,[["Bord vertical",3],["Bord horizontal",-2],["Score",1]]),"Le premier indice apporte 1 × 3. Le second retire 2. Après addition, il reste un point.","1 est sous le seuil. À ce réglage, cette silhouette ne déclenche pas la décision."),
      state("Poids w = 2",chart("La contribution verticale double","points",-3,7,[["Bord vertical",6],["Bord horizontal",-2],["Score",4]]),"Seul w change. Les mêmes trois unités verticales donnent maintenant six points. La pénalité horizontale reste de deux points.","4 franchit le seuil. Une augmentation de poids de 1 a changé la sortie de 3, exactement la valeur de v."),
    ],insight:"Le poids appartient au modèle, la caractéristique appartient à l’exemple. Une même modification du poids aura un grand effet sur une image dont le bord vertical est fort et aucun effet sur une image où v vaut zéro.",
    challenge:ask("Si v vaut −3, augmenter w de 1 augmente-t-il le score ?","Le score baisse de 3. L’effet est Δw × v. Son signe dépend donc aussi du signe de l’entrée."),
    source:quick,code:python("for v in (3, 0, -3):\n    scores = [w*v - 2 for w in (1, 2)]\n    print(v, scores, scores[1]-scores[0])","3 [1, 4] 3\n0 [-2, -2] 0\n-3 [-5, -8] -3","La dernière colonne isole l’effet du seul changement de poids."),
  },
  biais: {
    simple:"Une balance peut indiquer trois grammes à vide. Cet écart constant ressemble au biais d’une couche. Il déplace toutes ses réponses, même lorsqu’aucun signal n’entre.",
    real:real("Le deuxième terme d’une couche du Transformer","Dans le réseau par position de Vaswani et al., la première transformation comporte un biais b₁, ajouté avant ReLU. Décaler ainsi le calcul décale aussi le niveau à partir duquel une composante devient positive.",attention("§3.3, équation 2, Position-wise Feed-Forward Networks",5)),
    title:"Déplacer le seuil en conservant la pente",setup:"Un capteur construit émet un score z = 2x + b. Une unité s’active si z > 0. Regarde les trois mêmes entrées x = 0, 1, 2.",
    states:[
      state("Décalage nul",chart("Scores pour b = 0","points",-2,4,[["x = 0",0],["x = 1",2],["x = 2",4]]),"Sans décalage, le signal nul donne zéro. Pour passer de x = 1 à x = 2, le score monte de deux.","Les entrées 1 et 2 activent l’unité."),
      state("Décalage de −2",chart("Scores pour b = −2","points",-2,4,[["x = 0",-2],["x = 1",0],["x = 2",2]]),"Soustraire deux à tous les scores les place à −2, 0 et 2. La différence entre deux scores voisins reste deux.","Seule l’entrée 2 produit maintenant un score strictement positif."),
    ],insight:"Un biais peut déplacer une frontière de décision même avec des poids inchangés. Pour identifier un biais expérimentalement, observe la réponse à entrée nulle avant l’activation.",
    challenge:ask("Peut-on obtenir les sorties [−2, 0, 2] en réglant seulement le poids dans z = wx ?","Non. Pour x = 0, tout choix de w donne zéro. Il faut un terme constant ou une entrée supplémentaire qui reste égale à 1."),
    source:attention("§3.3, équation 2, les deux biais du réseau",5),code:python("for b in (0, -2):\n    z = [2*x+b for x in (0, 1, 2)]\n    print(z, [i for i,v in enumerate(z) if v > 0])","[0, 2, 4] [1, 2]\n[-2, 0, 2] [2]","La liste de gauche montre la sortie avant activation. La seconde donne les indices activés."),
  },
  "projection-affine": {
    simple:"On peut demander à deux lecteurs de noter la même image selon deux critères différents. Une couche dense fait cela avec des multiplications. Chaque sortie utilise sa propre recette, et cette recette se répète pour chaque exemple.",
    real:real("De 512 nombres à dix classes de vêtements","La dernière couche du réseau Quickstart convertit les 512 nombres de chaque article en dix scores. Le même module est appliqué aux images du lot. Les poids sont stockés une fois, même lorsque le lot grossit.",quick),
    title:"Ajouter une image au lot agrandit la sortie",setup:"Petit classifieur construit avec deux entrées par article et deux scores. On choisit W = [[1, −1], [2, 1]] et b = [1, −2]. Les poids et le biais resteront fixes.",
    states:[
      state("Un article",grid("Une ligne d’entrée donne deux scores",["Entrée x","Score 1","Score 2"],[["Article A",["[2, 1]","2 − 1 + 1 = 2","4 + 1 − 2 = 3"]]]),"Pour chaque sortie, calcule le produit de la ligne correspondante de W avec [2, 1], puis ajoute son propre biais.","La sortie de A vaut [2, 3]. La couche détient quatre poids et deux biais."),
      state("Deux articles",grid("Les mêmes six paramètres sont employés deux fois",["Entrée x","Score 1","Score 2"],[["Article A",["[2, 1]","2","3"]],["Article B",["[0, 3]","0 − 3 + 1 = −2","0 + 3 − 2 = 1"]]]),"Ajoute l’entrée B au lot et applique les deux mêmes lignes de W. Aucun terme de la formule de A ne dépend de B.","Il y a désormais quatre scores calculés mais toujours six paramètres appris. A conserve sa sortie."),
    ],insight:"La taille du lot joue sur le nombre de calculs et d’activations. La largeur d’entrée et le nombre de sorties déterminent les dimensions des poids.",
    challenge:ask("Avec 512 entrées et 10 sorties, combien de paramètres possède la couche avec biais ?","512 × 10 poids et 10 biais, soit 5 130. Un lot de 64 exemples donne 640 scores de sortie."),
    source:quick,code:python("W, b = [[1, -1], [2, 1]], [1, -2]\nfor x in ([2, 1], [0, 3]):\n    print([sum(w*v for w,v in zip(row,x))+bias for row,bias in zip(W,b)])","[2, 3]\n[-2, 1]","Chaque score additionne seulement les caractéristiques d’un exemple. Les mêmes W et b restent en dehors de la boucle."),
  },
  "produit-scalaire": {
    simple:"Pour comparer une question et un texte, on multiplie leurs nombres rangés à la même position. Deux valeurs de même signe ajoutent des points, des valeurs de signes opposés en retirent. Le score est la somme de toutes ces contributions.",
    real:real("Retrouver un passage avec Dense Passage Retrieval","Karpukhin et al. encodent séparément les questions et les passages, puis les classent par produit scalaire. Le passage déjà encodé peut être conservé pendant que les questions changent. Les deux coordonnées ci-dessous sont choisies pour le calcul.",{id:"ACA-LNG-DPR",at:"§3.1, Dense Passage Retrieval, équation 1"}),
    title:"Faire changer le classement en changeant la question",setup:"Deux passages ont des vecteurs fixes A = [3, 1] et B = [1, 3]. Les quatre nombres sont des coordonnées de démonstration. Dans DPR, leur sens est appris.",
    states:[
      state("Question [2, 1]",chart("Similarité question–passage","points",0,8,[["Passage A",7],["Passage B",5]]),"Pour A, 2 × 3 + 1 × 1 = 7. Pour B, 2 × 1 + 1 × 3 = 5. La première coordonnée de la question pèse davantage.","La recherche top-1 retient A."),
      state("Question [1, 2]",chart("Même collection, autre représentation de la question","points",0,8,[["Passage A",5],["Passage B",7]]),"Intervertis les coordonnées de la question. A reçoit 1 × 3 + 2 × 1, tandis que B reçoit 1 × 1 + 2 × 3.","B devient le premier passage sans modifier l’index des passages."),
    ],insight:"Le produit renvoie un score pour une paire. Le rang exige ensuite une comparaison entre plusieurs passages. Un score de 7 ne représente pas une probabilité ni un certificat que le texte contient la bonne réponse.",
    challenge:ask("Que produit le classement si on double les deux coordonnées de la même question ?","Chaque produit double. L’ordre demeure identique puisque tous les scores sont multipliés par le même nombre positif."),
    source:{id:"ACA-LNG-DPR",at:"§3.1, encodage question/passage et score du produit scalaire"},code:python("docs = {'A': [3, 1], 'B': [1, 3]}\nfor q in ([2, 1], [1, 2]):\n    scores = {k: sum(x*y for x,y in zip(q,v)) for k,v in docs.items()}\n    print(scores, max(scores, key=scores.get))","{'A': 7, 'B': 5} A\n{'A': 5, 'B': 7} B","Changer q refait les scores sans recalculer les représentations stockées dans docs."),
  },
  "somme-ponderee": {
    simple:"Deux personnes ont relevé deux températures différentes. Si tu fais davantage confiance à la première, sa mesure doit tirer la moyenne vers elle. Chaque poids règle la part d’une valeur dans la réponse.",
    real:real("Le mélange de valeurs dans une tête d’attention","Dans la formule Attention(Q, K, V) de Vaswani et al., chaque ligne de poids multiplie les vecteurs de V puis les additionne. La sortie d’une tête peut donc contenir des contributions de plusieurs positions. Le thermomètre est ici une illustration à une seule coordonnée.",attention("§3.2.1, équation 1 et figure 2",4)),
    title:"Séparer la valeur d’un capteur de sa contribution",setup:"Le capteur A indique 10 °C et B indique 30 °C. Les poids sont positifs et leur somme vaut 1. Modifie seulement la confiance relative.",
    states:[
      state("Même confiance",chart("Contributions et température finale","°C",0,30,[["A · 0,5 × 10",5],["B · 0,5 × 30",15],["Sortie",20]]),"Chaque mesure compte pour moitié. A apporte 5 degrés à la somme et B en apporte 15.","La température combinée est 20 °C, au milieu des deux mesures."),
      state("A compte neuf fois plus",chart("Contributions quand les poids sont 0,9 et 0,1","°C",0,30,[["A · 0,9 × 10",9],["B · 0,1 × 30",3],["Sortie",12]]),"Les mesures restent 10 et 30, mais la part de A passe à 0,9. La somme vaut 9 + 3.","La sortie descend à 12 °C. Déplacer une masse de 0,4 de B vers A fait varier la moyenne de 0,4 × (10 − 30) = −8 °C."),
    ],insight:"Un poids de 0,9 et une contribution de 9 sont deux quantités différentes. Pour expliquer la sortie, lis ensemble le poids et la valeur qu’il multiplie. Dans l’attention, le poids vient du score entre requête et clé. Il indique quelle fraction de la valeur est utilisée, sans garantir que la source soit fiable.",
    challenge:ask("Une somme de poids positifs totalisant 1 pourrait-elle donner 35 °C ici ?","Non. Le mélange doit rester entre 10 et 30 °C. Une valeur extérieure inviterait à vérifier les poids, leur somme ou une opération supplémentaire."),
    source:attention("§3.2, attention comme somme pondérée de valeurs",3),code:python("for a in (0.5, 0.9):\n    print(f'{a*10:.1f} + {(1-a)*30:.1f} = {a*10+(1-a)*30:.1f}')","5.0 + 15.0 = 20.0\n9.0 + 3.0 = 12.0","On multiplie chaque poids par sa propre mesure avant de les additionner."),
  },
  softmax: {
    simple:"Un modèle peut donner trois notes à trois mots. Softmax transforme les écarts entre notes en parts d’un même total. Quand l’un gagne de la part, il en reste moins pour les autres.",
    real:real("Choisir un mot en sortie du Transformer","Après le décodeur de traduction, la couche linéaire et le softmax convertissent sa sortie en probabilités sur le vocabulaire. Le schéma réduit ce vocabulaire à trois candidats et utilise des notes fabriquées.",attention("§3.4, Embeddings and Softmax",5)),
    title:"Doubler le poids brut d’un mot",setup:"Au départ, « thé », « café » et « eau » ont tous un score nul. On ajoute ln 2 au seul score de « thé ». Les barres indiquent les parts après normalisation.",
    states:[
      state("Trois notes égales",chart("Distribution de départ","%",0,100,[["thé",100/3],["café",100/3],["eau",100/3]]),"L’exponentielle de zéro vaut 1. Les trois poids bruts valent donc 1 et leur somme vaut 3.","Chaque candidat obtient 1/3. Des scores égaux imposent des parts égales."),
      state("Avantage ln 2 pour thé",chart("Après renormalisation des trois parts","%",0,100,[["thé",50],["café",25],["eau",25]]),"Le poids brut de « thé » passe de 1 à exp(ln 2) = 2. Le nouveau dénominateur est 2 + 1 + 1 = 4. Les deux autres scores sont toujours zéro.","« thé » reçoit 2/4. Chacun des autres reçoit 1/4. Le rapport thé/café a doublé, tandis que la probabilité de « thé » passe de 1/3 à 1/2."),
    ],insight:"Ajouter la même constante aux trois scores multiplie tous les poids bruts par le même facteur. Ce facteur s’annule à la division. On peut ainsi retirer le plus grand score avant les exponentielles pour stabiliser le calcul.",
    challenge:ask("Si l’on ajoute encore ln 2 au seul score de « thé », quelle part prend-il ?","Les poids bruts deviennent [4, 1, 1]. La part de « thé » atteint 4/6, soit deux tiers."),
    source:attention("§3.4, distribution du prochain token",5),code:python("from math import exp, log\nfor scores in ([0,0,0], [log(2),0,0], [2*log(2),0,0]):\n    w = [exp(v-max(scores)) for v in scores]\n    print([round(a/sum(w), 3) for a in w])","[0.333, 0.333, 0.333]\n[0.5, 0.25, 0.25]\n[0.667, 0.167, 0.167]","Les sorties affichées sont arrondies. Les valeurs internes sont normalisées avant cet arrondi."),
  },
  activation: {
    simple:"Une unité ReLU laisse passer les valeurs positives et met les valeurs négatives à zéro. Deux de ces unités peuvent répondre à deux directions opposées du même signal.",
    real:real("Les unités ReLU du classifieur d’images PyTorch","Dans le Quickstart, les deux couches cachées sont chacune suivies d’une ReLU. La couche suivante peut recombiner les activités conservées. Notre paire de détecteurs de bord réduit ce principe à deux unités aux poids choisis.",quick),
    title:"Détecter un bord clair ou sombre sans perdre son intensité",setup:"On appelle x le contraste droite moins gauche. Crée deux unités, A = max(0, x) et B = max(0, −x). Un dernier calcul additionne leurs sorties.",
    states:[
      state("Bord croissant",grid("Trajet d’un contraste +6",["Avant ReLU","Après ReLU"],[["A",["+6","6"]],["B",["−6","0"]],["Somme",["0","6"]]]),"Quand x = 6, la branche A transmet six. L’autre branche reçoit −6 et devient silencieuse.","La somme vaut 6. L’identité de la branche active indique le sens du bord."),
      state("Bord décroissant",grid("Trajet d’un contraste −6",["Avant ReLU","Après ReLU"],[["A",["−6","0"]],["B",["+6","6"]],["Somme",["0","6"]]]),"Inverse le sens du bord. La valeur positive arrive maintenant dans B et la valeur négative dans A.","La somme est toujours 6. La combinaison des deux ReLU calcule |x|, avec une pente différente de chaque côté de zéro."),
    ],insight:"Sans l’étape non linéaire, ajouter x et −x donnerait toujours zéro. La ReLU change donc la fonction que la combinaison suivante peut représenter.",
    challenge:ask("Après avoir seulement conservé A + B, peut-on retrouver le sens du bord ?","Non. +6 et −6 donnent la même somme. Il faudrait conserver les deux sorties séparées ou garder A − B."),
    source:quick,code:python("for x in (6, -6, 0):\n    a, b = max(0,x), max(0,-x)\n    print(x, a, b, a+b, a-b)","6 6 0 6 6\n-6 0 6 6 -6\n0 0 0 0 0","Les deux dernières colonnes reconstruisent respectivement la magnitude et le contraste signé."),
  },
  normalisation: {
    simple:"Pour savoir si une mesure est haute, on peut la comparer aux autres mesures du même groupe. LayerNorm centre le groupe autour de sa moyenne, puis change son unité en divisant par sa dispersion.",
    real:real("Les caractéristiques d’une position dans le Transformer","Le Transformer de 2017 applique LayerNorm après l’addition résiduelle de chaque sous-couche. Ba et al. définissent des statistiques calculées sur les composantes d’un exemple. Les paramètres de gain et de décalage sont ensuite appliqués à chaque composante.",{id:"ACA-LNG-LAYERNORM",at:"§3, Layer normalization, équations 3–4"}),
    title:"Deux tokens différents peuvent-ils avoir la même sortie normalisée ?",setup:"Observe un token à la fois, avec deux caractéristiques. Pour calculer exactement à la main, fixe le gain à 1, le biais à 0 et ε à 0 sur ces deux cas de variance strictement positive.",
    states:[
      state("État [2, 6]",grid("Normalisation pour un token",["Valeur","Écart à 4","Écart / 2"],[["Canal 1",["2","−2","−1"]],["Canal 2",["6","2","1"]]]),"La moyenne est 4. Les écarts valent −2 et 2. La moyenne de leurs carrés vaut 4, donc l’écart-type vaut 2.","La sortie est [−1, 1]. Sa moyenne vaut zéro."),
      state("Décaler de +10",grid("L’écart relatif survit au décalage",["Valeur","Écart à 14","Écart / 2"],[["Canal 1",["12","−2","−1"]],["Canal 2",["16","2","1"]]]),"Ajoute dix aux deux composantes du même token. La moyenne monte aussi de dix. Les écarts et l’écart-type sont donc inchangés.","La sortie de cet exemple reste [−1, 1]. On ne peut plus en déduire le niveau moyen d’origine."),
    ],insight:"L’unité de calcul est la représentation d’un token dans cet exemple. Une opération qui calcule sa moyenne sur tous les tokens d’un lot mélange des informations différentes. En pratique ε stabilise la division lorsque les composantes se ressemblent.",
    challenge:ask("Si les deux composantes valent 7, que reste-t-il avant le gain et le biais avec ε > 0 ?","Les deux écarts valent zéro. Le dénominateur vaut √ε et les deux sorties valent zéro."),
    source:attention("§3.1, residual connection followed by layer normalization",3),code:python("from math import sqrt\nfor x in ([2,6], [12,16], [7,7]):\n    m = sum(x)/len(x)\n    v = sum((t-m)**2 for t in x)/len(x)\n    print([round((t-m)/sqrt(v+1e-8), 4) for t in x])","[-1.0, 1.0]\n[-1.0, 1.0]\n[0.0, 0.0]","Ici ε est positif pour accepter aussi la troisième ligne. L’affichage arrondi masque son très faible effet sur les deux premières."),
  },
  residuel: {
    simple:"Pour corriger un dessin, on peut garder le dessin de départ et lui ajouter seulement les retouches. Dans une connexion résiduelle, une branche garde le signal d’entrée et une autre calcule ce qu’il faut y ajouter.",
    real:real("Comment le Transformer raccorde ses sous-couches","Vaswani et al. additionnent l’entrée d’une sous-couche et sa sortie, puis appliquent une normalisation. La largeur commune du modèle permet d’additionner les coordonnées correspondantes. Ici, on observe uniquement le nœud d’addition, avant LayerNorm.",attention("§3.1, Encoder and Decoder Stacks, figure 1",3)),
    title:"Suivre séparément la copie et la correction",setup:"Le signal x vaut [4, 1]. Les deux branches retournent des vecteurs de même longueur. Chaque colonne du dessin correspond à la même caractéristique.",
    states:[
      state("Aucune retouche",grid("Somme coordonnée par coordonnée",["Canal 1","Canal 2"],[["Copie x",["4","1"]],["Correction F(x)",["0","0"]],["À la jonction",["4","1"]]],residualScale),"Ajoute zéro à chaque composante. Le signal parvient intact à la jonction, même si la branche de calcul ne produit rien.","La sortie de l’addition vaut [4, 1]. La normalisation qui peut suivre est une opération distincte."),
      state("Retoucher les deux canaux",grid("Seule la correction change",["Canal 1","Canal 2"],[["Copie x",["4","1"]],["Correction F(x)",["−1","2"]],["À la jonction",["3","3"]]],residualScale),"Conserve x identique. Le premier canal reçoit une correction de −1 et le second de +2. Les deux chemins sont alignés avant la somme.","La jonction produit [3, 3]. Pour retrouver cette correction, on peut soustraire l’entrée à la sortie avant normalisation."),
    ],insight:"Au retour du gradient, la branche identité transmet directement une contribution et la branche de calcul en transmet une autre. Leur somme dépend du calcul de F. Le raccourci seul ne garantit pas la croissance ou la conservation du gradient total.",
    challenge:ask("Pour que la jonction renvoie [0, 0], la branche de correction doit-elle être silencieuse ?","Avec x = [4, 1], elle doit fournir [−4, −1]. Une correction nulle laisserait passer x."),
    source:attention("§3.1, LayerNorm(x + Sublayer(x))",3),code:python("x = [4, 1]\nfor delta in ([0,0], [-1,2], [-4,-1]):\n    print([a+b for a,b in zip(x,delta)])","[4, 1]\n[3, 3]\n[0, 0]","Chaque paire de coordonnées est ajoutée indépendamment. Le script s’arrête à la jonction résiduelle."),
  },
}
