import { bars, caseFrom, hi, lanes, matrix, python, state } from "./architecture-schema"
import type { CaseStudy } from "./types"

export const cases: Record<string, CaseStudy> = {
  "moyenne-chiffree-ckks": caseFrom({ id: "ACA-THESE-CKKS", at: "Résumé, arithmétique approximative sur des vecteurs encodés" }, {
    title: "Reconstituer la cible de deux déplacements chiffrés",
    simple: "Deux ateliers alignent des gabarits. L’un mesure un déplacement vers la droite et vers le haut, l’autre vers la droite et vers le bas. La correction commune dépend du poids accordé à chaque atelier.",
    application: ["Opérations sur les emplacements de CKKSVector", "TenSEAL expose l’addition et la multiplication élément par élément, y compris avec un opérande en clair. On peut ainsi décrire la moyenne à coefficients publics comme un circuit sur des vecteurs chiffrés."],
    realSource: { id: "ACA-THESE-TENSEAL", at: "Section 3, addition et multiplication de vecteurs", page: 3 },
    setup: "Données fictives, en millimètres. A propose x = 2 et y = 6. B propose x = 10 et y = −2. Les clients ont rangé les coordonnées dans le même ordre. Le tableau montre au lecteur le calcul de référence en clair que le serveur évalue sur les chiffrés.",
    states: [
      state("Même poids", matrix("Deux demi-contributions", ["x en mm", "y en mm"], [
        ["A × 1/2", "1", "3"], ["B × 1/2", "5", "−1"], ["Référence", hi("6"), hi("2")],
      ]), "Multiplier chacune des deux coordonnées de chaque gabarit par 1/2, puis additionner par colonne.", "L’estimation commune vaut x = 6 mm et y = 2 mm. Deux chiffrés à deux emplacements donnent un chiffré de sortie contenant les deux coordonnées de la moyenne."),
      state("Trois parts pour A", matrix("Changer les coefficients publics", ["x en mm", "y en mm"], [
        ["A × 3/4", "1,5", "4,5"], ["B × 1/4", "2,5", "−0,5"], ["Référence", hi("4"), hi("4")],
      ]), "Normaliser les poids 3 et 1 par leur somme 4. Le changement de pondération déplace le résultat vers A dans les deux dimensions.", "La nouvelle référence vaut x = 4 mm et y = 4 mm. Le passage de (6, 2) à (4, 4) provient entièrement des poids choisis."),
    ],
    insight: "Pour isoler l’erreur d’un calcul approché, il faut lui comparer le même calcul en clair. Utiliser la référence uniforme pour juger la moyenne pondérée ferait compter l’effet des poids parmi les erreurs numériques.",
    transfer: ["Pour les poids 3/4 et 1/4, un énoncé donne x = 3,997 mm et y = 4,004 mm après décodage. Une tolérance absolue de 0,0035 mm sur chaque axe est-elle satisfaite ?", "L’écart absolu vaut 0,003 mm sur x et 0,004 mm sur y. Seul x respecte le seuil. Ces lectures hypothétiques illustrent le critère, la précision d’une exécution dépendrait de son contexte CKKS."],
    code: python("Calculer les références et les écarts fournis", `a = (2, 6)
b = (10, -2)
for parts_a, parts_b in [(1, 1), (3, 1)]:
    total = parts_a + parts_b
    cible = [(parts_a*x + parts_b*y) / total for x, y in zip(a, b)]
    print(cible)

lecture_fictive = [3.997, 4.004]
erreurs = [abs(m - r) for m, r in zip(lecture_fictive, cible)]
print([round(e, 3) for e in erreurs])`, "[6.0, 2.0]\n[4.0, 4.0]\n[0.003, 0.004]", "Le code établit les deux cibles en clair. La comparaison finale utilise la dernière pondération et des lectures imposées par l’exercice."),
  }),
  "separation-des-cles": caseFrom({ id: "ACA-THESE-TENSEAL", at: "Section 2.1, rôles des clés du contexte", page: 2 }, {
    title: "Décider si une somme peut quitter l’autorité",
    simple: "Les ateliers déposent chacun un compte de pièces chiffré. Le service de calcul peut terminer son addition alors que les conditions de communication du total restent à vérifier.",
    application: ["Deux sens du mot seuil", "Mouchet, Bertrand et Hubaux étudient une clé collective dont l’utilisation exige la participation d’un nombre défini de détenteurs de parts. L’exercice ci-dessous utilise une seule autorité et lui fait contrôler le nombre de contributions admises."],
    realSource: { id: "ACA-THESE-THRESHOLD", at: "Introduction, paragraphes « MHE-based MPC » et « Access-Structures »" },
    setup: "Trois ateliers fictifs inscrits au même tour comptent respectivement 4, 7 et 3 pièces. La politique de l’exercice autorise une seule remise de la somme finale au bureau désigné. Elle exige trois contributions distinctes, authentifiées et rattachées à ce tour. Les trois options sont des situations alternatives.",
    states: [
      state("Trois dossiers admis", lanes("Le circuit peut aller jusqu’à la remise", [
        ["Entrées", "A admis", "B admis", "C admis"], ["Sortie", "somme vérifiée", hi("1 remise", "green")],
      ]), "L’autorité contrôle les entrées, leur somme chiffrée, le tour et le destinataire. Ce tour n’a encore donné lieu à aucune remise.", "Une sortie est autorisée. Le total attendu en clair vaut 4 + 7 + 3 = 14 pièces. Avec CKKS, la lecture est approchée. Les clients et le serveur ne reçoivent ici aucune clé secrète."),
      state("Un dossier tardif", lanes("À la clôture du tour", [
        ["Entrées", "A admis", "B admis", hi("C hors délai", "amber")], ["Sortie", "2 dossiers admis", hi("0 remise", "amber")],
      ]), "À la clôture, le calculateur peut produire un chiffré à partir de A et B. L’autorité compare l’effectif admissible 2 au minimum 3.", "Le tour se termine sans remise en clair. Le fait qu’une somme de deux termes soit calculable ne change pas la règle de l’exercice."),
      state("Autre destinataire", matrix("Trois entrées, destinataire hors politique", ["requis", "demande"], [
        ["Effectif admis", "au moins 3", "3"], ["Destinataire", "bureau désigné", hi("autre bureau", "amber")], ["Remises", "si conditions réunies", "0"],
      ]), "À effectif complet, contrôler à qui serait communiqué le résultat.", "L’autorité ne remet aucune sortie à l’autre bureau. La capacité de déchiffrement reste chez le détenteur de la clé dans les trois situations."),
    ],
    insight: "L’effectif, l’identité du destinataire et la correspondance entre le chiffré et la somme autorisée répondent à trois questions différentes. La séparation des clés permet de placer ces contrôles au point où la valeur peut devenir lisible.",
    transfer: ["Si la règle passe à quatre contributions distinctes alors que seuls trois ateliers sont inscrits, combien d’agrégats de ce tour peuvent être remis ?", "Zéro. L’effectif maximal est trois. On peut toujours calculer une somme chiffrée de trois valeurs. Pour respecter cette politique, l’autorité la conserve chiffrée."],
  }),
  "mediane-geometrique": caseFrom({ id: "ACA-THESE-RFA", at: "Annexe C.2, équation 15 de l’itération classique", page: 27 }, {
    title: "Déplacer le troisième repère et recalculer le premier pas",
    simple: "Trois balises proposent un point de rendez-vous dans un plan. On cherche à minimiser la distance totale à parcourir en ligne droite, avec une voix par balise.",
    application: ["Une moyenne sécurisée appelée plusieurs fois", "Dans RFA, les auteurs utilisent des appels successifs à une primitive de moyenne sécurisée pour approcher un centre géométrique lissé. Leur analyse porte sur cette construction et ses hypothèses. Le calcul du plan ci-dessous applique en clair une itération classique, sans lissage."],
    realSource: { id: "ACA-THESE-RFA", at: "Section 4, algorithme 2 et construction de l’agrégateur", page: 9 },
    setup: "Le centre initial est l’origine, à mi-chemin entre A = (−2, 0) et B = (2, 0). C se situe sur l’axe vertical. Les distances sont exprimées en unités de longueur. Chaque option déplace seulement C et repart de l’origine.",
    states: [
      state("C à quatre unités", matrix("Du rayon au nouveau centre", ["A", "B", "C"], [
        ["Distance", "2", "2", "4"], ["Inverse", "1/2", "1/2", "1/4"], ["Part normalisée", "2/5", "2/5", hi("1/5")],
      ]), "Les inverses ont pour somme 5/4. Les deux abscisses se compensent. Seule C apporte une ordonnée non nulle.", "Le premier pas place le centre à y = (1/5) × 4 = 0,8. Pour les mêmes trois points, la moyenne arithmétique aurait donné y = 4/3, soit environ 1,333."),
      state("C à huit unités", matrix("Même départ, troisième distance doublée", ["A", "B", "C"], [
        ["Distance", "2", "2", "8"], ["Inverse", "1/2", "1/2", "1/8"], ["Part normalisée", "4/9", "4/9", hi("1/9")],
      ]), "La somme des inverses devient 9/8. Le coefficient normalisé de C passe de 1/5 à 1/9 pendant que son ordonnée double.", "Le premier centre atteint y = 8/9, soit environ 0,889. La moyenne arithmétique atteint y = 8/3, soit environ 2,667. Dans chaque calcul de Weiszfeld, C continue à participer."),
    ],
    insight: "Le poids dépend de la distance au centre courant. Le rayon de C a doublé, son poids provisoire a été divisé par deux. La normalisation par la somme de tous les poids explique le déplacement résiduel du premier centre.",
    transfer: ["Après le premier pas vers C à quatre unités, peut-on garder les poids 2/5, 2/5 et 1/5 pour le deuxième pas ?", "Il faut les recalculer. À y = 0,8, A et B sont chacun à √(4 + 0,8²) ≈ 2,154 du centre, et C est à 3,2. Les nouveaux inverses donnent y ≈ 1,007 pour le centre suivant."],
    code: python("Calculer deux pas en clair sur le triangle", `from math import dist

points = [(-2, 0), (2, 0), (0, 4)]
centre = (0, 0)
for _ in range(2):
    distances = [dist(centre, point) for point in points]
    poids = [1 / d for d in distances]  # distances positives ici
    centre = tuple(sum(w*p[j] for w, p in zip(poids, points)) / sum(poids)
                   for j in range(2))
    objectif = sum(dist(centre, p) for p in points)
    print(round(centre[1], 3), round(objectif, 3))`, "0.8 7.508\n1.007 7.471", "La première colonne suit l’ordonnée, la seconde la somme des longueurs. Deux pas suffisent à observer une diminution, dès le premier déplacement depuis l’origine."),
  }),
  "confidentialite-differentielle": caseFrom({ id: "ACA-THESE-DWORK-ROTH", at: "Section 3.3, théorème 3.6 sur le bruit de Laplace", page: 36 }, {
    title: "Choisir la précision d’un total de tâches protégé",
    simple: "Une fédération fictive veut publier un seul total. Un atelier peut avoir réalisé de nombreuses tâches, mais sa contribution au calcul est plafonnée. Le nombre de tâches retenues par atelier fixe l’ampleur du bruit nécessaire.",
    application: ["Passer de l’événement au participant", "Le NIST décrit l’effet d’un plafonnement des contributions sur l’unité de confidentialité. Si un participant fournit plusieurs événements, borner leur nombre total limite l’effet de son ajout ou de son retrait."],
    realSource: { id: "ACA-THESE-NIST-DP", at: "Section 2.4, « Transforming the Unit of Privacy: Bounding Contributions »", page: 33 },
    setup: "Trois ateliers fictifs comptent 5, 2 et 0 tâches. On retient au plus 3 tâches par atelier, soit une somme plafonnée de 5. Deux jeux voisins diffèrent par un atelier entier. Le seul résultat publié est cette somme augmentée d’un unique bruit de Laplace. On compare deux choix possibles pour cette publication.",
    states: [
      state("Budget ε = 0,75", bars("Seuil d’erreur et échelle du bruit", "tâches", 5, [["Sensibilité", 3], ["Échelle b", 4, "accent"], ["Seuil étudié", 4, "amber"]]), "Diviser la sensibilité 3 par ε = 0,75 pour obtenir b = 4. Pour une loi de Laplace centrée, P(|bruit| > t) = exp(−t/b) pour t ≥ 0.", "La probabilité d’un écart au total plafonné supérieur à 4 tâches vaut exp(−1) ≈ 36,8 %. Le mécanisme idéal satisfait (0,75, 0)."),
      state("Budget ε = 1,5", bars("Même sensibilité, nouvelle échelle", "tâches", 5, [["Sensibilité", 3], ["Échelle b", 2, "green"], ["Seuil étudié", 4, "amber"]]), "Diviser 3 par 1,5. Avec b = 2, le seuil de 4 tâches représente deux fois l’échelle.", "La probabilité recherchée vaut exp(−2) ≈ 13,5 %. Le bruit diminue et le facteur multiplicatif autorisé dans la borne de confidentialité augmente. Le mécanisme idéal satisfait (1,5, 0)."),
    ],
    insight: "Ces pourcentages décrivent l’erreur de publication autour du total plafonné. Le paramètre δ reste zéro dans les deux options. Il représente une marge additive dans la définition de confidentialité, indépendamment du seuil d’erreur de quatre tâches.",
    transfer: ["Un atelier répartit cinq tâches entre deux fichiers de deux et trois tâches. Quel plafonnement conserve la sensibilité annoncée ?", "Il faut regrouper les fichiers de l’atelier avant de plafonner son total à trois. Un plafond par fichier autoriserait ici une variation de cinq tâches au retrait de ce seul atelier."],
    code: python("Comparer deux lois de bruit sans publier de données", `from math import exp

sensibilite = 3
for epsilon in (0.75, 1.5):
    echelle = sensibilite / epsilon
    proba = exp(-4 / echelle)
    print(echelle, round(100 * proba, 1))`, "4.0 36.8\n2.0 13.5", "Ce calcul déterministe compare les échelles et les probabilités des deux lois théoriques. Un mécanisme de publication demanderait un véritable tirage aléatoire et une comptabilité des sorties."),
  }),
}
