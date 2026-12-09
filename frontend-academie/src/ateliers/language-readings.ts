import type { CaseStudy, Visual } from "./types"
import { bars, mark, matrix, python, real, source, state, test } from "./language-format"

const passage = (key: string, page: number, at: string) => ({ ...source(key, at), page })
const published = (title: string, detail: string, key: string, page: number, at: string) => ({
  ...real(title, detail, key, at), source: passage(key, page, at),
})

function route(rejoin: boolean): Visual {
  return {
    kind: "graph", title: rejoin ? "Deux chemins rejoignent le même arrêt" : "Chaque quai mène à son propre terminus",
    nodes: [
      { id: "ticket", label: "Billet", column: 0, row: 1 },
      { id: "depart", label: "Départ", column: 1, row: 1 },
      { id: "a", label: "Quai A", column: 2, row: 0, tone: "accent" },
      { id: "b", label: "Quai B", column: 2, row: 2, tone: "amber" },
      ...(rejoin ? [{ id: "parc", label: "Parc", column: 3, row: 1 }] : [
        { id: "parc", label: "Parc", column: 3, row: 0 },
        { id: "lac", label: "Lac", column: 3, row: 2 },
      ]),
    ],
    edges: [
      { from: "ticket", to: "depart" }, { from: "depart", to: "a", label: "½" },
      { from: "depart", to: "b", label: "½" }, { from: "a", to: "parc" },
      { from: "b", to: rejoin ? "parc" : "lac" },
    ],
  }
}

