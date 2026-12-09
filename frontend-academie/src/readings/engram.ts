import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"
import type { Citation, Paper, Purpose } from "../types"
import type { PaperStudy } from "./types"

const sourceId = "ACA-EDGE-ENGRAM-PAPER"
const article = "article-engram"

function passage(page: number, at: string): Citation {
  return { id: sourceId, page, at: "arXiv 2601.07372v2, " + at }
}

const lookup = passage(4, "§2.2–2.3, équations 1 à 5. Hachage, concaténation, projections, porte et convolution causale.")
const training = passage(9, "tableau 1 et §4.1 p. 10. Paramètres, experts, volume de préentraînement, métrique et nombre d’exemples de chaque épreuve.")
const longContext = passage(11, "tableau 2 et §5.1 p. 12. Résultats à 32 768 tokens après le même entraînement d’extension.")
const offload = passage(18, "tableau 4 et protocole §6.4 p. 17. Deux réseaux denses sur NVIDIA H800, 512 séquences, table en mémoire hôte et transferts PCIe.")

export const paper: Paper = {
  id: article,
  title: "Conditional Memory via Scalable Lookup: A New Axis of Sparsity for Large Language Models",
  year: "2026",
  question: "Peut-on confier une part des paramètres d’un mélange d’experts à une table de motifs locaux, tout en gardant le même budget de calcul par token ?",
  method: "Cheng et al. comparent deux modèles de 26,7 milliards de paramètres. Ils ramènent le nombre d’experts routables de 72 à 55 et consacrent 5,7 milliards de paramètres à Engram. À certaines couches, les derniers identifiants de tokens désignent des lignes apprises. L’état courant règle leur contribution à la suite du calcul.",
  result: "Après les mêmes 262 milliards de tokens, le tableau 1 donne 55,9 % de réponses exactes sur BBH pour Engram-27B et 50,9 % pour MoE-27B. Sur MMLU, les scores sont de 60,4 % et 57,4 %. Les deux modèles activent 3,8 milliards de paramètres par token selon la convention des auteurs.",
  limit: "La comparaison échange des experts contre le module Engram complet. L’essai de débit porte sur deux réseaux denses distincts, dans un prototype sur H800. Les résultats pour un service vLLM ou SGLang sous KServe sur B300 restent à mesurer.",
  source: passage(3, "Cheng et al., premier dépôt le 12 janvier 2026, révision du 12 juillet 2026. Figure 1, §2 et tableau 1 p. 9. Les pages sont celles de la révision arXiv. L’édition ACL de juillet emploie le nom Deep Sparse Embedding."),
  related: ["table-engram", "engram", "embedding", "moe"],
}

export const purposes: Record<string, Purpose> = {
  [article]: {
    why: "Un nom propre ou une expression fréquente peut s’étendre sur plusieurs tokens. Engram permet d’apprendre un vecteur pour un motif court et de retrouver ses composantes dès que ses identifiants sont connus. Le contexte de la phrase décide ensuite de la place que prend ce vecteur.",
    use: "Pour expliquer deux lectures de « serre la vis », suivre d’abord les adresses des lignes, puis le coefficient qui multiplie leur valeur. Pour évaluer l’intérêt de cette mémoire, comparer Engram-27B à MoE-27B, qui a reçu autant de tokens et dispose du même nombre total de paramètres.",
    source: sourceId,
  },
}

