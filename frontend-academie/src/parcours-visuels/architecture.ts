import { bars, hi, lanes, matrix, plate, ref } from "../ateliers/architecture-schema"
import type { Cell, Tone, Visual } from "../ateliers/types"
import maps from "../content/model-maps.json"
import type { Citation } from "../types"
import type { VisualGuide } from "./types"
import { modelSourceKey } from "../content/model-source"

const frame = (label: string, visual: Visual, explanation: string) => ({ label, visual, explanation })
const guide = (title: string, source: Citation, ...steps: VisualGuide["steps"]): VisualGuide => ({ title, source, steps })

function graph(title: string, nodes: [string, string, number, number, Tone?][], edges: [string, string][]): Visual {
  return {
    kind: "graph", title,
    nodes: nodes.map(([id, label, column, row, tone]) => ({ id, label, column, row, tone })),
    edges: edges.map(([from, to]) => ({ from, to })),
  }
}

const transformer = (section: string) => ref("ACA-LNG-ATTN", section)
const attention = transformer("§3.2.1, équation 1. Vecteurs construits pour le calcul.")
const gqa = ref("ACA-ARCH-GQA", "§2.1–2.2, figures 1–2. Conversion des matrices et partage entre têtes.")
const kimi = ref("TOPK-LINEAR-PAPER-PIN", "§3, équation 1. §4, figure 3. Rétention par composante et écriture delta.")
const moe = ref("ACA-ARCH-MOE", "§2–2.1, équations 1 et 3–5. Sélection des branches et somme pondérée.")
const gdn = ref("ACA-ARCH-GDN", "§3.1, équation 10. Récurrence à porte et correction par la clé.")

