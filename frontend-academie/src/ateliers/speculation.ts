import type { CaseStudy, Visual } from "./types"
import type { Citation } from "../types"

const cite = (id: string, page: number, at: string): Citation => ({ id, page, at })
const verify = cite("AC-SPEC-DECODE",4,"§3.2–3.3, définition 3.7 et théorème 3.8, coût relatif du brouillon")
const eagle = cite("AC-EAGLE",4,"§3, figures 5 et 6, représentation courante et token décalé dans EAGLE")
const flash = cite("AC-DFLASH",5,"§4.2, Loss weighting, équation 4")
const spark = cite("AC-DSPARK",8,"§3.2, algorithme 1, survie des préfixes et courbe SPS(B)")

function roundTime(draft: number): Visual {
  return { kind:"timeline",title:"Un tour vérifie deux propositions",unit:"ms",end:52,lanes:[
    {label:"Brouillon",spans:[{start:0,end:draft,label:"Proposer 1",tone:"amber"},{start:draft,end:2*draft,label:"Proposer 2",tone:"amber"}]},
    {label:"Cible",spans:[{start:2*draft,end:2*draft+20,label:"Vérifier ensemble",tone:"accent"}]},
  ]}
}
function fork(tokenKnown: boolean): Visual {
  return {kind:"graph",title:tokenKnown?"L’identité tirée distingue les deux suites":"Deux suites partagent la même entrée",
    nodes:tokenKnown?[
      {id:"f",label:"État du préfixe",column:0,row:1},
      {id:"tea",label:"Même état + « thé »",column:1,row:0,tone:"accent"},
      {id:"milk",label:"Même état + « lait »",column:1,row:2,tone:"amber"},
      {id:"a",label:"État visé +2",column:2,row:0,tone:"accent"},
      {id:"b",label:"État visé −2",column:2,row:2,tone:"amber"}
    ]:[
      {id:"f",label:"Même état du préfixe",column:0,row:1},
      {id:"m",label:"Prédiction unique z",column:1,row:1},
      {id:"a",label:"État visé +2",column:2,row:0,tone:"accent"},
      {id:"b",label:"État visé −2",column:2,row:2,tone:"amber"}
    ], edges:tokenKnown?[
      {from:"f",to:"tea"},{from:"f",to:"milk"},{from:"tea",to:"a"},{from:"milk",to:"b"}
    ]:[{from:"f",to:"m"},{from:"m",to:"a"},{from:"m",to:"b"}]}
}
function schedule(five: number): Visual {
  const values = [200,261,289.6,4.32*five]
  if (five===75) values.push(280.2)
  return {kind:"bars",title:"Débit estimé en allongeant les préfixes",unit:"tokens/s",max:350,bars:values.map((value,i)=>({label:"B = "+(i+2),value,tone:value===Math.max(...values)?"green":"accent"}))}
}