export const study: PaperStudy = {
  vocabulary: [
    { term: "N-gramme suffixe", meaning: "Suite de n identifiants consécutifs qui se termine à la position étudiée. À la fin de « serre la vis », le bigramme est « la vis » et le trigramme est « serre la vis » si chaque mot occupe un token." },
    { term: "Table de vecteurs appris", meaning: "Paramètres organisés en lignes. Un indice entier sélectionne une ligne et restitue ses composantes numériques. Dans Engram, plusieurs lectures contribuent au vecteur d’une position.", lesson: "table-engram" },
    { term: "Collision de hachage", meaning: "Deux motifs distincts obtiennent la même adresse dans une table. Une autre tête de hachage peut encore les distinguer dans sa propre table." },
    { term: "Porte contextuelle", meaning: "Coefficient compris entre zéro et un. Il module la valeur retrouvée selon l’accord entre la clé de cette valeur et l’état caché du token.", lesson: "engram" },
    { term: "Budget de paramètres inactifs", meaning: "Dans l’étude d’allocation, différence entre le nombre de paramètres considérés et le nombre activé pour un token. La fraction ρ de ce budget va aux experts, le reste aux tables Engram.", lesson: "moe" },
  ],
  mechanism: [
    {
      title: "Qu’est-ce qui détermine une adresse ?",
      paragraphs: [
        "À la position du dernier token, Engram prend des suffixes de plusieurs longueurs. Une correspondance précalculée regroupe certains identifiants qui représentent des graphies voisines, par exemple des variantes de casse. Elle ne sert qu’à adresser Engram. L’embedding d’entrée ordinaire continue de recevoir les identifiants du tokenizer. L’annexe C compte 23,43 % d’identifiants en moins dans le vocabulaire ainsi projeté pour le tokenizer étudié.",
        "Pour chaque longueur, plusieurs têtes combinent les identifiants par multiplication et OU exclusif (XOR). Chaque tête choisit une ligne de sa propre table, de taille première. On juxtapose les vecteurs lus pour former un seul vecteur e. Cela évite de réserver une ligne à chaque suite possible. Deux suites peuvent partager une ligne, voire plusieurs. À longueurs et nombre de têtes fixés, agrandir les tables augmente le stock de poids et laisse constant le nombre de lectures par token.",
      ],
      source: passage(4, "§2.2, équations 1–2. Figure 1 p. 3 pour la voie d’entrée et tableau 6 p. 35 pour la projection du vocabulaire."),
    },
    {
      title: "Pourquoi une même adresse peut-elle produire deux contributions différentes ?",
      paragraphs: [
        "Deux projections apprises transforment e en clé k et en valeur v. La clé est comparée à l’état caché h, qui a déjà reçu le contexte des couches précédentes. L’équation 4 normalise h et k par leur moyenne quadratique, prend leur produit scalaire, divise par la racine de leur dimension et applique une sigmoïde. Si les deux directions s’accordent, une plus grande fraction de v passe.",
        "Une convolution causale traite ensuite chaque canal de la suite de valeurs pondérées. Son noyau a quatre positions espacées selon l’ordre maximal des n-grammes. Sa sortie passe par SiLU et s’ajoute à la valeur pondérée. Le module ajoute le résultat au flux résiduel avant l’attention et le mélange d’experts. Dans le réseau à quatre branches du papier, les branches partagent la table et la projection de valeur. Chacune a sa projection de clé et calcule sa propre porte.",
      ],
      source: passage(4, "§2.3, équations 3–5. §2.4, équation 6 et partage entre les quatre branches pp. 5–6."),
    },
    {
      title: "Quelle part du modèle donner aux tables ?",
      paragraphs: [
        "Les auteurs allouent une fraction ρ du budget de paramètres inactifs aux experts et une fraction 1 − ρ aux tables. Ils fixent le nombre total de paramètres considéré, le nombre activé par token et la procédure d’entraînement à l’intérieur de chaque comparaison. Dans la figure 3, la perte de validation est la plus basse autour de 75 à 80 % pour les experts et de 20 à 25 % pour Engram, aux deux budgets de calcul explorés. Cette plage dépend du régime étudié.",
        "Pour l’expérience à 26,7 milliards de paramètres, ils gardent deux experts partagés et six experts routés actifs par token. Ils échangent 17 des 72 experts disponibles contre 5,7 milliards de paramètres Engram. La configuration place Engram aux couches que le papier numérote 2 et 15, avec des bigrammes et des trigrammes. Engram-40B conserve les 55 experts et étend la mémoire à 18,5 milliards de paramètres. Son total de 39,5 milliards change la comparaison.",
      ],
      source: passage(8, "§3.1, équation 7 et figure 3 p. 7. Tableau 1 p. 9, configurations §4.1 p. 10 et tableau 5 p. 33."),
    },
    {
      title: "Une représentation arrive-t-elle plus tôt dans les couches ?",
      paragraphs: [
        "Les auteurs projettent chaque état intermédiaire avec la tête de sortie pour comparer sa distribution de prédictions à celle de la dernière couche. Ils calculent aussi la similarité entre les représentations couche par couche avec la mesure CKA. Par exemple, la représentation de la couche 5 d’Engram-27B ressemble le plus à celle située vers la couche 12 de MoE-27B. L’expérience établit une ressemblance statistique. Les deux réseaux exécutent toujours leurs 30 blocs.",
        "Une autre expérience, sur un MoE de 3 milliards de paramètres et une mémoire fixe de 1,6 milliard, fait varier les couches qui reçoivent Engram. Une seule insertion à la couche 2 donne une perte de validation de 1,770. Répartir la même mémoire aux couches 2 et 6 donne 1,768. Le témoin sans module obtient 1,808. Ce test de placement porte sur ce petit réseau à 12 couches.",
      ],
      source: passage(15, "§6.1.2, interprétation de CKA, figure 4 p. 13. Protocole §6.2, figure 5 p. 15 et résultats de placement p. 16."),
    },
    {
      title: "Comment un motif court peut-il aider lors d’un test à 32 768 tokens ?",
      paragraphs: [
        "Le suffixe consulté reste local. L’attention du réseau continue de relier les positions éloignées. Les auteurs avancent qu’un modèle qui retrouve certaines associations locales dans ses tables peut consacrer davantage de ses représentations au reste de la séquence. Ils testent cette hypothèse en soumettant plusieurs checkpoints au même entraînement d’extension du contexte, soit 5 000 pas et 30 milliards de tokens.",
        "À 50 000 pas de préentraînement pour chacun, la précision RULER passe de 84,2 à 97,0 % sur l’épreuve à plusieurs requêtes (Multi-Query NIAH). Pour la recherche d’un seul élément (Single NIAH), elle passe de 100,0 à 99,3 %. Les auteurs évaluent aussi Engram au pas 46 000, où sa perte avant extension vaut 1,63 comme celle du MoE au pas 50 000. Engram obtient également 97,0 % en Multi-Query. Le score de cette tâche concerne le modèle complet, attention comprise.",
      ],
      source: longContext,
    },
    {
      title: "Quand le GPU peut-il attendre la mémoire hôte ?",
      paragraphs: [
        "Dès que les identifiants d’entrée sont connus, on peut préparer les lignes nécessaires au bloc qui contient Engram. Dans le prototype des auteurs fondé sur nano-vLLM, le premier bloc calcule pendant que les lignes du deuxième arrivent de la mémoire hôte par PCIe. Une table de 100 milliards de paramètres reste entièrement en DRAM hôte. Le nombre d’octets effectivement transférés dépend des lignes demandées et de leur représentation.",
        "Sur H800, pour 512 séquences dont les longueurs sont tirées uniformément entre 100 et 1 024, le débit du réseau dense 4B passe de 9 031,62 à 8 858,28 tokens/s après ajout d’Engram. Pour le dense 8B, il passe de 6 315,52 à 6 140,02 tokens/s. Les baisses calculées sont de 1,92 % et 2,78 %. Le témoin est le réseau dense seul. Une seconde mesure avec la même table en mémoire GPU serait nécessaire pour isoler le seul coût du placement en DRAM hôte.",
      ],
      source: offload,
    },
  ],
  diagram: {
    file: "figures/articles/article-engram.svg",
    clickablePanels: true,
    title: "Deux phrases, les mêmes lignes Engram",
    alt: "« Le mécanicien » et « La direction » aboutissent au suffixe commun « serre la vis ». Les lignes sélectionnées dans deux tables forment le vecteur (1, 1). Deux états cachés opposés donnent des portes de 0,804 et de 0,196 pour la même valeur (2, 0).",
    caption: "Exemple construit à la position « vis ». Chaque mot représente ici un token. Les petits entiers, les tables et les états cachés sont choisis pour suivre une lecture complète à la main. Le calcul s’arrête juste avant la convolution.",
    regions: [
      { label: "Suffixe commun", box: [2.5, 2, 95, 20], explanation: "Les trois derniers identifiants canoniques valent 2, 5 et 7 dans les deux phrases. Les tokens distincts situés plus tôt peuvent avoir modifié l’état caché à la position « vis »." },
      { label: "Lignes adressées", box: [2.5, 24, 95, 29], explanation: "Une tête lit la ligne 1 de la table des bigrammes, une autre lit la ligne 2 de la table des trigrammes. La figure montre quelques adresses de chacune des deux tables. Le nombre 1 inscrit sous chacune est la valeur scalaire choisie pour la ligne lue." },
      { label: "Clé et valeur", box: [2.5, 55, 95, 14], explanation: "La juxtaposition des deux nombres donne e = (1, 1). Dans l’exercice, la projection de clé recopie e. La projection de valeur additionne ses deux composantes sur le premier canal et donne zéro sur le second, d’où v = (2, 0)." },
      { label: "Contribution du contexte", box: [2.5, 71, 95, 27], explanation: "Les états cachés choisis ont des directions opposées. La longueur de chaque barre indique la porte α sur une échelle de 0 à 1. La première composante de la valeur pondérée vaut environ 1,61 pour le mécanicien et 0,39 pour la direction. Ces nombres illustrent l’équation 4 du papier." },
    ],
    source: passage(4, "équations 1 à 4. Schéma et entrées pédagogiques originaux, inspirés du trajet de la figure 1 p. 3."),
  },
  worked: {
    title: "De combien de temps dispose le transfert des lignes ?",
    assumptions: "Exemple de calendrier construit sur le principe de la figure 2. À t = 0, les identifiants sont connus. Le premier bloc dure 2 ms et le bloc qui consomme les lignes dure 2 ms. Une lecture hôte, incluant la copie vers le GPU, dure d’abord 1,5 ms. On suppose le calcul et la copie indépendants et on ignore les autres coûts.",
    steps: [
      { label: "Démarrer la lecture après le premier bloc", detail: "Le GPU termine le premier bloc à 2 ms. Les lignes arrivent à 3,5 ms. Le deuxième bloc termine à 5,5 ms." },
      { label: "Démarrer la lecture dès t = 0", detail: "Les lignes arrivent à 1,5 ms pendant le premier bloc. Le deuxième bloc peut démarrer à 2 ms et finit à 4 ms. Les 1,5 ms de transfert ont été recouvertes par du calcul." },
      { label: "Ralentir le transfert", detail: "Si le transfert anticipé dure 3 ms, le premier bloc se termine à 2 ms et attend encore 1 ms. Le deuxième bloc s’achève à 5 ms. L’attente visible est le maximum entre zéro et la durée du transfert moins celle du calcul disponible." },
    ],
    conclusion: "Une adresse connue à l’avance donne une occasion de lancer la copie. Le gain dépend du temps pendant lequel cette copie peut avancer avant que le bloc ait besoin des lignes. Le tableau 4 publie des débits de bout en bout pour son expérience sur H800.",
  },
  experiment: {
    title: "MoE-27B et Engram-27B à taille égale",
    protocol: "Tableau 1 de Cheng et al. Même ordre des 262 milliards de tokens, 30 couches, 26,7 milliards de paramètres au total et 3,8 milliards activés par token, embedding de tokens exclu du compte actif. Les scores sont en pourcentage. Le nombre d’exemples désigne les démonstrations données dans le prompt. EM exige une réponse identique à la référence et Pass@1 mesure la réussite d’une solution proposée.",
    columns: ["Épreuve et protocole", "MoE-27B", "Engram-27B", "Écart en points"],
    rows: [
      ["MMLU · exactitude · 5 exemples", "57,4", "60,4", "+3,0"],
      ["MMLU-Redux · exactitude · 5 exemples", "60,6", "64,0", "+3,4"],
      ["BBH · EM · 3 exemples", "50,9", "55,9", "+5,0"],
      ["HumanEval · Pass@1 · 0 exemple", "37,8", "40,8", "+3,0"],
      ["MATH · EM · 4 exemples", "28,3", "30,7", "+2,4"],
    ],
    interpretation: "Les écarts comparent les deux modèles sur la même épreuve. Le résumé mentionne +3,4 pour MMLU. La soustraction de la ligne MMLU donne 60,4 − 57,4 = 3,0 points, comme l’indique le §4.2 p. 11. Le gain de 3,4 se retrouve sur la ligne distincte MMLU-Redux.",
    boundary: "Ce tableau présente les observations des auteurs pour leur préentraînement et leurs prompts. Le contraste porte sur l’ensemble de la réallocation des experts et de l’ajout d’Engram. La colonne Engram-40B du papier utilise 39,5 milliards de paramètres et requiert donc une autre comparaison. Le tableau ne donne pas d’intervalle d’incertitude pour ces écarts.",
    source: training,
  },
  check: {
    question: "Deux phrases finissent par les mêmes trois identifiants. À la même couche d’Engram-27B, que sait-on avant de connaître leurs états cachés ?",
    answer: "Pour chaque tête de la couche, les adresses des bigrammes et trigrammes coïncident. Les vecteurs lus et leur concaténation sont identiques, ainsi que les projections de clé et de valeur pour une branche donnée. Le calcul du coefficient de porte attend l’état caché. La convolution qui suit dépend aussi des valeurs pondérées de positions antérieures.",
  },
}