const mechanisms: Record<string, VisualGuide> = {
  "papier-gqa": guide("Des poids du checkpoint aux deux réponses du groupe A", { ...gqa, page: 2 },
    frame("Former le groupe", matrix("Coefficients construits, une colonne par projection", ["K", "V"], [
      ["Ancienne tête 1", "0", "2"], ["Ancienne tête 2", "2", "6"], ["Groupe A · moyenne", hi("1"), hi("4")],
    ]), "Avant de lire le texte, on rassemble deux anciennes têtes du décodeur. On moyenne leurs coefficients K entre eux, puis leurs coefficients V entre eux. Le même calcul s’applique indépendamment au groupe B."),
    frame("Écrire par position", matrix("Le groupe A reçoit deux états scalaires", ["Entrée x", "Clé = 1 × x", "Valeur = 4 × x"], [
      ["Position 1", "1", "1", "4"], ["Position 2", "2", "2", "8"],
    ]), "À chaque token, la projection partagée crée une paire clé–valeur. Les deux requêtes du groupe peuvent maintenant relire ces mêmes lignes. La moyenne portait sur les têtes du checkpoint, les positions restent distinctes."),
    frame("Lire avec deux signes", matrix("Deux softmax sur les deux lignes du cache", ["Scores", "Poids position 1", "Poids position 2", "Lecture"], [
      ["q = +1", "1, 2", "0,269", hi("0,731"), hi("6,92")], ["q = −1", "−1, −2", hi("0,731"), "0,269", hi("5,08")],
    ]), "Avec une largeur de clé égale à un, q × K donne les scores. La requête positive accorde davantage de masse à la valeur 8. Changer le signe inverse le classement et rapproche la lecture de 4."),
    frame("Compter les écritures", bars("Deux positions, quatre requêtes, une composante pour K et pour V", "scalaires KV", 16, [
      ["MHA · quatre banques", 16], ["GQA · deux banques", 8, "green"], ["MQA · une banque", 4, "amber"],
    ]), "Deux positions × deux composantes × nombre de banques donnent la taille logique. Les quatre requêtes continuent de calculer quatre sorties. Le temps par exemple du papier provient d’une expérience TPU distincte."),
  ),
  "papier-kimi-linear": guide("Corriger une mémoire à deux lignes puis la relire", { ...kimi, page: 4 },
    frame("Atténuer les lignes", matrix("Deux directions de clé, deux coordonnées de valeur", ["État précédent", "Rétention α", "Après oubli D"], [
      ["Ligne 1", "(4, 8)", "½", hi("(2, 4)")], ["Ligne 2", "(4, 8)", "¼", hi("(1, 2)")],
    ]), "Dans cette tête miniature, l’ancienne matrice a deux lignes identiques. La porte du token multiplie chaque ligne par sa propre rétention. La prédiction utilisée pour l’écriture se calcule dans cette matrice déjà atténuée."),
    frame("Lire l’association", lanes("La clé k = (1, 0) vise la première ligne de D", [
      ["Prédiction", "1 × (2, 4)", "+ 0 × (1, 2)", hi("(2, 4)")],
      ["Valeur visée", "(6, 2)"], ["Erreur", "(6, 2) − (2, 4)", hi("(4, −2)")],
    ]), "La valeur fournie par le token demande quatre unités de plus dans la première coordonnée et deux de moins dans la seconde. Une écriture purement additive ignorerait la valeur déjà relue."),
    frame("Écrire une moitié", matrix("β = ½, la direction de la clé répartit la correction", ["D", "Correction", "Nouvel état"], [
      ["Ligne 1 · k₁ = 1", "(2, 4)", "+(2, −1)", hi("(4, 3)")], ["Ligne 2 · k₂ = 0", "(1, 2)", "+(0, 0)", "(1, 2)"],
    ]), "On multiplie l’erreur par β, puis par chaque composante de la clé. Avec cette clé unitaire, seule la première ligne se déplace vers la cible. La deuxième garde le résultat de sa propre rétention."),
    frame("Changer de lecteur", matrix("Lectures brutes de la matrice mise à jour", ["Contribution ligne 1", "Contribution ligne 2", "Somme"], [
      ["q = (0,6 ; 0,8)", "(2,4 ; 1,8)", "(0,8 ; 1,6)", hi("(3,2 ; 3,4)")],
      ["q = (0 ; 1)", "(0 ; 0)", "(1 ; 2)", hi("(1 ; 2)")],
    ]), "La seconde requête est orthogonale à la clé d’écriture. Elle observe la seconde ligne après oubli, et aucun morceau de la correction. La normalisation et la porte de sortie du bloc interviennent après ces lectures."),
  ),
  "requete-attention": guide("Comment une requête choisit entre deux sources", attention,
    frame("Fixer les clés", matrix("Deux directions construites dans une tête", ["Coord. objet", "Coord. couleur"], [
      ["Clé Objet", hi("1"), "0"], ["Clé Couleur", "0", hi("1")], ["Requête initiale", "√2", "0"],
    ]), "Le vecteur de la position lectrice est projeté en Q. Ici ses deux coordonnées et les noms des axes sont choisis pour l’exercice. La même requête sera confrontée aux deux clés."),
    frame("Mesurer les accords", lanes("Produits scalaires puis division par √2", [
      ["Objet", "√2 × 1 + 0 × 0", "√2", hi("score 1")], ["Couleur", "√2 × 0 + 0 × 1", "0", "score 0"],
    ]), "La largeur de la clé vaut deux. Après la division par √2, les exponentielles des deux scores valent e et 1. Il faut encore diviser chacune par e + 1 pour obtenir une part de lecture."),
    frame("Faire pivoter Q", matrix("Chaque ligne répartit 100 % du poids", ["Objet", "Couleur"], [
      ["Q = (√2, 0)", hi("73,1 %"), "26,9 %"], ["Q = (0, √2)", "26,9 %", hi("73,1 %")], ["Q = (0, 0)", "50 %", "50 %"],
    ]), "Tourner Q vers la seconde coordonnée inverse les accords. Avec Q nul, les deux exponentielles valent un. L’attention pondère alors les deux valeurs à parts égales."),
  ),
  "cle-attention": guide("Comment une clé déplace la lecture d’une autre valeur", attention,
    frame("Associer clé et valeur", matrix("Données construites, une coordonnée par vecteur", ["Clé", "Valeur"], [
      ["Position A", "+1", "0"], ["Position B", "0", "10"],
    ]), "La requête vaut +1. La clé sert à calculer un score pour sa position, tandis que la valeur transporte le nombre à mélanger."),
    frame("Normaliser ensemble", lanes("Deux concurrents pour le même lecteur", [
      ["Score A", "+1", "exp(+1)", "poids ≈ 0,731"], ["Score B", "0", "exp(0)", "poids ≈ 0,269"], ["Lecture", "0,731 × 0", "+ 0,269 × 10", hi("≈ 2,69")],
    ]), "Le score de B vaut zéro et son exponentielle vaut un. Le dénominateur commun 1 + e détermine quelle part de sa valeur 10 atteint la sortie."),
    frame("Retourner la clé A", bars("Contribution de B à la sortie, avec la même valeur 10", "unités", 10, [
      ["Clé A = +1", 2.689], ["Clé A = −1", 7.311, "green"],
    ]), "Avec A négative, le dénominateur tombe à 1 + exp(−1). Le score de B vaut toujours zéro, mais B reçoit 73,1 % du poids. Modifier une clé peut donc modifier la contribution d’une autre position."),
  ),
  "valeur-attention": guide("Du poids de lecture au vecteur transmis", attention,
    frame("Garder les parts", lanes("Deux sources et leurs valeurs construites", [
      ["Source A", "poids ¼", "valeur (8, 4)"], ["Source B", "poids ¾", "valeur (4, 0)"],
    ]), "Les scores ont déjà été normalisés. Chaque position porte un seul poids pour ses deux coordonnées. On suit le calcul après le softmax."),
    frame("Multiplier, puis additionner", matrix("Une colonne par coordonnée de sortie", ["x", "y"], [
      ["A × ¼", "2", "1"], ["B × ¾", "3", "0"], ["Somme", hi("5"), hi("1")],
    ]), "Les deux positions contribuent au premier nombre. Pour le second, la position B a le poids le plus élevé mais transmet zéro dans cette coordonnée."),
    frame("Éditer seulement B", lanes("B passe de (4, 0) à (4, 8)", [
      ["Variation d’entrée", "(0, +8)"], ["Variation lue", "¾ × (0, +8)", hi("(0, +6)")], ["Nouvelle sortie", "(5, 1) + (0, 6)", hi("(5, 7)")],
    ]), "Aucun score ne dépend ici du changement de valeur. La perturbation suit une seule colonne de V, multipliée par le poids déjà attribué à sa position."),
  ),
  "tete-attention": guide("Suivre une ligne complète de Q jusqu’à la sortie", attention,
    frame("Projeter les entrées", graph("Une requête compare deux positions visibles", [
      ["q", "Requête +1", 0, 0, "accent"], ["a", "Clé A = 0", 1, 0], ["b", "Clé B = ln(3)", 1, 1],
    ], [["q", "a"], ["q", "b"]]), "Dans cette tête scalaire construite, les produits valent 0 et ln(3). A et B transportent respectivement les valeurs 2 et 10."),
    frame("Lire les deux valeurs", lanes("Normalisation propre à la requête +1", [
      ["Masses", "exp(0) = 1", "exp(ln 3) = 3"], ["Parts", "A · ¼", "B · ¾"], ["Lecture", "¼ × 2", "+ ¾ × 10", hi("8")],
    ]), "Les deux masses totalisent quatre. Le softmax distribue trois quarts à B, puis le produit avec les valeurs produit un scalaire à la position du lecteur."),
    frame("Ajouter une autre requête", matrix("Chaque lecteur a son propre dénominateur", ["Masse A", "Masse B", "Poids A / B", "Sortie"], [
      ["q = +1", "1", "3", "¼ / ¾", "8"], ["q = −1", "1", "⅓", "¾ / ¼", hi("4")],
    ]), "Une seconde requête change le signe de ln(3). Les masses de sa ligne totalisent 4/3. Le premier lecteur conserve son propre résultat, même si les deux lignes sont calculées ensemble."),
  ),
  "attention-causale": guide("Retirer le futur avant la normalisation", attention,
    frame("Identifier la prédiction", lanes("Trois positions construites dans le décodeur", [
      ["Position", "1", hi("2 · lecteur"), "3 · futur"], ["Valeur", "2", "4", "90"],
    ]), "La position 2 doit prédire la suite. En entraînement, la valeur 90 existe déjà dans le tenseur de la troisième position. On choisit des scores nuls pour isoler l’effet du masque."),
    frame("Appliquer le masque", matrix("La ligne du lecteur 2", ["1", "2", "3"], [
      ["Scores initiaux", "0", "0", "0"], ["Scores masqués", "0", "0", hi("−∞", "red")], ["Masses", "1", "1", hi("0")],
    ]), "Le masque écarte la colonne future avant le softmax. Le dénominateur vaut deux et les valeurs de 1 et de 2 reçoivent chacune la moitié du poids."),
    frame("Comparer les ordres", bars("Somme pondérée à la position 2", "unités", 32, [
      ["Sans masque", 32, "amber"], ["Masque avant softmax", 3, "green"], ["Zéro après softmax, sans renormaliser", 2, "red"],
    ]), "Sans masque, (2 + 4 + 90)/3 vaut 32. Le masque causal donne (2 + 4)/2 = 3. Supprimer la dernière contribution après coup laisse deux poids de ⅓ et donne 2."),
  ),
  "attention-croisee": guide("Suivre la source anglaise depuis deux préfixes français", transformer("§3.2.3, attention encodeur–décodeur."),
    frame("Former la mémoire source", lanes("Trois positions de l’encodeur, valeurs illustratives", [
      ["Anglais", "the", "red", "cup"], ["Valeur repère", "0", "4", "8"],
    ]), "L’encodeur produit une clé et une valeur projetées pour chacune des trois positions dans cette couche d’attention croisée. Les requêtes proviennent du décodeur qui avance dans sa phrase française."),
    frame("Lire pour produire « tasse »", bars("Poids illustratifs du premier préfixe", "%", 100, [
      ["the", 10], ["red", 10], ["cup", 80, "green"],
    ]), "Le préfixe qui doit produire « tasse » porte ici 80 % du poids sur cup. Sa lecture vaut 0,1 × 0 + 0,1 × 4 + 0,8 × 8 = 6,8."),
    frame("Allonger la cible", matrix("Deux lectures des mêmes colonnes sources", ["the", "red", "cup", "Lecture"], [
      ["Vers « tasse »", "10 %", "10 %", "80 %", "6,8"], ["Vers « rouge »", "10 %", hi("80 %"), "10 %", hi("4,0")],
    ]), "Après l’ajout de « tasse » au préfixe, une nouvelle requête oriente sa lecture vers red. Ajouter une position cible ajoute une ligne. Ajouter un mot source ajouterait une colonne à chacune des lignes."),
  ),
  mha: guide("À quoi sert la concaténation de deux têtes ?", transformer("§3.2.2, Multi-Head Attention et projection de sortie."),
    frame("Conserver deux lectures", graph("Deux têtes alimentent le même token de sortie", [
      ["a", "Tête A · 2", 0, 0], ["b", "Tête B · 5", 0, 1], ["c", "Concaténer [2, 5]", 1, 0, "accent"],
    ], [["a", "c"], ["b", "c"]]), "Dans ce bloc réduit, les têtes ont déjà mélangé leurs valeurs. La concaténation conserve la provenance des deux scalaires à la même position."),
    frame("Appliquer la projection", matrix("Deux coordonnées de sortie, deux colonnes de poids", ["Vers x", "Vers y"], [
      ["Poids de A", "1", "1"], ["Poids de B", "1", "−1"], ["Avec [2, 5]", hi("7"), hi("−3")],
    ]), "La première sortie additionne les lectures. La deuxième les soustrait. Une unique matrice apprise peut ainsi exploiter différemment les mêmes têtes."),
    frame("Permuter les lectures", lanes("Que perdrait une moyenne anticipée ?", [
      ["Entrée [2, 5]", "moyenne 3,5", "projection (7, −3)"], ["Entrée [5, 2]", "moyenne 3,5", hi("projection (7, +3)")],
    ]), "Les deux paires ont la même moyenne. Leur différence de signe reste accessible grâce à l’ordre des coordonnées concaténées."),
  ),
  gqa: guide("Relier quatre requêtes aux écritures d’un token", gqa,
    frame("Repérer les lecteurs", lanes("Une couche construit quatre requêtes au même pas", [
      ["Requêtes", "Q₁", "Q₂", "Q₃", "Q₄"], ["Largeur par groupe KV", "K · 2", "V · 2"],
    ]), "Les quatre requêtes auront chacune une lecture. Dans la miniature, fabriquer une nouvelle paire K,V pour un groupe coûte quatre composantes par position."),
    frame("Brancher les groupes", graph("Chaque banque alimente deux requêtes", [
      ["a", "KV du groupe A", 0, 0, "accent"], ["b", "KV du groupe B", 0, 2, "amber"],
      ["q1", "Q₁", 1, 0], ["q2", "Q₂", 1, 1], ["q3", "Q₃", 1, 2], ["q4", "Q₄", 1, 3],
    ], [["a", "q1"], ["a", "q2"], ["b", "q3"], ["b", "q4"]]), "Pour le nouveau token, le groupe A écrit K et V une seule fois. Ses deux requêtes comparent chacune leur propre vecteur aux clés de cette banque. Le groupe B a une autre banque."),
    frame("Changer le nombre de groupes", bars("Écritures par token et par couche, hors métadonnées", "composantes", 16, [
      ["4 groupes · MHA", 16], ["2 groupes · GQA", 8, "green"], ["1 groupe · MQA", 4, "amber"],
    ]), "Les écritures suivent le nombre de groupes. À cent positions, les deux groupes représentent 800 composantes. Le nombre d’octets exige encore le format de stockage et la disposition réelle."),
  ),
  mla: guide("Que peut représenter un latent scalaire ?", ref("ACA-ARCH-MLA", "DeepSeek-V2, §2.1.2–2.1.3. Compression conjointe et branche positionnelle découplée."),
    frame("Écrire le latent", graph("Reconstructeur de contenu construit pour l’exercice", [
      ["z", "Un latent z = 3", 0, 0, "accent"], ["k", "Clé K = 2z", 1, 0], ["v", "Valeur V = −z", 1, 1],
    ], [["z", "k"], ["z", "v"]]), "On dessine seulement le contenu. La projection de sortie des clés et celle des valeurs utilisent le même nombre conservé. Dans DeepSeek-V2, une composante positionnelle découplée complète ce mécanisme."),
    frame("Reconstruire la paire", lanes("Deux entrées possibles dans le même reconstructeur", [
      ["z = 3", "K = 6", "V = −3"], ["z = −2", "K = −4", "V = 2"],
    ]), "Connaître K détermine ici z = K/2. Le reconstructeur impose donc aussi V = −K/2. Un seul nombre suffit pour ces paires qui satisfont la contrainte."),
    frame("Tester une paire incompatible", matrix("Cible K = 6 et V = 1", ["z imposé", "K reconstruit", "V reconstruite"], [
      ["Satisfaire K", "3", hi("6"), "−3"], ["Satisfaire V", "−1", "−2", hi("1")],
    ]), "Aucun z ne satisfait les deux demandes simultanément. Dans un modèle appris, la largeur du latent et ses projections déterminent quel sous-espace de contenus est accessible."),
  ),
  rope: guide("Deux vecteurs tournent, que conserve leur produit ?", ref("ACA-ARCH-ROPE", "§3.2.1, construction sur un plan et dépendance au déplacement relatif."),
    frame("Placer le contenu", lanes("Un plan construit avec un quart de tour par position", [
      ["Avant rotation", "Q = (1, 0)", "K = (1, 0)"], ["Angles", "position 0 · 0°", "position 2 · 180°"],
    ]), "On suit un seul couple de coordonnées de Q et de K, avant le masque. Les deux vecteurs ont le même contenu initial. Leur position indique la rotation à appliquer dans ce plan."),
    frame("Lire l’angle relatif", plate("rope-0", "Deux demi-droites séparées d’un demi-tour", "Q vaut (1, 0), K vaut (−1, 0), leur produit scalaire vaut −1."), "Au retour des rotations, les composantes horizontales ont des signes opposés. Le produit vaut −1. À un seul quart de tour d’écart, les vecteurs seraient perpendiculaires et le produit vaudrait zéro."),
    frame("Décaler les deux positions", plate("rope-1", "Aux positions 1 et 3, les deux directions restent opposées", "Q vaut (0, 1) et K vaut (0, −1) après une même rotation supplémentaire de 90 degrés."), "Ajouter un à chaque position tourne tout le dessin d’un quart de tour. Le produit reste −1. Un écart de six quarts redonne aussi −1 dans ce plan périodique. Les autres paires de composantes peuvent employer d’autres fréquences."),
  ),
  moe: guide("Du score du routeur à la contribution de chaque expert", moe,
    frame("Séparer score et calcul", matrix("Un token, deux experts construits", ["Masse du routeur", "Sortie si exécuté"], [
      ["Expert A", "3", "2"], ["Expert B", "1", "8"],
    ]), "Le routeur attribue une préférence à chaque branche. La masse 3 favorise A. Le nombre qu’un expert renvoie dépend de son propre réseau et peut être élevé même si sa masse est petite."),
    frame("Choisir une branche", graph("Budget k = 1", [
      ["t", "Token", 0, 0], ["r", "Routeur", 1, 0], ["a", "A · poids 1", 2, 0, "accent"], ["y", "Sortie 2", 3, 0, "green"],
    ], [["t", "r"], ["r", "a"], ["a", "y"]]), "Seul A est retenu. En normalisant sur les branches admises, son poids vaut 3/3. Le token emprunte un seul chemin d’expert."),
    frame("Ouvrir la deuxième branche", matrix("Budget k = 2, masse totale 4", ["Poids", "Sortie", "Contribution"], [
      ["A", "¾", "2", "1,5"], ["B", "¼", "8", "2"], ["Somme", "1", "—", hi("3,5")],
    ]), "B ajoute 2 au mélange tandis que la contribution de A passe de 2 à 1,5. Si les deux experts rendaient 2, le second calcul modifierait le chemin exécuté mais la moyenne resterait 2."),
  ),
  routeur: guide("Où un petit changement de score remplace-t-il un expert ?", moe,
    frame("Évaluer trois branches", bars("Scores construits avant top-2", "score", 2, [
      ["A", 2], ["B", 1.01, "green"], ["C", 1, "amber"],
    ]), "Pour ce token, on dispose de deux places. A est loin devant, B devance C de 0,01. Le point sensible du classement se trouve entre la deuxième et la troisième place."),
    frame("Appliquer le top-2", matrix("Normaliser après avoir retenu A et B", ["A", "B", "C"], [
      ["Logits retenus", "2", "1,01", "−∞"], ["Poids arrondis", "0,729", "0,271", hi("0", "muted")],
    ]), "Le masque annule la masse de C. Le calcul du softmax utilise exp(2) et exp(1,01). Environ 27 % de la sortie de B entrent dans le mélange."),
    frame("Passer le seuil", lanes("Seul le score de C augmente de 0,02", [
      ["Ordre initial", "A 2,00", hi("B 1,01"), "C 1,00"], ["Nouvel ordre", "A 2,00", hi("C 1,02", "green"), "B 1,01"], ["Chemin du token", "A et B", "→", "A et C"],
    ]), "La petite variation suffit à déplacer toute la deuxième branche de B à C. L’écart final de représentation dépend des sorties des experts et de leurs nouveaux poids."),
  ),
  "etat-recurrent": guide("Voir deux historiques devenir indiscernables", gdn,
    frame("Choisir la règle", lanes("Récurrence scalaire construite, S initial = 0", [
      ["À chaque token", "état précédent ÷ 2", "+ entrée x", hi("nouvel état")],
    ]), "La mémoire du petit système tient dans un nombre. La mise à jour ne dispose que de ce nombre et de l’entrée courante. Une vraie tête récurrente apprend ses portes et manipule une matrice."),
    frame("Faire converger les états", matrix("Deux suites de deux entrées", ["x₁", "S₁", "x₂", "S₂"], [
      ["A", "2", "2", "0", hi("1")], ["B", "0", "0", "1", hi("1")],
    ]), "La moitié du premier 2 de A vaut 1. Pour B, la mémoire part de zéro et le second token apporte lui-même 1. Après deux pas, la mémoire seule a perdu l’origine de ce nombre."),
    frame("Continuer avec x = 4", graph("Deux passés, un état et une même suite", [
      ["a", "Passé (2, 0)", 0, 0], ["b", "Passé (0, 1)", 0, 1], ["s", "État 1", 1, 0, "accent"], ["n", "1 ÷ 2 + 4 = 4,5", 2, 0, "green"],
    ], [["a", "s"], ["b", "s"], ["s", "n"]]), "Une continuation identique donne le même nouvel état. Une architecture hybride peut, dans une autre couche, conserver parallèlement des représentations par position."),
  ),
  kda: guide("Suivre la décroissance de deux directions", kimi,
    frame("Isoler l’oubli", lanes("Une tête à deux directions avec écriture désactivée", [
      ["État initial", "A · 8", "B · 8"], ["Portes du token", "A · ½", "B · ¼"],
    ]), "On fixe β à zéro dans cette expérience limite. La mémoire suit seulement ses portes de rétention. Chaque ligne multiplie son ancienne valeur par le coefficient qui lui correspond."),
    frame("Avancer de deux tokens", matrix("Les coefficients se multiplient au fil du temps", ["Départ", "Un pas", "Deux pas"], [
      ["A · facteur ½", "8", "4", hi("2")], ["B · facteur ¼", "8", "2", hi("0,5")],
    ]), "Après deux tokens, les fractions restantes sont (½)² et (¼)². La première trace, initialement de même amplitude, vaut maintenant quatre fois la seconde."),
    frame("Changer une porte", bars("Valeur de B après deux pas, A vaut toujours 2", "unités", 2, [
      ["Même rétention que A · ½", 2], ["Rétention propre à B · ¼", 0.5, "amber"],
    ]), "La différence entre les deux essais provient uniquement de la rétention de B. Avec β non nul, il faudrait ensuite tenir compte des écritures orientées par les clés."),
  ),
}