export const cases: Record<string,CaseStudy> = {
  "article-speculative-decoding":{
    simple:"Si quelqu’un prépare deux mots que tu peux vérifier d’un seul regard, tu peux avancer plus vite. Mais s’il met longtemps à préparer les mots, même de bonnes propositions peuvent te ralentir. Le papier chiffre les deux côtés de cet échange.",
    real:{title:"Deux brouillons T5 pour une même traduction",detail:"Au tableau 2, sur la traduction anglais–allemand à température nulle, T5-small atteint un facteur 3,4 et T5-large un facteur 1,7 avec la même cible T5-XXL. La cible a accepté davantage de propositions avec le grand brouillon. Le coût de les produire compte aussi.",source:cite("AC-SPEC-DECODE",6,"Tableau 2, traduction En–De sur TPU v4, lot 1, température 0")},
    title:"Trouver quand le brouillon coûte trop cher",setup:"Exemple de calcul construit. Un appel cible coûte 20 ms, y compris pour vérifier notre petit bloc si le parallélisme le permet. On propose deux mots, et chaque position a 80 % de chances de passer sachant que les précédentes sont passées. À chaque tour la cible fournit aussi un token.",
    states:[
      {label:"Brouillon à 2 ms",visual:roundTime(2),operation:"La première proposition survit avec probabilité 0,8. Pour utiliser la deuxième, il faut accepter les deux, soit 0,8 × 0,8. Le nombre moyen émis est donc 1 + 0,8 + 0,64 = 2,44 tokens par tour. Les trois segments successifs prennent 2 + 2 + 20 = 24 ms.",result:"Sur de nombreux tours comparables, le coût moyen est 24/2,44 ≈ 9,84 ms par token au lieu de 20. Le facteur calculé est environ 2,03."},
      {label:"Brouillon à 16 ms",visual:roundTime(16),operation:"On conserve exactement les mêmes accords et le même coût cible. Les deux appels au brouillon durent maintenant 32 ms au total. On paie 52 ms pour obtenir les mêmes 2,44 tokens en moyenne.",result:"Le coût monte à 52/2,44 ≈ 21,31 ms par token. Malgré 80 % d’acceptation conditionnelle, la cible seule est plus rapide dans cet exemple."},
    ],insight:"Le point d’équilibre est d = 14,4 ms par proposition, car 20 + 2 × 14,4 = 20 × 2,44. En dessous, la spéculation gagne du temps en moyenne. Même à 2 ms, un tour qui rejette dès le début n’émet qu’un token en 24 ms. Le gain apparaît sur plusieurs tours. En service, la durée de vérification peut elle aussi augmenter avec le bloc et la charge. Il faut remplacer ces hypothèses par les coûts et probabilités de la configuration mesurée.",
    challenge:{question:"Si seule la seconde position devient plus difficile (50 % au lieu de 80 %), quelle espérance faut-il utiliser ?",answer:"La deuxième survit avec probabilité 0,8 × 0,5 = 0,4. L’espérance devient 1 + 0,8 + 0,4 = 2,2 tokens par tour. Le seuil du coût du brouillon descend à 12 ms."},
    source:verify,code:{title:"Calculer le coût de revient d’un token",language:"Python 3",snippet:"tokens = 1 + 0.8 + 0.8**2\nfor draft_ms in (2, 16):\n    per_token = (2*draft_ms + 20) / tokens\n    print(f'{per_token:.2f} ms/token | {20/per_token:.2f}x')",expected:"9.84 ms/token | 2.03x\n21.31 ms/token | 0.94x",why:"On divise le temps d’un tour par le nombre moyen de tokens émis. Ces durées sont des hypothèses d’illustration."},
  },
  "article-eagle":{
    simple:"Après « je bois du », le modèle peut choisir « thé » ou « lait ». Avant ce choix, les deux suites ont exactement le même passé. Dès que le mot a été choisi, son identité donne un indice supplémentaire pour prévoir la suite.",
    real:{title:"Ce qu’EAGLE ajoute à l’entrée du petit modèle",detail:"Dans l’EAGLE initial, le brouillon reçoit une séquence de représentations internes et les tokens décalés d’une position. La figure 8 compare les variantes d’entrée du brouillon. Ce changement est distinct de la vérification en arbre étudiée ailleurs dans le dossier.",source:cite("AC-EAGLE",8,"§4.3.2 et figure 8, ablation des entrées")},
    title:"Pourquoi décaler les tokens d’un cran ?",setup:"Imaginons deux suites équiprobables après le même préfixe. Pour rendre l’ambiguïté visible, une seule composante de l’état suivant vaut +2 après « thé » et −2 après « lait ». Ces états et le critère quadratique sont des choix pédagogiques.",
    states:[
      {label:"Choix du mot caché",visual:fork(false),operation:"Un prédicteur déterministe qui ne voit que l’ancien état reçoit deux fois la même entrée. Il doit rendre une seule réponse z. Si z = 0, ses erreurs carrées sont (0 − 2)² et (0 + 2)², soit 4 et 4.",result:"L’erreur quadratique moyenne vaut 4. Prendre z = 2 favorise un cas mais fait passer la moyenne à (0 + 16)/2 = 8. Pour tout choix de z, la moyenne vaut ((z − 2)² + (z + 2)²)/2 = z² + 4. Même le meilleur choix unique, z = 0, garde donc une erreur de 4."},
      {label:"Choix du mot visible",visual:fork(true),operation:"À la même prédiction de l’état suivant, fournis aussi le token qui vient d’être choisi. Les deux entrées deviennent distinguables. Dans notre table, le prédicteur peut alors rendre +2 pour « thé » et −2 pour « lait ».",result:"L’erreur tombe à zéro dans cette construction déterministe. Dans un vrai modèle, les états sont de grands vecteurs et l’approximation du brouillon reste imparfaite."},
    ],insight:"Les caractéristiques sont disponibles jusqu’à t. La cible a déjà tiré le token t + 1, mais elle ne l’a pas encore traité pour produire sa représentation interne. C’est pourquoi l’état courant et le mot tiré arrivent ensemble au brouillon. Le brouillon peut proposer la caractéristique de t + 1 pour préparer le token suivant. La cible vérifie ensuite les propositions avant leur émission.",
    challenge:{question:"Si les deux tokens conduisaient tous deux à l’état +2, quelle ambiguïté resterait dans cet exemple ?",answer:"Aucune sur cette composante. Le prédicteur constant +2 serait déjà exact. L’intérêt de voir le token dépend de la différence entre les états conditionnels."},
    source:eagle,code:{title:"Mesurer l’effet de l’information disponible",language:"Python 3",snippet:"targets = [2, -2]\nfor predictions in ([0, 0], [2, 2], [2, -2]):\n    mse = sum((p-t)**2 for p,t in zip(predictions, targets))/2\n    print(predictions, mse)",expected:"[0, 0] 4.0\n[2, 2] 8.0\n[2, -2] 0.0",why:"Ce calcul quantifie l’ambiguïté sur une coordonnée. Il ne reproduit pas l’objectif d’entraînement complet d’EAGLE."},
  },
  "article-dflash":{
    simple:"Imagine une bande de mots proposés qu’on vérifie de gauche à droite. Une erreur au tout début fait jeter même les bons mots placés après elle. Pendant l’entraînement, DFlash donne donc davantage de poids aux premières positions du bloc.",
    real:{title:"La pondération selon la distance dans DFlash",detail:"À l’équation 4, Chen et al. multiplient la perte de la position k par une exponentielle qui décroît avec k. Sur Math500, la figure 5 suit la longueur moyenne acceptée au fil des époques d’entraînement, avec et sans cette pondération. Les chiffres de l’atelier illustrent l’équation 4.",source:cite("AC-DFLASH",13,"Annexe A.5.1, figure 5, longueur acceptée sur Math500 selon l’époque")},
    title:"Déplacer une même erreur dans un bloc",setup:"Choisissons trois positions proposées, avec des poids exp(−(k−1)/2). Leur valeur est environ 1, 0,607 et 0,368. Une seule position coûte une unité de perte dans notre exemple.",
    states:[
      {label:"Erreur au premier mot",visual:{kind:"tokens",title:"Le premier désaccord interrompt immédiatement le préfixe",lanes:[{label:"Proposition",cells:["du","thé","chaud"]},{label:"Contrôle glouton",cells:[{text:"rejet",tone:"red"},{text:"écarté",tone:"muted"},{text:"écarté",tone:"muted"}]},{label:"Poids de perte",cells:["1,000","0,607","0,368"]}]},operation:"Lors de la vérification gloutonne illustrée, la cible choisit un autre premier mot que « du ». Aucun mot proposé n’est conservé. Pour l’objectif d’entraînement construit, la perte brute [1, 0, 0] contribue 1 × 1.","result":"La somme pondérée vaut 1. Le désaccord au début prive le tour des trois positions proposées."},
      {label:"Erreur au troisième mot",visual:{kind:"tokens",title:"Le même désaccord laisse subsister les deux premiers mots",lanes:[{label:"Proposition",cells:["du","thé","chaud"]},{label:"Contrôle glouton",cells:[{text:"accepté",tone:"green"},{text:"accepté",tone:"green"},{text:"rejet",tone:"red"}]},{label:"Poids de perte",cells:["1,000","0,607","0,368"]}]},operation:"Avec les mêmes mots proposés, supposons que la cible confirme « du » et « thé », puis préfère un autre mot à « chaud ». Dans la perte d’illustration, déplace l’unité à la troisième position.","result":"Les deux premiers mots sont réutilisables. La somme pondérée de [0, 0, 1] est exp(−1) ≈ 0,368. Sans pondération, les deux sommes auraient été 1."},
    ],insight:"La perte d’entraînement est un signal continu pour modifier les paramètres. La vérification est une décision sur un préfixe. L’exemple rapproche les deux mécanismes, mais le poids 0,368 ne prédit pas la probabilité réelle d’accepter le troisième mot.",
    challenge:{question:"Que deviennent les poids lorsque le dénominateur de l’exponentielle devient très grand ?",answer:"Les exposants se rapprochent de zéro, donc les poids se rapprochent de 1. Le contraste entre une erreur précoce et une erreur tardive disparaît dans la somme pondérée."},
    source:flash,code:{title:"Calculer le poids des trois positions",language:"Python 3",snippet:"from math import exp\nweights = [exp(-k/2) for k in range(3)]\nfor loss in ([1,0,0], [0,0,1]):\n    print(f'{sum(w*x for w,x in zip(weights,loss)):.3f}')",expected:"1.000\n0.368",why:"Avec des indices Python partant de zéro, k vaut déjà la position du papier moins un."},
  },
  "article-dspark":{
    simple:"Vérifier un mot de plus peut rapporter un mot de plus. Mais si l’ajout ralentit tout le groupe, le service peut finir par en produire moins par seconde. L’ordonnanceur de DSpark compare ces deux effets.",
    real:{title:"La courbe de vitesse utilisée par l’algorithme 1",detail:"Cheng et al. mesurent le nombre de pas par seconde en fonction du nombre de positions vérifiées par la cible. Leur algorithme combine cette courbe à la probabilité estimée de conserver chaque préfixe. Il arrête la recherche au premier ajout qui n’améliore plus le débit estimé.",source:spark},
    title:"Décider s’il faut aussi vérifier le premier mot de B",setup:"Deux requêtes A et B. Les confiances conditionnelles fictives sont [0,9 ; 0,8] et [0,7 ; 0,5]. Les probabilités de survie des deux préfixes sont donc 0,9 et 0,72 pour A, 0,7 et 0,35 pour B. Une position de base par requête rapporte déjà deux tokens par tour. Les deux courbes de vitesse sont construites. Les deux premiers dessins appliquent l’algorithme 1. Le troisième garde le profil à 75 pas/s et montre comment la réservation à l’avance change la décision.",
    states:[
      {label:"Le cinquième emplacement ralentit le lot",visual:schedule(65),operation:"Les candidats triés sont A₁, A₂, B₁, B₂. Avec les deux premiers, B = 4 positions et l’espérance τ vaut 2 + 0,9 + 0,72 = 3,62. À 80 pas/s, cela fait 289,6 tokens/s. Ajouter B₁ porte τ à 4,32, mais la courbe tombe à 65 pas/s.",result:"4,32 × 65 = 280,8. L’ajout dégrade le débit estimé et l’algorithme garde les longueurs [2, 0]."},
      {label:"Le cinquième emplacement coûte moins",visual:schedule(75),operation:"Change un seul point du profil, SPS(5) de 65 à 75. Les propositions et leurs confiances sont identiques. Pour B = 5, l’espérance reste 4,32 mais le débit atteint 324 tokens/s. À B = 6, la courbe choisie vaut 60 pas/s.",result:"Le sixième emplacement donnerait (4,32 + 0,35) × 60 = 280,2. L’algorithme s’arrête à [2, 1]. Les deux politiques diffèrent par le coût du calcul, avec les mêmes brouillons."},
      {label:"Budget réservé deux pas avant",visual:{kind:"matrix",title:"Deux places réservées, quatre préfixes à départager",columns:["Survie à t − 2","Survie à t","Vérifié à t"],rows:[
        {label:"A₁",cells:["0,90","0,90",{text:"oui · place 1",tone:"green"}]},
        {label:"A₂",cells:["0,72","0,72",{text:"oui · place 2",tone:"green"}]},
        {label:"B₁",cells:["0,10","0,70",{text:"hors budget",tone:"amber"}]},
        {label:"B₂",cells:["0,05","0,35",{text:"hors budget",tone:"muted"}]},
      ]},operation:"Pour illustrer le service du §5.2, gardons le profil à 75 pas/s pour B = 5. Deux pas auparavant, la survie du troisième candidat était 0,10. Son ajout aurait donné (3,62 + 0,10) × 75 = 279 tokens/s, sous les 289,6 à deux candidats. Le quatrième n’améliorait pas le résultat non plus. Le budget réservé est donc de deux candidats, en plus des deux positions de base.",result:"Au pas courant, la survie de B₁ atteint 0,70. On trie les scores actuels, puis on attribue les deux places à A₁ et A₂. Un budget recalculé immédiatement aurait admis B₁, comme dans l’état précédent. Ici le moteur connaissait la taille du lot à l’avance."},
    ],insight:"Il faut multiplier les probabilités le long d’une branche pour estimer sa survie, et additionner ces survies pour estimer la longueur acceptée. Dans ce calcul, l’arrêt se fait au premier recul. Au §5.2, les auteurs décrivent un autre choix pour le service réel : fixer la capacité avec les confiances de deux pas plus tôt, puis attribuer les places selon les scores courants. Quand le nombre de pas par seconde décroît par paliers, le débit estimé en tokens par seconde peut remonter après une première baisse si davantage de tokens sont acceptés par pas.",
    challenge:{question:"Quel est le seuil de vitesse du cinquième emplacement pour battre 289,6 tokens/s ?",answer:"Il faut dépasser 289,6 / 4,32 ≈ 67,04 pas/s. À égalité exacte, l’algorithme 1 conserve le choix précédent car il exige une amélioration stricte."},
    source:cite("AC-DSPARK",17,"§5.2, p. 16–17, capacité réservée deux pas avant et classement courant ; voir aussi l’algorithme 1 p. 8"),code:{title:"Du score conditionnel aux places réservées",language:"Python 3",snippet:`def candidats(confiances):
    rangs = []
    for nom, suite in confiances.items():
        survie = 1.0
        for rang, c in enumerate(suite, start=1):
            survie *= c
            rangs.append((survie, nom, rang))
    return sorted(rangs, key=lambda x: (-x[0], x[1], x[2]))

def profil(confiances, vitesses):
    masse = len(confiances)  # une position de base par requête
    rendements = [masse * vitesses[0]]
    for (survie, _, _), vitesse in zip(candidats(confiances), vitesses[1:]):
        masse += survie
        rendements.append(masse * vitesse)
    return rendements

courant = {'A': [.9, .8], 'B': [.7, .5]}
for cinquieme in (65, 75):
    debits = profil(courant, [100, 90, 80, cinquieme, 60])
    k = 0  # candidats en plus des deux positions de base
    while k + 1 < len(debits) and debits[k+1] > debits[k]:
        k += 1
    print("Algorithme 1 :", k, "candidats,", round(debits[k], 1), "tokens/s")

ancien = {'A': [.9, .8], 'B': [.1, .5]}
historique = profil(ancien, [100, 90, 80, 75, 60])
budget = max(range(len(historique)), key=historique.__getitem__)
choisis = [(nom, rang) for _, nom, rang in candidats(courant)[:budget]]
print("Budget historique :", budget, "→", choisis)`,expected:"Algorithme 1 : 2 candidats, 289.6 tokens/s\nAlgorithme 1 : 3 candidats, 324.0 tokens/s\nBudget historique : 2 → [('A', 1), ('A', 2)]",why:"profil calcule un débit pour chaque nombre de candidats ajoutés. La première boucle s’arrête au premier recul. La dernière partie choisit le budget à partir des anciens scores, puis remplit ces places avec les préfixes les mieux classés au pas courant."},
  },
}
