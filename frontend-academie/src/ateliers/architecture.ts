import type { CaseStudy } from "./types"
import { attentionCases } from "./architecture-attention"
import { blockCases } from "./architecture-blocs"
import { modelCases } from "./architecture-modeles"
import { plate, caseFrom, hi, matrix, python, state } from "./architecture-schema"

export const cases: Record<string, CaseStudy> = {
  ...attentionCases,
  ...blockCases,
  ...modelCases,
  "papier-gqa": caseFrom({ id: "ACA-ARCH-GQA", at: "§2.2, figure 2, moyenne des projections par groupe. §3, tableau 1, résultats après reprise.", page: 2 }, {
    simple: "Comment transformer un modèle qui conserve quatre descriptions d’un token en un modèle qui n’en garde que deux ? L’article rapproche les descriptions d’un même groupe en moyennant leurs règles de calcul, puis reprend l’apprentissage.",
    realSource: { id: "ACA-ARCH-GQA", at: "Tableau 1, lignes MHA-XXL et GQA-8-XXL. Résultats après reprise de 5 % des pas.", page: 3 },
    application: ["Conversion de T5.1.1 XXL en GQA-8", "Ainslie et al. regroupent les projections K et V des têtes du décodeur puis reprennent l’entraînement sur 5 % du nombre initial de pas. Le tableau 1, page 3 du PDF, rapporte un score moyen de 47,1 pour GQA-8-XXL et de 47,2 pour MHA-XXL sur les tâches de ce protocole."],
    title: "Convertir quatre projections à la main",
    setup: "Miniature à quatre têtes, à la même position et sur l’entrée scalaire x = 2. Pour rendre la conversion vérifiable, chaque projection K est un seul coefficient. On suit le côté K, puis on raisonne sur V de la même façon.",
    states: [
      state("Checkpoint à quatre têtes KV", plate("gqa-conversion-0", "Quatre projections indépendantes", "Pour x = 2, les quatre coefficients 1, 3, 6 et 10 donnent des clés 2, 6, 12 et 20."), "Multiplier l’entrée par chaque coefficient. Les quatre projections peuvent représenter quatre contenus distincts.", "Quatre scalaires de clé sont conservés par position dans cet exemple."),
      state("Checkpoint converti, avant reprise", plate("gqa-conversion-1", "Quatre têtes se rejoignent dans deux groupes", "Moyennes des coefficients par paire, soit 2 et 8. Appliqués à la même entrée 2, ils donnent les clés partagées 4 et 16."), "Former une seule matrice K par groupe. Répéter la même opération sur les projections V. Les projections Q restent distinctes.", "Les deux têtes du groupe A liront 4 au lieu de leurs anciennes clés 2 et 6. Le nouveau modèle a deux scalaires de clé par position."),
    ],
    insight: "La moyenne minimise la somme des écarts quadratiques aux anciens coefficients dans chaque groupe. Elle ne préserve généralement pas les sorties après le softmax. La reprise d’apprentissage fait donc partie du protocole qui donne le score publié.",
    transfer: ["Dans quel groupe la moyenne modifierait-elle le moins les clés pour toute entrée scalaire ?", "Dans un groupe aux coefficients proches. Deux coefficients égaux donnent exactement la même clé avant et après conversion. Des coefficients éloignés perdent davantage de distinction à l’initialisation."],
    code: python("Regrouper deux lignes de projection à la fois", `from statistics import mean

poids = [1, 3, 6, 10]
groupes = [poids[:2], poids[2:]]
poids_partages = [mean(groupe) for groupe in groupes]
print("avant", [2 * poids_k for poids_k in poids])
print("après", [2 * poids_k for poids_k in poids_partages])`,
    "avant [2, 6, 12, 20]\naprès [4, 16]",
    "Ce calcul porte sur les projections à l’initialisation. Obtenir les résultats de l’article exige aussi la reprise de l’entraînement et son protocole d’évaluation."),
  }),
  "papier-kimi-linear": caseFrom({ id: "TOPK-LINEAR-PAPER-PIN", at: "§3, équation 1. §5.2, tableau 1, ablation de l’alternance KDA–MLA.", page: 4 }, {
    simple: "Une mémoire peut atténuer différemment deux traces anciennes puis corriger seulement l’association que le nouveau token désigne. L’ordre de ces opérations détermine ce qui reste après l’écriture.",
    realSource: { id: "TOPK-LINEAR-PAPER-PIN", at: "§5.2, tableau 1, lignes 3:1 et 7:1, perplexité de validation.", page: 8 },
    application: ["L’ablation KDA–MLA de Kimi Linear", "L’équation 1 du rapport décrit la mise à jour par porte diagonale et correction delta. Pour ses modèles d’ablation à 16 couches et 16 têtes, le tableau 1, page 8 du PDF, rapporte une perplexité de validation de 5,65 pour le rapport 3:1 et de 5,70 pour 7:1, à budget d’entraînement fixé par les auteurs."],
    title: "Faire une écriture dans une mémoire à deux adresses",
    setup: "On reprend l’équation 1 avec deux directions de clé et une valeur scalaire. L’état initial S contient (6, 8). La clé d’écriture est (1, 0), la cible v vaut 7, le coefficient β vaut ½. Seule la porte de la seconde direction change entre essais.",
    states: [
      state("Portes identiques", matrix("Essai A · coefficients (½, ½)", ["Direction 1", "Direction 2"], [["État précédent", "6", "8"], ["Après oubli", "3", "4"], ["Correction", "+2", "0"], ["État final", hi("5"), hi("4")]]), "L’oubli donne (3, 4). La clé lit 3 dans ce nouvel état. La correction vers 7 vaut ½ × (7 − 3) = 2 et porte sur la première direction.", "La requête unitaire (0,6 ; 0,8) lit 0,6 × 5 + 0,8 × 4 = 6,2 avant la normalisation de sortie."),
      state("Oubli plus fort en direction 2", matrix("Essai B · coefficients (½, ¼)", ["Direction 1", "Direction 2"], [["État précédent", "6", "8"], ["Après oubli", "3", hi("2")], ["Correction", "+2", "0"], ["État final", "5", hi("2")]]), "Repartir du même état initial, mais multiplier la seconde direction par ¼. La clé lit encore 3 car elle pointe uniquement vers la première direction.", "La même requête lit 0,6 × 5 + 0,8 × 2 = 4,6. La baisse de 1,6 provient du coefficient 0,8 appliqué aux deux unités perdues sur la seconde direction."),
    ],
    insight: "Un même scalaire d’oubli ne peut pas conserver la moitié d’une direction et le quart de l’autre au même pas. L’exemple isole cette liberté de l’équation. La comparaison de perplexités porte sur des réseaux complets avec entraînement.",
    transfer: ["Si la requête finale est (1, 0), observe-t-on encore la différence entre les deux essais ?", "Non. Les deux états portent 5 dans la première direction. Il faut une requête qui lise aussi la seconde pour révéler l’effet de cette porte."],
    code: python("Calculer la correction après l’oubli", `ancien = [6, 8]
cle = [1, 0]
for portes in ([0.5, 0.5], [0.5, 0.25]):
    memoire = [a*b for a, b in zip(ancien, portes)]
    prediction = sum(k*s for k, s in zip(cle, memoire))
    correction = 0.5 * (7 - prediction)
    etat = [s + correction*k for s, k in zip(memoire, cle)]
    lecture = 0.6*etat[0] + 0.8*etat[1]
    print(etat, round(lecture, 1))`, "[5.0, 4.0] 6.2\n[5.0, 2.0] 4.6",
    "La requête finale est de norme un, comme après la normalisation L2 du §4. La clé lit l’état atténué pour calculer la correction, puis la requête lit l’état corrigé."),
  }),
}