interface ModelTrace {
  title: string
  indices: number[]
  focus: string
  fields: string
  reading?: Citation
  steps: VisualGuide["steps"]
}

const traces: Record<string, ModelTrace> = {
  "kimi-k3": {
    title: "Pourquoi le dernier token traverse-t-il deux MLA consécutives ?",
    indices: [87, 88, 89, 90, 91, 92],
    focus: "On suit un token neuf à la fin de la cible. La carte commence à zéro. Les listes de cette configuration commencent à un, donc les entrées 92 et 93 désignent ici les blocs 91 et 92.",
    fields: "text_config.linear_attn_config.full_attn_layers et kda_layers, num_hidden_layers.",
    steps: [
      frame("Suivre les couches 88 à 90", lanes("Trois états distincts pour le même token", [
        ["Bloc 88", "KDA", "actualise S₈₈"], ["Bloc 89", "KDA", "actualise S₈₉"], ["Bloc 90", "KDA", "actualise S₉₀"],
      ]), "Chacun de ces blocs récurrents met à jour son propre état. Le token a déjà rencontré 22 couches MLA jusqu’au bloc 87 inclus. Le compteur de couches MLA ne bouge donc pas pendant ces trois mises à jour."),
      frame("Ajouter les deux latents", matrix("Écritures MLA cumulées pour ce token", ["Nouveau contenu MLA", "Couples token–couche"], [
        ["Sortie du bloc 90", "—", "22"], ["Sortie du bloc 91", "latent de 91", "23"], ["Sortie du bloc 92", "latent de 92", hi("24")],
      ]), "Le dernier bloc est encore MLA. Lui attribuer automatiquement le début d’un cycle KDA ferait oublier une écriture dans une autre couche. La position du token est la même, son état de couche a changé."),
      frame("Allonger de huit tokens", bars("Entrées logiques supplémentaires dans les historiques MLA de la cible", "couples token–couche", 192, [
        ["1 token", 24], ["8 tokens", 192, "green"],
      ]), "Chaque nouveau token traverse ces 24 couches, soit 8 × 24 = 192 couples. Convertir ce nombre en octets demande la représentation du cache. Les états des 69 couches KDA suivent un autre calcul."),
    ],
  },
  "kimi-k3.1-pro": {
    title: "Voir le premier bloc DSA atteindre son budget",
    indices: [0, 1, 2, 3], focus: "Les trois premiers blocs font évoluer trois états KDA. Le quatrième ajoute une sélection DSA à l’attention MLA. Les 24 emplacements DSA du fichier coïncident avec ceux des 24 MLA.",
    fields: "text_config.linear_attn_config et dsa_config.dsa_layers, index_topk.",
    steps: [
      frame("Interroger le bloc 3", graph("Pour une requête, le chemin de lecture au bloc 3", [
        ["q", "État courant", 0, 0], ["i", "Scores d’index", 1, 0], ["p", "Positions retenues", 2, 0, "accent"], ["m", "Lecture MLA", 3, 0, "green"],
      ], [["q", "i"], ["i", "p"], ["p", "m"]]), "Dans ce bloc, l’indexeur désigne les positions que la lecture principale pourra pondérer. Le nombre 2 048 porte sur des positions de l’historique pour la requête, indépendamment du nombre de blocs KDA traversés."),
      frame("Franchir la limite", matrix("Toutes les positions sont supposées causalement admissibles", ["Admissibles", "Budget", "Exclusions minimales"], [
        ["Dernier token à 2 048", "2 048", "2 048", "0"], ["Un token de plus", "2 049", "2 048", hi("1")], ["À 3 000 positions", "3 000", "2 048", hi("952")],
      ]), "On soustrait la borne de sélection à la longueur dès que celle-ci la dépasse. Le budget indique combien de positions au minimum seront écartées. Il faut les scores d’index pour savoir lesquelles."),
    ],
  },
  "glm-5.3": {
    title: "Retrouver l’origine d’une adresse dans la couche 5",
    indices: [2, 3, 4, 5, 6], focus: "Tous ces blocs font de l’attention éparse. Le champ indexer_types emploie full quand le bloc construit sa liste et shared quand il réutilise la sélection précédente.",
    fields: "indexer_types[2:7], index_topk, num_hidden_layers.",
    steps: [
      frame("Transmettre les adresses", graph("Un seul classement alimente trois blocs suivants", [
        ["l", "Liste du bloc 2", 0, 1, "accent"], ["b3", "Bloc 3", 1, 0], ["b4", "Bloc 4", 1, 1], ["b5", "Bloc 5", 1, 2],
      ], [["l", "b3"], ["l", "b4"], ["l", "b5"]]), "Supposons que la sélection d’un token au bloc 2 commence par [17, 81]. Les trois consommateurs disposent de ces adresses. Chaque bloc peut produire sa propre pondération des positions consultées."),
      frame("Recalculer au bloc 6", lanes("Deux sélections illustratives pour la même position de requête", [
        ["Au bloc 5", "liste de 2", "17", "81", "…"], ["Au bloc 6", "liste de 6", "17", hi("54"), "…"],
      ]), "Au bloc 6, le champ redevient full. Un classement neuf peut remplacer une adresse, comme 81 par 54 dans le dessin. Les scores du checkpoint sur un préfixe donné seraient nécessaires pour observer un tel remplacement."),
      frame("Compter sur toute la pile", bars("Type d’indexeur dans les 78 blocs cibles", "blocs", 78, [
        ["Sélection propre", 21], ["Réutilisation", 57, "green"],
      ]), "Les 57 blocs de réutilisation exécutent toujours leur attention. Ce décompte distingue l’origine des indices. À lui seul, il ne détermine ni la taille des KV ni le temps de calcul économisé."),
    ],
  },
  "glm-5.3-flash": {
    title: "Quelle mémoire change entre les deux derniers blocs ?",
    indices: [40, 41, 42, 43, 44], focus: "On suit le dernier groupe de la cible. Le bloc 43 est une MLA éparse. Le dernier bloc, d’indice 44, revient à KDA.",
    fields: "text_config.layer_types[40:45], linear_attn_config, mla_use_nope et qk_rope_head_dim.",
    steps: [
      frame("Relire au bloc 43", lanes("Voie principale MLA de la couche 43", [
        ["Position courante", "ajouter le contenu du token"], ["Indexeur", "choisir des positions"], ["Attention", hi("pondérer les contenus choisis")],
      ]), "Une liste d’adresses rend certaines positions anciennes accessibles à la requête. Dans la branche principale décrite par mla_use_nope, la largeur QK rotative est nulle. Cela concerne ce chemin précis."),
      frame("Avancer au bloc 44", matrix("Écritures dues au même token dans cette tranche", ["Nouvelle entrée MLA", "Mise à jour des états KDA"], [
        ["Bloc 43", hi("oui"), "—"], ["Bloc 44", "—", hi("oui")],
      ]), "Le bloc 44 utilise son état récurrent et l’historique de ses convolutions. Suivre la case suivante sur la carte change donc le type d’information conservée, même pour la même position de texte."),
      frame("Vérifier la fin du motif", bars("Occurrences dans les 45 blocs de la cible", "blocs", 45, [
        ["KDA", 34], ["MLA indexée", 11, "green"],
      ]), "Onze groupes de quatre contiennent déjà 33 KDA et 11 MLA. Le dernier KDA porte le total à 34. Ces nombres comptent des couches dont les unités de mémoire diffèrent."),
    ],
  },
  "deepseek-v4-flash-0731": {
    title: "Suivre un token jusqu’à deux frontières de compression",
    indices: [0, 1, 2, 3], focus: "Dans les 43 blocs de la cible 0731, les deux premiers ont uniquement la fenêtre locale. On suit ensuite les compresseurs des blocs 2 et 3 sur un même préfixe aligné, en plus de cette voie locale.",
    fields: "compress_ratios[0:4], sliding_window, num_hidden_layers de la cible.",
    steps: [
      frame("Compter jusqu’à 255", lanes("Nombre de groupes entièrement traversés", [
        ["Bloc 2 · pas 4", "255 = 63 × 4 + 3", hi("63 émissions")], ["Bloc 3 · pas 128", "255 = 1 × 128 + 127", hi("1 émission")],
      ]), "Chaque compresseur publie une représentation à ses propres frontières. Les restes 3 et 127 signalent que les deux branches attendent précisément une position supplémentaire."),
      frame("Ajouter le token 256", matrix("Deux émissions déclenchées au même pas", ["À 255", "À 256", "Variation"], [
        ["Bloc 2", "63", hi("64"), "+1"], ["Bloc 3", "1", hi("2"), "+1"],
      ]), "256 est divisible par 4 et par 128. Les deux couches écrivent chacune un résumé. Le rapport 64/2 compare les longueurs de deux historiques de couche, sans fixer le contenu ou la taille physique d’une entrée."),
      frame("Avancer jusqu’à 260", bars("Nouvelles émissions entre 256 exclus et 260 inclus", "entrées", 1, [
        ["Bloc 2 · frontière 260", 1, "green"], ["Bloc 3 · prochaine à 384", 0],
      ]), "Quatre nouveaux tokens suffisent à franchir le prochain multiple de quatre. Le compresseur lent attend encore 124 positions. À chaque couche, la fenêtre locale reste un autre chemin d’accès au texte récent."),
    ],
  },
  "deepseek-v4.1-flash-1017": {
    title: "Distinguer le producteur de KV du producteur d’indices",
    indices: [20, 23, 24, 25], focus: "On isole la voie globale des blocs indiqués, dans la cible 1017. Un bloc a besoin à la fois de contenus KV et d’adresses pour les lire. Chaque bloc possède en outre sa propre fenêtre locale de 128 tokens.",
    fields: "text_config.kv_source_layer_ids, index_source_layer_ids, candidate_source_layer_id et sliding_window.",
    reading: ref("deepseek-v4.1-flash-1017-INFER-SRC", "Attention, Indexer et SharedAttentionRuntime. Production et réutilisation des KV, des candidats et des sélections finales."),
    steps: [
      frame("Remonter du bloc 23", plate("1017-0", "Lecture du bloc 23 depuis les sorties du bloc 20", "Les contenus KV et la liste d’indices qui alimentent le bloc 23 proviennent tous deux du bloc 20."), "Le bloc 20 apparaît dans les deux listes de producteurs. Aucun autre producteur n’intervient entre 20 et 23. Le lecteur 23 réutilise donc à la fois la sélection et la banque produites au bloc 20."),
      frame("Déplacer le lecteur au bloc 24", plate("1017-1", "Le bloc 24 refait sa sélection sur la banque du bloc 20", "Les indices du bloc 24 alimentent sa propre lecture des KV du bloc 20."), "Le bloc 24 figure dans les sources d’indices. Il sélectionne à nouveau à partir des candidats du bloc 20, qui reste le producteur des KV. De nouvelles adresses peuvent donc conduire à d’autres contenus dans cette même banque."),
      frame("Résoudre le bloc suivant", matrix("À quelle couche appartient chaque objet lu ?", ["Banque KV", "Sélection finale"], [
        ["Lecteur 23", "20", "20"], ["Lecteur 24", "20", hi("24")], ["Lecteur 25", hi("20"), hi("24")],
      ]), "Le bloc 25 ne crée aucun des deux objets. En remontant indépendamment chaque colonne, on trouve deux références de couches différentes. Le partage porte sur des données de la voie globale."),
    ],
  },
  "qwen3.8-27b": {
    title: "Combien de KV un token écrit-il dans les blocs globaux ?",
    indices: [0, 1, 2, 3, 7], focus: "Les indices 3, 7 puis tous les quatre blocs jusqu’à 63 portent une attention globale. Le réseau a 16 de ces couches et 48 Gated DeltaNet. On calcule seulement la partie KV globale pour une séquence.",
    fields: "text_config.layer_types, num_key_value_heads, head_dim et num_hidden_layers.",
    steps: [
      frame("Compter dans un bloc", lanes("Un nouveau token, cache supposé à deux octets par nombre", [
        ["Clés", "4 têtes × 256", "1 024 nombres"], ["Valeurs", "4 têtes × 256", "1 024 nombres"], ["Total du bloc", "2 048 × 2 octets", hi("4 Kio")],
      ]), "Les 4 têtes KV écrivent chacune une clé et une valeur. Les autres têtes de requête peuvent les lire. Le format à deux octets est une hypothèse du calcul de cache."),
      frame("Parcourir les 16 globaux", bars("KV supplémentaires pour une séquence", "Kio", 128, [
        ["1 token, 1 global", 4], ["1 token, 16 globaux", 64, "green"], ["2 tokens, 16 globaux", 128, "amber"],
      ]), "Un même token laisse de nouveaux KV à chacun des 16 emplacements. Le deuxième token écrit 16 autres paires de tenseurs. Les états récurrents GDN mis à jour en chemin se comptent séparément."),
      frame("Changer le format", matrix("Deux tokens dans la même pile globale", ["Composantes", "Octets par composante", "KV logiques"], [
        ["Format initial", "65 536", "2", "128 Kio"], ["Hypothèse à un octet", "65 536", "1", hi("64 Kio")],
      ]), "Le nombre de composantes dépend de la géométrie du modèle. Diviser leur taille scalaire par deux divise ce sous-total par deux. Les éventuelles échelles, pages, réplications et réserves exigent un compte physique distinct."),
    ],
  },
  "qwen3.8-flash-next": {
    title: "Que devient la fin d’un microbloc quand arrive le quatrième token ?",
    indices: [0, 1, 2, 3, 7], focus: "Les couches d’attention espacées de quatre blocs mettent en œuvre QSA. On suit la première, à l’indice 3. Le chemin cible décrit par SGLang combine les microblocs complets sélectionnés et la fin en cours.",
    fields: "text_config.layer_types, indexer_budget = 2048 et indexer_compress_ratio = 4.",
    reading: ref("TOPQ-SGL-BLOG", "Qwen Sparse Attention. Sélection de 512 microblocs et prise en compte des positions du dernier bloc incomplet dans le chemin cible."),
    steps: [
      frame("Traduire le budget", lanes("Le classement manipule des blocs de quatre positions", [
        ["Budget", "2 048 positions", "÷ 4", hi("512 blocs complets")], ["À 2 048 tokens", "512 blocs complets", "0 dans la fin"],
      ]), "À cette longueur, les 512 microblocs rentrent dans la sélection. Les scores détaillés d’attention s’appliquent aux positions des blocs retenus."),
      frame("Ouvrir un nouveau microbloc", matrix("Trois tokens n’achèvent aucun bloc supplémentaire", ["Blocs complets", "Fin en cours", "Positions lisibles au plus"], [
        ["2 048 tokens", "512", "0", "2 048"], ["2 049 tokens", "512", "1", "2 049"], ["2 051 tokens", "512", hi("3"), hi("2 051")],
      ]), "Les tokens du bloc inachevé sont directement ajoutés à la lecture cible. Avec trois positions dans la fin, le plafond est 512 × 4 + 3."),
      frame("Fermer le paquet", lanes("Arrivée du token 2 052 dans le chemin cible", [
        ["Avant", "512 candidats complets", "3 tokens à part"], ["Après", hi("513 candidats complets"), "0 à part"], ["Lecture maximale", "512 retenus × 4", hi("2 048 positions")],
      ]), "Le paquet fraîchement achevé entre en concurrence avec les autres. Au moins un microbloc est exclu. C’est la frontière entre deux unités de sélection qui fait baisser la borne de lecture de trois malgré l’allongement du texte."),
    ],
  },
  "gemma-4-31b-it": {
    title: "Faire entrer un détail ancien dans la lecture directe",
    indices: [3, 4, 5, 6], focus: "La pile texte de 60 couches alterne cinq blocs locaux et un global. On place un détail à la position 6 d’un texte de 1 030 positions. Les positions commencent à un, les indices de bloc à zéro.",
    fields: "text_config.layer_types, sliding_window = 1024, num_key_value_heads et num_global_key_value_heads.",
    steps: [
      frame("Calculer le premier indice visible", lanes("Requête à la position 1 030, fenêtre courante incluse", [
        ["Bord gauche", "1 030 − 1 024 + 1", hi("7")], ["Bloc 4 · local", "1…6 hors fenêtre", hi("7…1 030")],
      ]), "La position 6 précède le bord d’exactement une place. La requête du bloc 4 ne peut pas lui attribuer directement un poids. Les états voisins peuvent déjà véhiculer une partie de son information."),
      frame("Traverser la couche globale", matrix("Même position lectrice, autre type de couche", ["Indices directement admissibles", "Position 6", "Têtes KV"], [
        ["Bloc 4 · local", "7 à 1 030", "exclue", "16"], ["Bloc 5 · global", "1 à 1 030", hi("admissible"), "4"],
      ]), "Le bloc 5 peut à nouveau pondérer la position 6. L’accès redevenu possible ne fixe pas son poids. La configuration change aussi la géométrie KV entre couches locales et globales."),
      frame("Reculer le lecteur d’un pas", lanes("Requête à la position 1 029 dans le bloc local", [
        ["Bord gauche", "1 029 − 1 024 + 1", hi("6")], ["Position 6", "directement admissible"], ["Position 5", "hors fenêtre"],
      ]), "En déplaçant seulement la position lectrice, le détail réintègre exactement la fenêtre. Cette expérience isole le rôle de la distance sans changer de type de couche."),
    ],
  },
  "mistral-medium-3.5": {
    title: "Accumuler le cache d’un tour de 64 tokens",
    indices: [0, 1, 86, 87], focus: "Les champs globaux décrivent 88 couches de même géométrie, avec 96 têtes de requête et 8 têtes KV. La carte uniforme se déduit de ces champs. On suit une séquence sans partage de préfixe.",
    fields: "text_config.num_hidden_layers, num_attention_heads, num_key_value_heads, head_dim et sliding_window.",
    steps: [
      frame("Écrire pour un groupe", lanes("Par token et par couche, hypothèse de deux octets par composante", [
        ["Un groupe", "12 têtes Q", "1 K et 1 V de largeur 128"], ["Écriture du groupe", "2 × 128 × 2 octets", "512 octets"], ["Huit groupes", "8 × 512", hi("4 096 octets")],
      ]), "Les douze requêtes d’un groupe relisent les mêmes KV. Les compter comme douze banques multiplierait artificiellement le total. La couche écrit ici 4 Kio pour ce token."),
      frame("Accumuler les couches", matrix("Un tour de 64 nouveaux tokens", ["Calcul", "KV logiques"], [
        ["Première couche", "64 × 4 Kio", "256 Kio"], ["44 couches", "44 × 256 Kio", "11 Mio"], ["88 couches", "88 × 256 Kio", hi("22 Mio")],
      ]), "Le partage entre têtes a lieu dans chaque couche. Deux couches ont leurs propres projections et donc leurs propres contenus. Il faut additionner les 88 sous-totaux."),
      frame("Allonger le tour", bars("Même hypothèse de cache pour la pile entière", "Mio", 44, [
        ["32 tokens", 11], ["64 tokens", 22, "green"], ["128 tokens", 44, "amber"],
      ]), "Avec une séquence sans partage et des couches globales, le nombre de nouveaux tokens multiplie proportionnellement ce compte. La mémoire allouée par le moteur dépend aussi de la pagination et du placement."),
    ],
  },
  "mistral-large-4": {
    title: "Deux sélections indépendantes dans une même banque",
    indices: [35, 38, 39, 43], focus: "On suit la branche d’attention indexée de la cible. Aux blocs 35, 39 et 43, l’indexeur est de type full. Le tableau kv_source_layers pointe pourtant vers le bloc 35 aux trois indices.",
    fields: "text_config.kv_source_layers[35:44], indexer_types et index_topk.",
    steps: [
      frame("Lire la banque du bloc 35", lanes("Deux adresses construites pour représenter la sélection", [
        ["Banque", "KV₃₅"], ["Liste L₃₅", "4", "9"], ["Lecture de 35", "KV₃₅[4]", "KV₃₅[9]"],
      ]), "Le bloc 35 est producteur de sa banque KV et de sa propre sélection. Les indices 4 et 9 sont des positions de texte fictives. Le budget du checkpoint atteint 2 048 positions."),
      frame("Changer de lecteur", matrix("Qui fournit les contenus et qui choisit les adresses ?", ["Banque", "Liste construite ici", "Deux adresses illustrées"], [
        ["Bloc 35", "KV₃₅", "L₃₅", "4, 9"], ["Bloc 39", hi("KV₃₅"), hi("L₃₉"), "4, 12"], ["Bloc 43", hi("KV₃₅"), hi("L₄₃"), "7, 12"],
      ]), "À 39 puis 43, l’indexeur peut changer la liste sans recréer les contenus produits par 35. Une même adresse, comme 12, désigne ici la même entrée de banque pour ces deux lecteurs."),
      frame("Garder les mêmes adresses", lanes("Contre-exemple construit sur deux valeurs de la banque", [
        ["Valeurs aux adresses 4, 12", "2", "10"], ["Lecteur A", "¾ × 2 + ¼ × 10", hi("4")], ["Lecteur B", "¼ × 2 + ¾ × 10", hi("8")],
      ]), "Même si deux listes coïncident, les requêtes des couches peuvent attribuer des poids différents aux entrées communes. Le partage des KV et l’identité des sorties sont donc deux questions distinctes."),
    ],
  },
  "muse-glimmer-30b": {
    title: "Faire sortir puis réapparaître le premier token",
    indices: [0, 1, 2, 3, 4], focus: "Le motif local, local, local, global se répète treize fois dans le réseau texte. Les 32 têtes Q partagent deux têtes KV. On suit le premier token d’une séquence qui s’allonge.",
    fields: "text_config.layer_types, layer_rope_theta, sliding_window = 2048, num_attention_heads et num_key_value_heads.",
    steps: [
      frame("Atteindre le bord", matrix("Bloc 2, fenêtre locale incluant la position courante", ["Bord gauche", "Bord droit", "Position 1"], [
        ["Longueur 2 048", "1", "2 048", hi("visible")], ["Longueur 2 049", hi("2"), "2 049", "exclue"],
      ]), "La fenêtre de 2 048 positions avance d’un cran au dernier token. La position 1 quitte alors la lecture directe. Les vecteurs Q et K du chemin local sont traités avec RoPE."),
      frame("Passer au bloc 3", lanes("Même préfixe de 2 049 positions, couche globale", [
        ["Positions admissibles", hi("1"), "2…2 048", "2 049"], ["Q et K", "sans rotation explicite"], ["Lecture", "contenu des états contextualisés"],
      ]), "Le bloc 3 peut comparer ses requêtes au contenu de la position 1. Son entrée layer_rope_theta vaut zéro. Les états qui arrivent à ce bloc ont déjà traversé les couches locales précédentes."),
      frame("Revenir à la couche locale", matrix("Accès direct depuis la position 2 049", ["Bloc 2", "Bloc 3", "Bloc 4"], [
        ["Type", "local", "global", "local"], ["Position 1", "hors fenêtre", hi("accessible"), "hors fenêtre"], ["Position 2", "accessible", "accessible", "accessible"],
      ]), "Le bloc 4 reprend la fenêtre locale. La première position n’est plus une source directe mais peut déjà avoir influencé l’état transmis par le bloc 3. Cette distinction compte quand on suit une information à travers plusieurs couches."),
    ],
  },
  "inkling-2-mini": {
    title: "Passer de 24 couches stockées à 48 visites logiques",
    indices: [4, 5, 11, 17, 23], focus: "Le checkpoint stocke 24 couches : 6 de prélude (0–5), 12 de cœur bouclé (6–17) répétées trois fois et 6 de coda (18–23). Les quatre globales physiques sont aux indices 5, 11, 17 et 23.",
    fields: "text_config.local_layer_ids, loop_config (core_start=6, core_end=18, num_passes=3) et mtp_config.target_layer_ids.",
    steps: [
      frame("Compter les visites du cœur", matrix("Trois zones de la pile physique", ["Couches physiques", "Passes", "Visites logiques"], [
        ["Prélude (0–5)", "6 (1 globale)", "1×", "6"],
        ["Cœur bouclé (6–17)", "12 (2 globales)", hi("3×"), hi("36 (6 globales)")],
        ["Coda (18–23)", "6 (1 globale)", "1×", "6"],
      ]), "Le cœur réutilise les mêmes poids d’experts et d’attention trois fois par token. À partir de la deuxième passe, une porte de rang 64 module un message issu de la passe précédente."),
      frame("Compter les caches KV et conv", bars("Visites de couches pour un token", "visites", 48, [
        ["Attention globale", 8], ["Fenêtre de 1 024 positions", 40, "amber"], ["Total des visites", 48, "green"],
      ]), "Chaque passe conserve son propre cache KV et son état de convolution courte : 8 couches globales logiques (32 Kio/token en BF16) et 40 fenêtres glissantes (160 Mio max)."),
      frame("Brancher le brouillon DSpark", lanes("Prélèvements du module mtp.safetensors (3 couches, bloc 8)", [
        ["Points de prélèvement", "5 (entrée prélude #5)", "23 (entrée passe 2 #11)", "41 (entrée passe 3 #17)", hi("48 (sortie norme finale)")],
        ["Précision des poids", "NVFP4 (0–19)", "MXFP8 (20–23)", "BF16 (DSpark)"],
      ]), "Les indices [5, 23, 41] capturent les états partiels AttnRes juste avant trois couches globales dans la pile dépliée, avec la sentinelle 48 après la visite 47. Le cookbook SGLang documente EP = TP comme réglage à vérifier pour les experts NVFP4 en multi-GPU."),
    ],
  },
  "qwen4-35b-a3b": {
    title: "Répartir poids, état GDN et cache KV NVFP4 sur un GPU",
    indices: [0, 1, 2, 3, 39], focus: "Dix groupes de trois couches Gated DeltaNet et une couche Qwen Sparse Attention (indices 3, 7, …, 39). La table PLE entre à la couche d’indice 1 (ple_layer_ids = [2]).",
    fields: "text_config.layer_types, ple_layer_ids, indexer_budget, num_experts et max_position_embeddings = 1048576.",
    steps: [
      frame("Séparer RAM hôte et HBM GPU", bars("Répartition des 60,2 Go (56,03 Gio) du checkpoint FP8 en TP1", "Go", 65, [
        ["Tronc 35 G + MTP 0,86 G sur GPU", 39.7, "green"], ["Table PLE 20 G en RAM hôte", 20.5, "amber"], ["Total sérialisé FP8", 60.2],
      ]), "La recette vLLM place la table PLE en RAM hôte. Huit copies indépendantes représenteraient environ 8 × 20,5 = 164 Go de RAM. Les tailles des poids ne donnent pas la mémoire totale du service."),
      frame("Comparer le cache KV à nombre de positions égal", bars("Volume KV logique des 10 couches QSA à 1 048 576 tokens", "Gio", 22, [
        ["QSA KV en BF16 (20 Kio/tok)", 20.0, "amber"], ["QSA KV en NVFP4 QAT (5,625 Kio/tok)", 5.63, "green"], ["Indexeur FP8 + état GDN FP32", 0.37],
      ]), "La même quantité de scalaires occupe environ 3,56 fois moins d’octets en NVFP4. Chaque groupe de 16 valeurs utilise 64 bits de données et 8 bits d’échelle. L’indexeur FP8 et un jeu de matrices GDN ajoutent environ 0,37 Gio, hors brouillon et allocations du moteur."),
      frame("Vérifier le canal moteur", matrix("Disponibilité de Qwen4MoeForConditionalGeneration (12 déc. 2026)", ["Tag stable", "Développement / PR"], [
        ["vLLM", "Absent de v0.35.0", hi("Intégré à main (nº 71659)")],
        ["SGLang", "Absent de v1.0.0", hi("Proposition nº 55182 encore ouverte")],
      ]), "Le statut d’une proposition de code ne permet pas de déduire le contenu d’une image. Pour un service KServe, vérifier le moteur, la révision du modèle et l’image réellement utilisée."),
    ],
  },
  "gpt-oss-120b": {
    title: "Séparer la fenêtre locale, les couches globales et les experts",
    indices: [0, 1, 2, 3, 35],
    focus: "La configuration alterne 18 couches sliding (indices pairs, fenêtre 128) et 18 couches full (indices impairs). Chaque bloc route 4 experts parmi 128 et conserve des sinks appris par tête.",
    fields: "layer_types, sliding_window, num_attention_heads, num_key_value_heads, head_dim, num_local_experts et num_experts_per_tok.",
    steps: [
      frame("Lire la fenêtre", lanes("Deux premiers blocs de la cible", [
        ["Bloc 0", hi("sliding", "accent"), "W = 128"],
        ["Bloc 1", hi("full", "green"), "historique causal"],
        ["Position 129", "bloc 0 lit 2…129", "bloc 1 lit 1…129"],
      ]), "Au bloc 0, la fenêtre causale de 128 positions commence à 2 quand la requête est en position 129. Le bloc 1 peut encore consulter toute la séquence précédente. Le type de bloc change l’ensemble admissible, pas le nombre de tokens déjà présents."),
      frame("Router sans confondre les chemins", matrix("Sélections faites pour un token", ["Valeur", "Interprétation", "Portée"], [
        ["Routeur", "128 scores", "un score par expert", "état caché complet"],
        ["Top-k", hi("4 experts", "accent"), "branches actives", "réseau d’experts"],
        ["Attention", "8 têtes KV", "partagées par 64 têtes Q", "positions visibles"],
      ]), "Le routeur sélectionne des experts du FFN. Les têtes KV servent à l’attention et ne sont pas les experts. Ces deux sélections portent sur des objets différents."),
      frame("Dépasser la fenêtre", matrix("Cache logique BF16 d’une couche sur une séquence", ["128 positions", "129 positions"], [
        ["Fenêtre locale", "256 Kio", hi("256 Kio", "amber")],
        ["Attention globale", "256 Kio", hi("258 Kio", "green")],
      ]), "Une position vaut 2 × 8 × 64 × 2 = 2 048 octets, soit 2 Kio. À la position 129, la couche locale remplace l’entrée la plus ancienne. La couche globale ajoute 2 Kio. Les biais appris des têtes restent des poids fixes."),
    ],
  },
  "mistral-small-4": {
    title: "Lire la voie texte et la tour vision dans un même modèle",
    indices: [0, 1, 2, 35],
    focus: "Mistral Small 4 combine un encodeur Pixtral, un projecteur multimodal et 36 blocs texte MLA-MoE. Les blocs texte sont tous routés vers 4 experts parmi 128.",
    fields: "vision_config.num_hidden_layers, spatial_merge_size, text_config.num_hidden_layers, kv_lora_rank, qk_rope_head_dim, n_routed_experts et num_experts_per_tok.",
    steps: [
      frame("Former les tokens image", graph("Une image traverse trois modules avant le texte", [
        ["p", "Pixels", 0, 0, "accent"], ["v", "Pixtral · 24 blocs", 1, 0], ["m", "Merge 2×2", 2, 0, "amber"], ["x", "Projecteur", 3, 0, "green"],
      ], [["p", "v"], ["v", "m"], ["m", "x"]]), "Le modèle vision produit des représentations de patches. Le spatial merge regroupe quatre patches avant le projecteur. Ce chemin précède l’insertion des embeddings image dans le flux texte."),
      frame("Calculer une entrée MLA", matrix("Cache comprimé par position et par couche", ["Composantes", "Octets en BF16"], [
        ["Latent partagé", "256", "512"],
        ["Clé positionnelle", "64", "128"],
        ["Ensemble", hi("320"), hi("640")],
      ]), "On additionne kv_lora_rank et qk_rope_head_dim. Sur 36 couches, 36 × 640 = 23 040 octets, soit 22,5 Kio par position. Le moteur peut réserver davantage de mémoire."),
      frame("Router le token", bars("Sélection parmi les experts routés", "experts", 128, [
        ["Disponibles au routage", 128], ["Sélectionnés", 4, "green"], ["Non sélectionnés", 124, "amber"],
      ]), "Quatre experts sur 128 contribuent au calcul pour ce token. Un autre expert, partagé, contribue systématiquement. Il est compté séparément."),
    ],
  },
  "nemotron-3-super-120b-a12b": {
    title: "Faire coexister Mamba-2, LatentMoE et attention globale",
    indices: [0, 1, 7, 16, 87],
    focus: "La cible compte 88 blocs, répartis en 40 Mamba-2, 40 LatentMoE et 8 attentions globales. Les états Mamba-2 sont récurrents et les couches MoE n’ajoutent pas de KV croissant.",
    fields: "hybrid_override_pattern, mamba_num_heads, mamba_head_dim, ssm_state_size, mamba_ssm_cache_dtype, num_key_value_heads, head_dim et num_experts_per_tok.",
    steps: [
      frame("Suivre le motif hybride", lanes("Extrait de la pile cible, indices zéro", [
        ["Bloc 0", hi("Mamba-2", "accent"), "état SSM"],
        ["Bloc 1", hi("LatentMoE", "amber"), "route 22 / 512"],
        ["Bloc 7", hi("Attention", "green"), "2 têtes KV"],
        ["Bloc 16", hi("Attention", "green"), "2 têtes KV"],
      ]), "Les caractères de hybrid_override_pattern transcrivent le type de mixer. Une couche d’attention écrit du KV avec la longueur de contexte, alors que Mamba-2 conserve un état de séquence de taille fixe et LatentMoE sélectionne des experts."),
      frame("Calculer le KV global", matrix("Clés et valeurs par token en BF16", ["Calcul", "Résultat"], [
        ["K + V", "2 × 2 têtes × 128", "512 éléments"],
        ["BF16", "512 × 2 octets", "1 024 octets"],
        ["8 couches", "8 × 1 024", hi("8 Kio / token", "green")],
      ]), "Cette géométrie permet de vérifier l’ordre de grandeur du cache des huit couches d’attention en BF16. Le catalogue fournit aussi une projection FP8 TP1. Le format réel, les pages et les états Mamba doivent être comptés séparément."),
      frame("Distinguer état et cache", matrix("Deux longueurs, une séquence, sans copie de préfixe", ["1 024 tokens", "2 048 tokens"], [
        ["Matrices Mamba-2 en FP32", "160 Mio", "160 Mio"],
        ["KV des huit attentions en BF16", "8 Mio", hi("16 Mio", "green")],
      ]), "Chaque bloc Mamba-2 conserve 128 × 64 × 128 éléments de quatre octets, soit 4 Mio. Pour 40 blocs, les matrices occupent 160 Mio. Seul le KV double ici. Les tampons de convolution restent hors du calcul."),
    ],
  },
  "nemotron-3-ultra-550b-a55b": {
    title: "Comprendre pourquoi 550B ne signifie pas 108 caches KV",
    indices: [7, 14, 23, 98, 107],
    focus: "Le backbone compte 108 blocs, mais seulement 12 attentions globales. Les 48 blocs Mamba-2 portent un état récurrent fixe et les 48 LatentMoE routent 22 experts parmi 512.",
    fields: "layers_block_type, mamba_num_heads, mamba_head_dim, ssm_state_size, num_key_value_heads, head_dim, mamba_ssm_cache_dtype, n_routed_experts et num_experts_per_tok.",
    steps: [
      frame("Repérer les douze attentions", lanes("Positions d’attention au milieu et à la fin de la pile", [
        ["Indices", "7", "14", "23", "32", "39", "48", "57", "64", "73", "82", "89", hi("98", "green")],
        ["KV par couche", "2 têtes × 128 × K/V", "= 512 éléments"],
        ["Total", "12 × 512 × 2 octets", hi("12 Kio / token", "accent")],
      ]), "Les entrées attention de layers_block_type donnent les producteurs du cache KV. Les 96 autres blocs sont Mamba-2 ou LatentMoE. La dernière zone 99–107 n’ajoute donc aucune couche d’attention."),
      frame("Réduire le calcul latent", matrix("Un token dans un bloc LatentMoE", ["Calcul", "Rôle"], [
        ["Routeur", "8 192 → 512 scores", hi("22 experts choisis", "amber")],
        ["Projection latente", "8 192 → 2 048", "entrée des experts"],
        ["Expert partagé", "8 192 → 10 240 → 8 192", "branche toujours active"],
        ["Retour", "2 048 → 8 192", "sortie du bloc"],
      ]), "Les experts routés opèrent dans l’espace latent de 2 048. Le routeur et l’expert partagé gardent la largeur 8 192. Cette réduction concerne les poids et opérations de l’expert, pas le nombre de blocs."),
      frame("Séparer les mémoires", matrix("Une séquence, sans copie de préfixe", ["1 024 tokens", "2 048 tokens"], [
        ["Matrices Mamba-2 en FP32", "384 Mio", "384 Mio"],
        ["KV des douze attentions en BF16", "12 Mio", hi("24 Mio", "green")],
      ]), "Une matrice par bloc occupe 256 × 64 × 128 × 4 octets, soit 8 Mio pour les 256 têtes. Les 48 blocs Mamba-2 demandent donc 384 Mio pour ces états. Le calcul exclut les convolutions et les allocations temporaires."),
    ],
  },
}