function gateCalculation(opposite: boolean): Visual {
  return {
    kind: "matrix",
    title: opposite ? "« La direction serre la vis »" : "« Le mécanicien serre la vis »",
    columns: ["Valeur dans l’exemple"],
    rows: [
      { label: "Ligne du bigramme / trigramme", cells: ["1 / 2"] },
      { label: "Clé k / valeur v", cells: ["(1, 1) / (2, 0)"] },
      { label: "État caché h", cells: [opposite ? "(−1, −1)" : "(1, 1)"] },
      { label: "Score normalisé", cells: [opposite ? "−√2" : "+√2"] },
      { label: "Porte α", cells: [{ text: opposite ? "0,196" : "0,804", tone: opposite ? "amber" : "green" }] },
      { label: "Valeur pondérée α × v", cells: [opposite ? "(0,391 ; 0)" : "(1,609 ; 0)"] },
    ],
  }
}

export const cases: Record<string, CaseStudy> = {
  [article]: {
    simple: "Le mécanicien et la direction peuvent tous deux « serrer la vis ». Si les derniers tokens sont identiques, leurs adresses de lecture le sont aussi. Changer seulement l’état caché permet d’observer à quel moment le sens du contexte peut intervenir.",
    real: {
      title: "Les portes sur des expressions du papier",
      detail: "La figure 7 visualise l’activation des portes en fin d’expression, par exemple sur « Way » dans « the Milky Way ». Les auteurs ont choisi, parmi huit portes par token, celles qui s’accordaient le mieux avec les motifs illustrés. L’image documente ces exemples sélectionnés.",
      source: passage(19, "figure 7, §6.5 et note 2 p. 18 sur le choix des portes affichées."),
    },
    title: "Quel effet a la phrase sur la valeur « serre la vis » ?",
    setup: "On choisit une tête pour chaque longueur et les identifiants serre = 2, la = 5, vis = 7. Les tables comptent 7 et 11 lignes. Les deux entrées sélectionnées contiennent chacune un scalaire égal à 1. La clé recopie les deux scalaires, la valeur les additionne dans sa première composante. Le contexte est représenté par un état de dimension deux choisi pour l’exercice. La norme RMS a des gains unitaires et on néglige son terme de stabilité numérique.",
    states: [
      { label: "Le mécanicien", visual: gateCalculation(false), operation: "Pour h = (1, 1) et k = (1, 1), les deux normes RMS valent 1. Le produit scalaire vaut 2 et le score de dimension deux vaut 2 / √2 = √2.", result: "La sigmoïde de √2 vaut environ 0,804. En multipliant v = (2, 0) par la porte avant arrondi, on obtient (1,609 ; 0) à trois décimales." },
      { label: "La direction", visual: gateCalculation(true), operation: "On garde les identifiants, les lignes, k et v. L’état h = (−1, −1) inverse le signe du produit scalaire. Le score vaut −√2.", result: "La porte vaut environ 0,196. La valeur pondérée a pour première composante 0,391. Cette contribution entre ensuite dans la convolution et la connexion résiduelle du papier." },
    ],
    insight: "Changer le préfixe peut modifier la pondération à travers h alors que les suffixes continuent de désigner exactement les mêmes poids. Les états des phrases françaises sont une hypothèse de calcul. Pour leur attribuer des portes effectivement apprises, il faudrait les tokeniser et relever les activations d’un modèle précis.",
    challenge: { question: "Le rapprochement de deux vecteurs permet-il à la porte de consulter une autre ligne plus adaptée ?", answer: "Les adresses sont déjà fixées avant que le score soit calculé. La porte règle l’amplitude de la valeur disponible. Plusieurs têtes peuvent atténuer les effets d’une collision en fournissant d’autres composantes, chacune à l’adresse choisie par son propre hachage." },
    source: lookup,
    code: {
      title: "Calculer les deux adresses puis les deux portes",
      language: "Python 3 · bibliothèque standard",
      source: lookup,
      snippet: `from math import exp, sqrt

def adresse(identifiants, facteurs, nombre_lignes):
    empreinte = 0
    for identifiant, facteur in zip(identifiants, facteurs):
        empreinte ^= identifiant * facteur
    return empreinte % nombre_lignes

def normaliser(vecteur):
    rms = sqrt(sum(x * x for x in vecteur) / len(vecteur))
    return [x / rms for x in vecteur]

suffixe = [2, 5, 7]
r2 = adresse(suffixe[-2:], [3, 1], 7)
r3 = adresse(suffixe, [5, 3, 1], 11)
print("lignes", r2, r3)

# Seules les lignes consultées sont renseignées.
table2, table3 = {1: 1}, {2: 1}
e = (table2[r2], table3[r3])
cle, valeur = e, (sum(e), 0)
for nom, h in [("mécanicien", (1, 1)), ("direction", (-1, -1))]:
    produit = sum(a * b for a, b in zip(normaliser(h), normaliser(cle)))
    porte = 1 / (1 + exp(-produit / sqrt(len(h))))
    print(nom, f"{porte:.3f}", [round(porte * x, 3) for x in valeur])`,
      expected: "lignes 1 2\nmécanicien 0.804 [1.609, 0.0]\ndirection 0.196 [0.391, 0.0]",
      why: "Pour le bigramme, 15 XOR 7 = 8, dont le reste modulo 7 vaut 1. Pour le trigramme, 10 XOR 15 XOR 7 = 2, qui donne la ligne 2 modulo 11. Les coefficients, les tables et les projections sont construits pour cet exercice. Le calcul de porte suit l’équation 4 de la révision arXiv v2 et s’arrête à la valeur pondérée.",
    },
  },
}