export const readingCases: Record<string, CaseStudy> = {
  "lecture-transformer": {
    simple: "Pour distinguer deux occurrences d’un même mot, le Transformer d’origine ajoute une signature numérique de leur position. Une paire sinus–cosinus permet aussi de retrouver une relation entre deux places.",
    real: published("Les positions sinus–cosinus dans le traducteur WMT", "Vaswani et ses collègues attribuent des fréquences différentes à des paires de coordonnées. Ils motivent ce choix par la possibilité de représenter un décalage fixe par une transformation linéaire. Sur le jeu de développement anglais–allemand newstest2013, le tableau 3 donne 25,8 BLEU avec les sinusoïdes et 25,7 avec des positions apprises.", "ATTN",6,"v7, § 3.5, Positional Encoding, et renvoi au tableau 3, ligne E"),
    title: "Déplacer deux mots ensemble conserve leur écart", setup: "On isole la première paire de coordonnées, [sin(position), cos(position)], en radians. Pour comparer deux positions on multiplie leurs coordonnées terme à terme et on additionne. Les nombres affichés sont arrondis après calcul.",
    states: [
      state("Positions 0 et 1", matrix("Les signatures changent dès le premier pas",["Sinus","Cosinus"],[["Position 0","0,000","1,000"],["Position 1","0,841","0,540"],["Produits","0,000",mark("0,540")]]), "Le score vaut 0 × sin(1) + 1 × cos(1). On obtient environ 0,5403.", "Le premier mot est en position zéro et son voisin un pas plus loin."),
      state("Positions 2 et 3", matrix("Les mêmes mots, deux cases plus loin",["Sinus","Cosinus"],[["Position 2","0,909","−0,416"],["Position 3","0,141","−0,990"],["Produits",mark("0,128"),mark("0,412")]]), "On décale ensemble les deux positions de deux cases. Chaque produit change. Leur somme vaut encore environ 0,5403, car sin(a)sin(b) + cos(a)cos(b) = cos(a−b).", "Ce score particulier dépend uniquement du décalage. À deux pas, il vaudrait cos(2) ≈ −0,4161."),
    ],
    insight: "Le réseau complet combine aussi les embeddings des mots, les autres fréquences et des projections apprises. Ce calcul expose une relation disponible dans les signatures. Il ne garantit pas la qualité de traduction loin des longueurs d’entraînement.",
    challenge: test("Peut-on distinguer un voisin à gauche d’un voisin à droite avec ce seul produit scalaire ?", "Non. Cosinus donne la même valeur pour +1 et −1. D’autres combinaisons des deux coordonnées, dont une différence de produits donnant un sinus, peuvent conserver le signe."),
    source: passage("ATTN",6,"v7, § 3.5, formules paires et impaires de PE"),
    code: python("Vérifier une relation de position sans bibliothèque de modèle", `from math import sin, cos
for a, b in ((0, 1), (2, 3), (2, 4), (3, 2)):
    score = sin(a)*sin(b) + cos(a)*cos(b)
    print(a, b, f"{score:.4f}")`, "0 1 0.5403\n2 3 0.5403\n2 4 -0.4161\n3 2 0.5403", "Les deux premiers couples isolent une translation commune. Le dernier inverse l’orientation."),
  },
  "lecture-bert": {
    simple: "Répondre à une question sur un texte peut consister à pointer le premier et le dernier mot d’un passage. Il faut aussi pouvoir répondre que le texte ne suffit pas.",
    real: published("Comment BERT s’abstient sur SQuAD 2.0", "Devlin et ses collègues représentent une absence de réponse par un début et une fin sur [CLS]. À la prédiction, le meilleur extrait doit dépasser ce score d’une marge τ choisie sur la validation. Le tableau 3 sépare les résultats de validation et de test.", "BERT",7,"v2, § 4.3, seuil τ, score nul et tableau 3"),
    title: "La réponse est-elle vraiment « rue des Lilas » ?", setup: "Un petit lecteur reçoit « Où ? » avec le passage « rue des Lilas ». Les scores de début pour rue, des, Lilas valent [3, 0, 1] et ceux de fin [0, 0, 4]. Pour [CLS], les deux scores sont 2 et 3. Une case montre début + fin, avec la fin au même endroit ou plus loin.",
    states: [
      state("Marge exigée de 1", matrix("Score des extraits, lignes de début × colonnes de fin",["rue","des","Lilas"],[["rue","3","3",mark("7","green")],["des","interdit","0","4"],["Lilas","interdit","interdit","5"]]), "La case rue → Lilas cumule 3 + 4 = 7. Le score nul est 2 + 3 = 5. À τ = 1, il faut dépasser 6 strictement.", "7 > 6, le système extrait « rue des Lilas »."),
      state("Marge exigée de 2", bars("Comparer le meilleur extrait à la nouvelle barre à franchir","points",8,[["[CLS], sans marge",5],["[CLS] + marge",7,"amber"],["Meilleur extrait",7,"accent"]]), "Le texte et tous les scores sont identiques. Changer seulement τ de un à deux porte la barre à 7.", "L’égalité ne suffit pas dans la règle publiée. Le lecteur s’abstient."),
    ],
    insight: "Monter le seuil favorise les abstentions. Cela peut éviter d’inventer un extrait pour une question sans réponse et aussi écarter un extrait correct. La validation sert à régler cet arbitrage.",
    challenge: test("Pourquoi ne pas prendre comme réponse un début situé sur Lilas et une fin située sur rue ?", "Ces positions ne délimitent aucun extrait continu dans l’ordre du texte. Le maximum est calculé uniquement parmi les paires dont la fin suit ou égale le début."),
    source: passage("BERT",7,"v2, § 4.2–4.3, meilleur span valide et condition stricte de réponse"),
    code: python("Trouver l’extrait puis décider de le rendre", `mots = "rue des Lilas".split()
debut, fin = [3, 0, 1], [0, 0, 4]
score, i, j = max((debut[i]+fin[j], i, j)
                  for i in range(3) for j in range(i, 3))
for marge in (1, 2):
    reponse = " ".join(mots[i:j+1]) if score > 5 + marge else "sans réponse"
    print(score, reponse)`, "7 rue des Lilas\n7 sans réponse", "La recherche d’extrait et la décision d’abstention sont deux calculs successifs."),
  },
  "lecture-rag": {
    simple: "Une partie de la connaissance d’un système RAG réside dans des documents remplaçables. Un même modèle peut donc changer de réponse quand on échange l’édition de son index.",
    real: published("Deux éditions de Wikipédia, 82 changements de dirigeants", "Lewis et ses collègues interrogent leur modèle Natural Questions avec des index de décembre 2016 et décembre 2018. Rapportée aux dirigeants attendus en 2018, l’exactitude publiée est de 68 % avec l’index de 2018 et de 4 % avec celui de 2016. Leur protocole construit les questions à partir de fonctions dont le titulaire a changé.", "RAG",8,"v4, Index hot-swapping, résultats avec dates concordantes ou discordantes, début p. 7"),
    title: "Un annuaire miniature change de salle de lecture", setup: "Question fictive : « Dans quelle salle est le club ? » Le générateur donne 0,9 à la salle nommée dans la fiche et 0,1 à l’autre. L’index renvoie une fiche principale de poids 0,8 et une fiche secondaire de poids 0,2. On change seulement l’édition de la fiche principale.",
    states: [
      state("Édition d’hiver", matrix("Les deux fiches annoncent la salle bleue",["Poids","P(bleue | fiche)","P(verte | fiche)"],[["Principale","0,8","0,9","0,1"],["Secondaire","0,2","0,9","0,1"],["Mélange","1",mark("0,90"),"0,10"]]), "La salle bleue obtient 0,8 × 0,9 + 0,2 × 0,9 = 0,90. Le modèle réutilise la même règle devant chaque document.", "La réponse privilégiée est bleue."),
      state("Édition de printemps", matrix("Une édition plus récente déplace le club",["Poids","P(bleue | fiche)","P(verte | fiche)"],[["Principale","0,8","0,1",mark("0,9")],["Secondaire","0,2","0,9","0,1"],["Mélange","1","0,26",mark("0,74","green")]]), "La fiche principale annonce maintenant verte. L’autre garde l’ancienne salle. La probabilité de verte devient 0,8 × 0,9 + 0,2 × 0,1.", "La salle verte passe en tête à 0,74, sans ajuster les paramètres du générateur."),
    ],
    insight: "Lorsque la référence est le dirigeant de 2016, les auteurs obtiennent 70 % de réponses correctes avec l’index de 2016 et 12 % avec celui de 2018. La mise à jour améliore donc l’accord avec certaines références et le dégrade avec d’autres. L’atelier calcule des probabilités sur deux salles fictives.",
    challenge: test("Si la question demande la salle d’hiver mais que seule l’édition de printemps est disponible, un score de 0,74 garantit-il la bonne réponse ?", "Non. Ce score concerne la réponse conditionnée par ces fiches. Pour une question historique il faut sélectionner une source qui couvre l’époque demandée."),
    source: passage("RAG",8,"v4, Index hot-swapping, comparaison historique"),
    code: python("Remplacer un document et garder le même générateur", `for principale in ("bleue", "verte"):
    fiches = [(0.8, principale), (0.2, "bleue")]
    scores = [sum(w*(0.9 if texte == salle else 0.1) for w,texte in fiches)
              for salle in ("bleue", "verte")]
    print(principale, [round(p, 2) for p in scores])`, "bleue [0.9, 0.1]\nverte [0.26, 0.74]", "Les colonnes affichées sont les probabilités des réponses bleue et verte."),
  },
  "lecture-lora": {
    simple: "Une adaptation a un budget. Le dépenser sur les requêtes peut changer où une tête regarde. En dépenser une partie sur les valeurs peut aussi changer ce que la tête rapporte depuis les positions choisies.",
    real: published("GPT-3, même budget pour plusieurs emplacements LoRA", "Au tableau 5, Hu et ses collègues répartissent environ 18 millions de paramètres entraînables entre les projections. Adapter les requêtes seules au rang 8 donne 70,4 % en validation WikiSQL. Répartir le budget entre requêtes et valeurs au rang 4 donne 73,7 %. Le matériel, les tâches et le budget sont communs aux colonnes du tableau. Répartir le rang entre Q et V modifie à la fois les matrices touchées et la dimension maximale de chaque correction.", "LORA",10,"v2, § 7.1, tableau 5, lignes Rank et WikiSQL"),
    title: "Une tête peut-elle remonter une valeur absente ?", setup: "Deux sources A et B ont des états différents. Avant adaptation, leurs valeurs portent toutes deux 2 sur la coordonnée observée. Les projections sont carrées de largeur 4. Un adaptateur de rang r demande 4r + 4r coefficients. On compare deux répartitions du budget de seize coefficients.",
    states: [
      state("Tout sur les requêtes", matrix("Q de rang 2, V gelée",["Poids d’attention","Valeur lue","Contribution"],[["A","¼","2","0,5"],["B","¾","2","1,5"],["Somme","1","—",mark("2")]]), "Même si l’adaptateur Q changeait encore les poids, il combinerait deux fois la valeur 2. Toute moyenne pondérée de ces deux valeurs vaut 2.", "Les seize coefficients sur Q ne peuvent pas augmenter cette coordonnée depuis ces sources figées."),
      state("Partager entre Q et V", matrix("Q et V de rang 1, même total de coefficients",["Poids d’attention","Valeur lue","Contribution"],[["A","¼","2","0,5"],["B","¾",mark("4"),"3"],["Somme","1","—",mark("3,5","green")]]), "Les deux blocs utilisent huit coefficients chacun. On garde le même partage d’attention pour isoler l’effet de V. Une correction de rang un peut ajouter 2 à B et 0 à A si elle lit une caractéristique présente seulement en B.", "La coordonnée remonte à 3,5. La modification vient du contenu transporté."),
    ],
    insight: "L’emplacement des paramètres change les transformations accessibles. Le second montage perd aussi une direction possible dans Q. Cet exemple construit illustre le mécanisme sans reproduire une validation WikiSQL.",
    challenge: test("Si A et B avaient exactement le même état d’entrée à la projection V, pourrait-on encore ajouter 2 uniquement à B avec une projection partagée ?", "Non. Une même transformation appliquée à deux entrées identiques donne la même valeur. Il faut une caractéristique qui distingue effectivement leurs états."),
    source: passage("LORA",10,"v2, § 7.1, budget fixe et types de matrices adaptés"),
    code: python("Vérifier le budget et la coordonnée remontée", `def taille(r):
    return 4*r + r*4

def lecture(valeurs):
    return sum(p*v for p,v in zip([0.25, 0.75], valeurs))

print(taille(2), lecture([2, 2]))
print(2 * taille(1), lecture([2, 4]))`, "16 2.0\n16 3.5", "Une allocation identique en nombre de coefficients permet ici deux résultats différents."),
  },
  "lecture-mtp": {
    simple: "Certains choix changent toute la suite. Avec plusieurs horizons, l’entraînement peut faire compter ce choix plusieurs fois, parce que les cibles plus lointaines dépendent elles aussi de lui.",
    real: published("Les chemins et les points de choix dans l’article MTP", "La figure 9 présente une transition difficile dont les conséquences sont également difficiles à anticiper. L’annexe L.3 oppose une bifurcation à effets durables à deux branches qui se rejoignent. Les auteurs avancent cet argument dans un modèle simplifié de trajectoires.", "MTP",8,"v1, figure 9, discussion de § 5.1, et annexe L.3, figure S17"),
    title: "Deux quais, un ou deux terminus", setup: "Les trajets, équiprobables, suivent Billet → Départ → Quai A ou B → terminus. Deux têtes prédisent à +1 et +2. On suit seulement les deux préfixes avant le choix de quai. On suppose que les deux têtes prédisent exactement les fréquences des trajets. Une cible certaine coûte −log₂(1) = 0. Chacune des deux issues équiprobables coûte −log₂(½) = 1 bit.",
    states: [
      state("Deux destinations", route(false), "Depuis Billet, +1 donne Départ à coup sûr, +2 hésite sur le quai. Depuis Départ, +1 hésite sur le quai et +2 sur le terminus, lié au quai. Les quatre pertes idéales valent [0, 1] puis [1, 1] bits.", "La somme de ces quatre termes vaut 3 bits. L’incertitude de la bifurcation se retrouve jusque dans la destination."),
      state("Un terminus commun", route(true), "On change seulement la destination de B, qui rejoint maintenant le parc. Les deux prédictions de quai coûtent encore un bit chacune. Depuis Départ, +2 peut désormais annoncer Parc avec certitude.", "La somme descend à 2 bits. La branche locale existe encore, mais n’introduit plus d’incertitude sur la destination."),
    ],
    insight: "Le comptage porte sur les pertes de ces têtes et de ces préfixes, pas sur un gain mesuré. Les têtes éloignées reçoivent le préfixe commun. Elles ne voient pas quel quai sera effectivement emprunté.",
    challenge: test("Avec seulement la tête +1, les deux tracés auraient-ils des pertes différentes sur ces deux préfixes ?", "Non. Depuis Billet, Départ est certain et coûte zéro. Depuis Départ, le choix du quai coûte un bit. La destination n’est jamais une cible à +1 pour ces préfixes."),
    source: passage("MTP",26,"v1, annexe L.3 et figure S17, effets durables ou branches réunies"),
    code: python("Retrouver les pertes à partir des deux trajets", `from collections import Counter
from math import log2
for terminus_b in ("Lac", "Parc"):
    routes = [["Billet", "Départ", "A", "Parc"],
              ["Billet", "Départ", "B", terminus_b]]
    pertes = []
    for position in (0, 1):
        for horizon in (1, 2):
            comptes = Counter(r[position+horizon] for r in routes)
            pertes.append(-sum((n/2)*log2(n/2) for n in comptes.values()))
    print(terminus_b, int(sum(pertes)))`, "Lac 3\nParc 2", "Les comptes représentent les issues possibles à horizon fixé avant que le quai soit connu."),
  },
}