const modelGuides: Record<string, VisualGuide> = {}
for (const map of maps) {
  const trace = traces[map.id]
  if (!trace) continue
  const names: Record<string, string> = {
    kda: "KDA", gdn: "GDN", sparse: (map.id === "qwen3.8-flash-next" || map.id === "qwen4-35b-a3b") ? "QSA" : "Attention indexée",
    full: ["kimi-k3", "mistral-small-4"].includes(map.id) ? "MLA" : "Globale",
    sliding: "Locale", compressed: "Comprimée", mamba: "Mamba-2", moe: "LatentMoE",
  }
  const styles = trace.indices.map(index => map.styles[map.positions[index]])
  const rows: [string, ...Cell[]][] = [
    ["Indice de couche", ...trace.indices.map(String)],
    ["Opération", ...styles.map(style => hi(names[style.kind], style.kind === styles[0].kind ? "accent" : "green"))],
  ]
  if (styles.some(style => style.note)) rows.push(["Détail de couche", ...styles.map(style => style.note || "—")])
  const mapFrame = frame("Situer les couches", lanes(map.name + " · extrait de la pile cible", rows), trace.focus)
  const source = trace.reading ?? ref(modelSourceKey(map.id) + "-CFG", trace.fields)
  modelGuides["modele-" + map.id.replaceAll(".", "-")] = guide(trace.title, source, mapFrame, ...trace.steps)
}