export const guides: Record<string, VisualGuide> = {
  [article]: {
    title: "Lire les comparaisons d’Engram en gardant le bon témoin",
    source: passage(9, "tableau 1, tableau 2 p. 11 et tableau 4 p. 18, avec les protocoles §4.1, §5.1 et §6.4."),
    steps: [
      {
        label: "Fixer le budget",
        visual: { kind: "matrix", title: "Même préentraînement, répartition différente", columns: ["MoE-27B", "Engram-27B"], rows: [
          { label: "Paramètres totaux (milliards)", cells: ["26,7", "26,7"] },
          { label: "Actifs par token (milliards)", cells: ["3,8", "3,8"] },
          { label: "Experts routables", cells: ["72", "55"] },
          { label: "Experts routés retenus", cells: ["6", "6"] },
          { label: "Mémoire Engram (milliards de paramètres)", cells: ["0", "5,7"] },
        ] },
        explanation: "Le tableau 1 fixe la taille des deux modèles et le nombre de tokens d’entraînement. Les deux gardent aussi deux experts partagés. Comparer les lignes permet d’identifier la capacité déplacée vers Engram et la part de calcul que les auteurs gardent constante.",
      },
      {
        label: "Comparer deux scores",
        visual: { kind: "bars", title: "BBH · réponses exactes avec trois démonstrations", unit: "%", max: 100, bars: [
          { label: "MoE-27B", value: 50.9, tone: "muted" },
          { label: "Engram-27B", value: 55.9, tone: "green" },
        ] },
        explanation: "Sur BBH, 55,9 − 50,9 donne un écart de 5,0 points de pourcentage. Le protocole et la métrique sont les mêmes pour ces deux valeurs. Cet écart mesure l’effet de toute la modification d’architecture dans la comparaison du tableau 1.",
      },
      {
        label: "Aligner les checkpoints",
        visual: { kind: "matrix", title: "RULER à 32 768 tokens · précision en %", columns: ["Une aiguille", "Plusieurs requêtes"], rows: [
          { label: "MoE · 50 000 pas", cells: ["100,0", "84,2"] },
          { label: "Engram · 41 000 pas", cells: ["99,6", "89,5"] },
          { label: "Engram · 46 000 pas", cells: ["97,6", "97,0"] },
          { label: "Engram · 50 000 pas", cells: ["99,3", "97,0"] },
        ] },
        explanation: "Ces pas désignent le préentraînement avant l’extension commune. Engram à 46 000 pas et MoE à 50 000 partent d’une perte arrondie de 1,63. Les deux lignes à 50 000 pas égalisent le nombre de pas. Sur l’épreuve à une seule aiguille, le MoE garde le score le plus élevé.",
      },
      {
        label: "Isoler l’essai sur H800",
        visual: { kind: "matrix", title: "Débits publiés sur H800 (tokens/s)", columns: ["Réseau seul", "Avec Engram en DRAM hôte"], rows: [
          { label: "Dense 4B", cells: ["9 031,62", "8 858,28"] },
          { label: "Dense 8B", cells: ["6 315,52", "6 140,02"] },
        ] },
        explanation: "Le tableau 4 emploie une autre expérience. Il ajoute au deuxième bloc une table de 100 milliards de paramètres et charge les lignes pendant le premier bloc. Les pourcentages calculés sur ces débits dépendent des deux réseaux denses, du H800 et des séquences du test. Ils ne donnent pas la latence par requête d’Engram-27B.",
      },
    ],
  },
}