const otherMechanisms: Record<string, VisualGuide> = {
  mqa: guide("Deux requêtes opposées devant une banque unique", ref("ACA-ARCH-MQA", "§3, partage des projections K et V."),
    frame("Écrire trois positions", matrix("Une couche, une clé et une valeur scalaires par token", ["Clé", "Valeur"], [
      ["Token 1", "−ln(2)", "1"], ["Token 2", "0", "4"], ["Token 3", "+ln(2)", "10"],
    ]), "La banque construite contient six nombres. Toutes les têtes de cette couche y accèdent. Chacune peut produire sa propre requête."),
    frame("Interroger vers la droite", lanes("Requête +1, masses avant normalisation", [
      ["Masses", "½", "1", hi("2")], ["Somme pondérée", "½ × 1", "+ 1 × 4", "+ 2 × 10"], ["Lecture", "24,5 ÷ 3,5", hi("7")],
    ]), "Les scores sont ici les clés elles-mêmes. L’exponentielle donne davantage de masse à la troisième position. La division par le total des masses termine la lecture."),
    frame("Inverser la deuxième requête", matrix("Même banque, deux pondérations", ["Masse 1", "Masse 2", "Masse 3", "Lecture"], [
      ["+1", "½", "1", "2", "7"], ["−1", hi("2"), "1", "½", hi("22/7 ≈ 3,14")],
    ]), "La deuxième requête inverse les signes des scores, puis combine les valeurs 1, 4 et 10 avec d’autres poids. Ajouter une telle tête augmente le nombre de lectures logiques de la banque."),
  ),
  dsa: guide("Suivre une position de son score d’index jusqu’à sa valeur", ref("glm-5.3-CFG", "index_topk et indexer_types. Classement et budget réduits pour l’exercice."),
    frame("Distinguer les deux nombres", matrix("Trois positions construites et un budget d’une seule position", ["Score d’index", "Valeur"], [
      ["A", "1", "0"], ["B", hi("4"), "3"], ["C", "3", hi("9")],
    ]), "B reçoit le meilleur score de présélection. La position C transporte la valeur la plus élevée. L’indexeur classe les positions d’après ses scores."),
    frame("Acheminer le gagnant", graph("Une seule adresse peut parvenir à l’attention détaillée", [
      ["i", "Top-1 = B", 0, 0], ["v", "Valeur de B = 3", 1, 0, "accent"], ["o", "Lecture = 3", 2, 0, "green"],
    ], [["i", "v"], ["v", "o"]]), "Quand la sélection ne contient qu’un élément, son softmax d’attention vaut un. La valeur de C pourrait être très grande sans intervenir à ce pas."),
    frame("Franchir le seuil", lanes("Relever seulement le score d’index de C de 3 à 5", [
      ["Avant", "B (4) > C (3)", "lire B", "sortie 3"], ["Après", hi("C (5) > B (4)"), hi("lire C"), hi("sortie 9")],
    ]), "La perturbation change l’adresse sélectionnée avant le mélange des valeurs. Le vrai GLM 5.3 admet jusqu’à 2 048 positions. Avec plusieurs positions, un deuxième calcul peut aussi départager les contenus retenus."),
  ),
  qsa: guide("Ouvrir quatre positions avec un seul choix de microbloc", ref("qwen3.8-flash-next-CARD", "Qwen Sparse Attention, microblocs de quatre tokens et top-512."),
    frame("Regrouper les positions", lanes("Miniature avec huit tokens déjà visibles et un budget d’un bloc", [
      ["Microbloc A", "1", "2", "3", "4"], ["Microbloc B", "5", "6", "7", "8"],
    ]), "Le score de présélection porte sur un groupe de quatre positions. On suit le dernier token après fermeture des deux microblocs pour isoler ce premier choix."),
    frame("Classer les blocs", bars("Scores d’index construits", "points", 9, [
      ["Microbloc A", 8, "green"], ["Microbloc B", 7],
    ]), "A occupe la seule place. Les positions 1 à 4 entrent toutes dans la lecture détaillée, même si une seule d’entre elles finit par recevoir une part importante du poids."),
    frame("Inverser le choix", matrix("Même budget, seuls les scores du bloc B changent", ["Bloc retenu", "Positions admises"], [
      ["Scores A = 8, B = 7", "A", "1, 2, 3, 4"], ["Scores A = 8, B = 9", hi("B"), hi("5, 6, 7, 8")],
    ]), "Quatre adresses changent ensemble. Le vrai budget vaut 512 microblocs complets. La taille d’un bloc borne le grain de la présélection, tandis que le mélange d’attention conserve les tokens individuels."),
  ),
  "fenetre-glissante": guide("Une information traverse-t-elle deux fenêtres locales ?", ref("gemma-4-31b-it-CFG", "text_config.sliding_window et layer_types. Fenêtre de trois pour l’exercice."),
    frame("Tracer le bord", lanes("Fenêtre causale miniature de trois positions, token courant inclus", [
      ["Lecteur 3", hi("1"), "2", "3"], ["Lecteur 5", "3", "4", hi("5")],
    ]), "Une couche peut remonter de deux indices. La position 1 est admissible pour le lecteur 3 mais trop ancienne pour le lecteur 5."),
    frame("Suivre un seul saut", plate("fenetre-0", "La position 5 peut recevoir les entrées 3, 4 et 5", "Dans une seule couche, aucune flèche ne relie directement l’entrée 1 à la sortie 5."), "Au premier étage, un chemin allant de 1 à 5 demanderait un déplacement de quatre. La largeur de la fenêtre interdit ce saut."),
    frame("Ajouter une couche", plate("fenetre-1", "Le trajet 1 → 3 → 5 passe par un état intermédiaire", "Une première couche transmet de 1 à 3, la seconde de 3 à 5. Les deux sauts tiennent dans une fenêtre de trois."), "L’état à la position 3 peut maintenant porter de l’information issue de 1. Le second étage peut lire cet état depuis 5. Le graphe indique une dépendance possible dont l’importance réelle dépend des poids."),
  ),
  "cache-compresse": guide("Quand un token produit-il une nouvelle entrée comprimée ?", ref("deepseek-v4-flash-0731-INFER-SRC", "Compressor.forward et compress_ratio, émission aux frontières."),
    frame("Former le premier groupe", lanes("Pas de quatre à partir d’un début de séquence aligné", [
      ["Positions reçues", "1", "2", "3", hi("4")], ["Entrées émises", "0", "0", "0", hi("1")],
    ]), "Les premières positions contribuent au calcul du compresseur. À la quatrième, il émet une représentation. Ce compteur décrit la cadence et laisse le contenu appris du résumé ouvert."),
    frame("Examiner le reste", matrix("Longueur divisée par quatre", ["Groupes complets", "Reste", "Prochaine frontière"], [
      ["6 positions", "1", "2", "8"], ["7 positions", "1", "3", "8"], ["8 positions", hi("2"), "0", "12"],
    ]), "Recevoir le huitième token suffit à fermer le deuxième groupe. L’historique gagne alors une entrée entière à ce pas précis."),
    frame("Décaler d’un token", bars("Parmi les deux positions suivantes, où a lieu une émission ?", "nouvelles entrées", 1, [
      ["Passage de 7 à 8", 1, "green"], ["Passage de 8 à 9", 0],
    ]), "L’allongement est identique dans les deux essais. Seul le premier traverse une frontière. Une estimation moyenne d’un quart d’entrée par token masque ces émissions discrètes et les états de travail du compresseur."),
  ),
  ffn: guide("Que devient le signe d’une entrée dans un FFN ?", transformer("§3.3, équation 2, mêmes projections à chaque position."),
    frame("Déplier l’entrée", lanes("FFN construit, deux positions traitées avec les mêmes poids", [
      ["Position A", "x = −3", hi("(x, −x) = (−3, 3)")], ["Position B", "x = +2", hi("(x, −x) = (2, −2)")],
    ]), "La première projection crée deux coordonnées opposées à partir de chaque scalaire. À ce stade, les additionner directement donnerait zéro pour toute entrée."),
    frame("Rectifier puis recombiner", matrix("ReLU remplace les composantes négatives par zéro", ["Après ReLU", "Somme finale"], [
      ["A", "(0, 3)", hi("3")], ["B", "(2, 0)", hi("2")],
    ]), "La non-linéarité conserve la coordonnée positive, puis la projection finale additionne les deux coordonnées. Dans cette construction, le résultat est la valeur absolue de chaque entrée."),
    frame("Changer une position", bars("Sortie scalaire après remplacement de −3 par +5 en A", "unités", 5, [
      ["A avant", 3], ["A après", 5, "green"], ["B dans les deux essais", 2],
    ]), "A change de coordonnée active et de sortie. B reçoit exactement la même entrée qu’auparavant. Ces projections mélangent les canaux d’une position, sans connecter les positions entre elles."),
  ),
  swiglu: guide("Suivre le signe d’une porte SwiGLU", ref("ACA-ARCH-SWIGLU", "§2, variantes GLU et projection finale des FFN."),
    frame("Séparer les branches", graph("Deux projections issues du même état", [
      ["x", "État x", 0, 0], ["u", "Contenu u = 4", 1, 0], ["g", "Porte g = 1", 1, 1], ["v", "u × SiLU(g)", 2, 0, "accent"],
    ], [["x", "u"], ["x", "g"], ["u", "v"], ["g", "v"]]), "Dans cette coordonnée construite, on fixe le contenu à 4 et on isole la porte. La projection de sortie est prise égale à l’identité."),
    frame("Activer la porte", plate("swiglu-0", "À g = +1, le contenu sort avec une contribution de 2,924", "La courbe 4 × SiLU(g) est positive au point marqué g = 1."), "SiLU(g) multiplie g par sa sigmoïde. Pour g = 1, la sigmoïde vaut environ 0,731, et 4 × 1 × 0,731 vaut environ 2,924."),
    frame("Inverser le signe de g", plate("swiglu-1", "À g = −1, le même contenu donne environ −1,076", "La courbe 4 × SiLU(g) descend sous zéro au point marqué g = −1."), "La sigmoïde de −1 vaut environ 0,269. C’est le facteur g = −1 qui change le signe de la contribution. Un contenu nul rendrait le produit nul quelle que soit la porte."),
  ),
  rmsnorm: guide("D’où vient le diviseur commun de RMSNorm ?", ref("ACA-ARCH-RMSNORM", "§4, équation 4. Gain unitaire dans le calcul construit."),
    frame("Mesurer l’amplitude", lanes("Entrée (0, 2), gain unitaire, ε = 0 sur ce vecteur non nul", [
      ["Carrés", "0² = 0", "2² = 4"], ["Moyenne", "(0 + 4) ÷ 2", "2"], ["Racine", hi("√2")],
    ]), "La mesure d’amplitude tient compte du nombre de coordonnées. RMSNorm utilise un facteur partagé pour diviser les deux composantes du token."),
    frame("Diviser chaque coordonnée", matrix("Après mise à l’échelle", ["x", "y"], [
      ["Entrée", "0", "2"], ["Sortie", "0", hi("√2")], ["Carrés de sortie", "0", "2"],
    ]), "La moyenne des carrés de sortie est 1. La moyenne arithmétique des composantes reste positive, car cette opération n’a soustrait aucune moyenne."),
    frame("Doubler l’entrée", matrix("Partir de (0, 2) puis de (0, 4)", ["Diviseur", "Sortie y"], [
      ["Première entrée", "√2", "√2"], ["Entrée doublée", "2√2", hi("√2")],
    ]), "La moyenne des carrés quadruple et sa racine double. Le numérateur et le diviseur changent du même facteur. Ajouter un ε positif dans la racine rend cette invariance approximative, surtout à très petite amplitude."),
  ),
  "actif-resident": guide("Un expert peut être résident sans être appelé par le token", moe,
    frame("Placer les poids", lanes("Exemple construit, trois experts de même taille présents sur un dispositif", [
      ["Poids chargés", "A · 2 Mio", "B · 2 Mio", "C · 2 Mio"], ["Ensemble résident", hi("6 Mio")],
    ]), "On fixe le placement avant l’arrivée du lot. Les trois jeux de poids restent disponibles. On compte uniquement les experts et on suppose une branche appelée par token."),
    frame("Suivre les deux routes", matrix("Deux lots de deux tokens", ["Token 1", "Token 2", "Experts distincts touchés"], [
      ["Lot X", "A", "A", "{A}"], ["Lot Y", "A", "C", hi("{A, C}")],
    ]), "Changer le choix du second token double le nombre d’experts distincts touchés par le lot. Dans les deux cas, chaque token parcourt une seule branche."),
    frame("Compter les octets distincts", bars("Poids experts à trois périmètres", "Mio", 6, [
      ["Touchés par un token", 2], ["Touchés par le lot Y", 4, "amber"], ["Présents sur le dispositif", 6, "green"],
    ]), "Le lot Y requiert 4 Mio de poids distincts dans son calcul. Les 2 Mio de B demeurent chargés. Mesurer des transferts mémoire effectifs exigerait aussi de connaître l’ordre d’exécution et la réutilisation par les caches."),
  ),
  "expert-partage": guide("Suivre la contribution qui traverse toutes les routes", ref("ACA-ARCH-SHARED", "§3.2, Shared Expert Isolation et combinaison des sorties."),
    frame("Diviser le calcul", graph("Deux branches simultanées pour un même token", [
      ["x", "État entrant", 0, 0], ["s", "Expert commun", 1, 0, "green"], ["r", "Expert routé", 1, 1, "amber"], ["y", "Somme", 2, 0, "accent"],
    ], [["x", "s"], ["x", "r"], ["s", "y"], ["r", "y"]]), "Dans la miniature, la branche commune reçoit chaque token et renvoie (2, 1) pour celui-ci. Le routeur sélectionne une autre branche avec un poids unitaire."),
    frame("Choisir A", matrix("Première route construite", ["x", "y"], [
      ["Commun", "2", "1"], ["Routé A", "3", "0"], ["Sortie", hi("5"), hi("1")],
    ]), "A agit entièrement sur la première coordonnée. La seconde provient donc du chemin commun, qui s’ajoute à chaque choix."),
    frame("Acheminer vers B", lanes("Même token et branche commune, autre choix routé", [
      ["Commun", "(2, 1)"], ["Routé B", "(0, 4)"], ["Somme", hi("(2, 5)")],
    ]), "Le passage de A à B déplace la sortie de (−3, +4). Cette différence est exactement la différence des contributions routées, car les deux essais ont la même contribution commune."),
  ),
  "moe-latent": guide("Ce qu’une projection réduite transmet à l’expert", ref("kimi-k3-CFG", "text_config.hidden_size, routed_expert_hidden_size et moe_intermediate_size. Projections numériques construites."),
    frame("Réduire la largeur", graph("Exemple d’une branche routée à un seul degré de liberté", [
      ["x", "Entrée (1, 3)", 0, 0], ["z", "z = x₁ + x₂", 1, 0], ["e", "Expert 2z", 2, 0, "accent"],
    ], [["x", "z"], ["z", "e"]]), "La branche reçoit deux coordonnées mais les additionne avant l’expert. Il ne voit donc que z = 4."),
    frame("Revenir à la largeur d’entrée", lanes("Une projection de remontée produit deux coordonnées", [
      ["Latent", "z = 4"], ["Sortie expert", "2 × 4 = 8"], ["Remontée", "r ↦ (r, −r)", hi("(8, −8)")],
    ]), "La sortie a la largeur nécessaire pour se recombiner aux autres branches. Reconstruire deux coordonnées impose ici qu’elles soient opposées."),
    frame("Perturber dans la direction perdue", matrix("Le même expert et les mêmes projections traitent trois entrées", ["z", "Contribution"], [
      ["(1, 3)", "4", "(8, −8)"], ["(2, 2)", "4", hi("(8, −8)")], ["(2, 3)", "5", hi("(10, −10)")],
    ]), "Ajouter (1, −1) ne modifie pas la somme, donc la branche est aveugle à ce déplacement. Ajouter (1, 0) modifie sa sortie. D’autres chemins du bloc peuvent conserver des différences que cette projection a effacées."),
  ),
  yarn: guide("Comparer deux vitesses de rotation sur une même distance", ref("ACA-ARCH-YARN", "§3.2, interpolation NTK-by-parts, et §3.3. Exemple aux deux extrêmes de la rampe."),
    frame("Mesurer avant extension", matrix("Deux paires RoPE construites, déplacement de 8 positions", ["Vitesse", "Angle parcouru"], [
      ["Rapide", "1 rad/position", "8 rad"], ["Lente", "¼ rad/position", "2 rad"],
    ]), "Dans un plan rotatif, l’angle est la vitesse multipliée par la différence de positions. On prend une paire dans chacune des deux bandes extrêmes pour isoler le rôle des fréquences."),
    frame("Appliquer un facteur quatre", lanes("Aux extrêmes de la rampe d’interpolation", [
      ["Rapide", "1 rad/position", hi("1 rad/position")], ["Lente", "¼ rad/position", "÷ 4", hi("1/16 rad/position")],
    ]), "On conserve ici la vitesse de la paire rapide et on ralentit la paire lente. Les fréquences intermédiaires suivent un mélange progressif. YaRN traite également la température d’attention."),
    frame("Retrouver l’ancien angle", matrix("Combien de positions pour obtenir la même phase qu’avant ?", ["Distance 8", "Distance 32"], [
      ["Lente ralentie", "½ rad", hi("2 rad")], ["Rapide préservée", hi("8 rad"), "32 rad"],
    ]), "La paire lente doit désormais parcourir 32 positions pour accumuler ses anciens 2 radians. L’ancienne résolution de la paire rapide est conservée à courte distance. Ces angles seuls ne mesurent pas la qualité au contexte étendu."),
  ),
  nope: guide("Déplacer une clé dans une couche sans rotation", ref("glm-5.3-flash-CFG", "text_config.mla_use_nope et qk_rope_head_dim. Produit de contenu construit."),
    frame("Fixer le contenu", matrix("Une requête et une clé, sans biais ni rotation dans l’exercice", ["x", "y"], [
      ["Q", "1", "2"], ["K à l’indice 1", "3", "1"],
    ]), "On isole la comparaison directe de deux vecteurs déjà calculés et on suppose les deux positions visibles. La branche MLA principale de GLM 5.3 Flash fournit le cas où qk_rope_head_dim vaut zéro."),
    frame("Calculer le produit brut", lanes("Les composantes s’apparient avant la somme", [
      ["Coordonnée x", "1 × 3", "3"], ["Coordonnée y", "2 × 1", "2"], ["Score brut", "3 + 2", hi("5")],
    ]), "Aucun angle dépendant des indices n’intervient dans ce produit. On observe le score avant toute mise à l’échelle et toute normalisation."),
    frame("Séparer indice et contenu", matrix("Trois paires artificielles pour la même requête", ["K", "Score brut"], [
      ["Indice 1", "(3, 1)", "5"], ["Indice 8, contenu recopié", "(3, 1)", hi("5")], ["Indice 8, autre contexte", "(3, 2)", hi("7")],
    ]), "Déplacer une clé figée conserve ici le score. Recalculer l’état au nouvel emplacement peut modifier ses coordonnées, comme dans la troisième ligne. La causalité et les blocs antérieurs peuvent donc encore transmettre de l’information sur l’ordre."),
  ),
  "etat-convolution": guide("Retrouver une valeur d’avant l’interruption", ref("TOPK-LINEAR-PAPER-PIN", "§4, figure 3. Filtre construit pour montrer l’état local de convolution."),
    frame("Remplir le tampon", lanes("Filtre causal yₜ = xₜ − xₜ₋₂", [
      ["Avant la pause", "xₜ₋₂ = 7", "xₜ₋₁ = 4"], ["À la reprise", "xₜ = 9"],
    ]), "Pour le prochain résultat, le filtre doit disposer de l’entrée de deux pas plus tôt. Le tampon de deux éléments porte l’information nécessaire en plus de la mémoire récurrente éventuelle."),
    frame("Lire avec les trois coefficients", matrix("Après restauration du tampon", ["t−2", "t−1", "t"], [
      ["Entrée", "7", "4", "9"], ["Coefficient", "−1", "0", "+1"], ["Contribution", "−7", "0", "+9"],
    ]), "La somme vaut 2. On peut alors retirer 7 du tampon et conserver [4, 9] pour le token suivant."),
    frame("Omettre le tampon", bars("Sortie au premier token repris", "unités", 9, [
      ["Tampon [7, 4]", 2, "green"], ["Tampon remis à [0, 0]", 9, "amber"],
    ]), "Effacer l’historique remplace −7 par zéro et ajoute une erreur de +7. Le filtre recommence alors comme en début de séquence, même si l’on a correctement restauré les autres états du bloc."),
  ),
  gdn: guide("Pourquoi corriger l’erreur plutôt que réécrire toute la valeur ?", gdn,
    frame("Interroger l’état précédent", lanes("Écriture le long de la clé unitaire A, sans oubli dans cet exemple", [
      ["Lecture A", "6"], ["Lecture B orthogonale", "3"], ["Cible pour A", "2", hi("erreur 2 − 6 = −4")],
    ]), "La mémoire porte déjà une association pour A. Il faut donc retrancher une quantité malgré une valeur cible positive. Le résidu donne à la fois le signe et la taille de l’ajustement."),
    frame("Pondérer l’écriture", matrix("Trois choix de β à partir du même état", ["Correction sur A", "Nouvelle lecture A", "Lecture B"], [
      ["β = 0", "0", "6", "3"], ["β = ½", "−2", hi("4"), "3"], ["β = 1", "−4", hi("2"), "3"],
    ]), "La clé étant de norme un, β = 1 suffit pour atteindre la cible sur A. La direction B est orthogonale à l’écriture et garde 3."),
    frame("Lire entre les directions", lanes("Une requête unitaire q = (0,6 ; 0,8)", [
      ["Avant écriture", "0,6 × 6 + 0,8 × 3", "6"], ["Après β = 1", "0,6 × 2 + 0,8 × 3", hi("3,6")],
    ]), "La baisse de 2,4 vaut 0,6 fois la correction de −4 en amplitude. Une lecture oblique subit une partie du changement attribué à A. Lorsque la porte d’oubli agit, il faut d’abord recalculer la prédiction dans l’état atténué."),
  ),
  mhc: guide("Où la quantité totale se perd-elle dans un mélange ?", ref("ACA-ARCH-MHC", "§4.1–4.2, contrainte bistochastique sur le mélange résiduel. Deux flux scalaires construits."),
    frame("Distribuer deux flux", lanes("On isole la branche de mélange résiduel", [
      ["Entrée A", "12"], ["Entrée B", "0"], ["Total", hi("12")],
    ]), "Une ligne de matrice décrit ce qu’un destinataire prélève dans A et B. Si la ligne somme à un avec des coefficients positifs, ce destinataire reçoit une moyenne pondérée."),
    frame("Dupliquer la même préférence", matrix("Deux destinataires prélèvent chacun ¾ de A", ["Depuis A", "Depuis B", "Sortie"], [
      ["Vers A", "¾", "¼", "9"], ["Vers B", "¾", "¼", "9"], ["Somme", hi("1,5"), "0,5", hi("18")],
    ]), "Chaque ligne somme à un, mais la première colonne distribue au total une fois et demie le flux A. C’est ainsi que deux moyennes individuelles produisent un total supérieur à l’entrée."),
    frame("Équilibrer aussi les colonnes", matrix("Modifier la seconde ligne", ["Depuis A", "Depuis B", "Sortie"], [
      ["Vers A", "¾", "¼", "9"], ["Vers B", hi("¼"), hi("¾"), "3"], ["Somme", "1", "1", hi("12")],
    ]), "Les deux colonnes redistribuent maintenant une unité du flux d’origine. La matrice obtenue est bistochastique et conserve ici la somme. Le résultat concerne le mélange isolé, avant l’ajout de la contribution d’un sous-bloc."),
  ),
  ple: guide("Suivre l’identifiant qui change l’adresse du triplet", ref("qwen3.8-flash-next-CFG", "text_config.ple_layer_ids, ngram_size et heads_per_ngram. Hachages miniatures construits."),
    frame("Former les n-grammes", lanes("Identifiants consécutifs du texte", [
      ["Préfixe", "1", "2", hi("3")], ["Couple final", "2", "3"], ["Triplet final", "1", "2", "3"],
    ]), "Le même token termine deux séquences de longueurs différentes. Une table propre à chaque longueur peut donc apporter des vecteurs différents au bloc."),
    frame("Calculer les adresses", matrix("Hachage d’exercice en base dix, puis modulo sept", ["Code", "Ligne de sa table"], [
      ["Couple (2, 3)", "23", hi("2")], ["Triplet (1, 2, 3)", "123", hi("4")],
    ]), "On prend le reste de la division entière par sept. Dans chaque table, le numéro obtenu désigne le vecteur à consulter. Les petits hachages de l’exercice permettent de calculer les adresses à la main."),
    frame("Remplacer le token le plus ancien", matrix("Le préfixe devient (4, 2, 3)", ["Ancienne adresse", "Nouvelle adresse"], [
      ["Table des couples", "2", "2"], ["Table des triplets", "4", hi("423 modulo 7 = 3")],
    ]), "Seule la fenêtre du triplet inclut la première position. Elle change donc de ligne dans cet exemple. Avec une table de taille finie, d’autres entrées peuvent aussi partager un même reste."),
  ),
  engram: guide("Suivre le vecteur retrouvé jusqu’à la porte du flux", ref("deepseek-v4.1-flash-1017-INFER-SRC", "Engram.forward, gate.masked_fill et engram_mask pour les positions image."),
    frame("Distinguer la valeur du flux", lanes("Exemple construit après la recherche en table et la projection", [
      ["Flux au token", "3"], ["Valeur projetée", "8"], ["Porte calculée", "¼"],
    ]), "On suit une seule coordonnée de l’addition finale. Une valeur retrouvée en table peut contribuer différemment selon la porte calculée pour l’état courant."),
    frame("Laisser passer l’écriture", graph("Position admise dans la branche Engram", [
      ["v", "Valeur 8", 0, 0], ["p", "× ¼ = 2", 1, 0, "accent"], ["x", "Flux 3", 1, 1], ["y", "Somme 5", 2, 0, "green"],
    ], [["v", "p"], ["p", "y"], ["x", "y"]]), "La branche ajoute 2 au flux. Le calcul du hachage détermine ce qui a été retrouvé, puis la porte détermine l’amplitude ajoutée."),
    frame("Fermer par le masque", matrix("Le masque de la référence exclut la position image sur ce chemin", ["Porte effective", "Valeur", "Flux final"], [
      ["Position admise", "¼", "8", "5"], ["Position image exclue", hi("0"), "8", hi("3")], ["Valeur doublée, toujours exclue", "0", "16", "3"],
    ]), "Le masque impose zéro à la porte avant l’addition. Même en doublant la valeur finie, l’incrément reste nul. Cette observation concerne l’écriture Engram à cette position."),
  ),
}

export const guides: Record<string, VisualGuide> = { ...mechanisms, ...otherMechanisms, ...modelGuides }
