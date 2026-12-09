import type { Citation } from "../types"
import type { PaperStudy } from "./types"

const cite = (key: string, page: number, at: string): Citation => ({ id: "ACA-LNG-" + key, page, at })

export const studies: Record<string, PaperStudy> = {
  "lecture-transformer": {
    vocabulary: [
      { term: "Requête et clé", meaning: "Deux projections dont le produit scalaire donne le score d’une paire de positions.", lesson: "produit-scalaire" },
      { term: "Valeur", meaning: "Vecteur transporté de la position lue vers la position qui interroge. Le score détermine sa contribution.", lesson: "somme-ponderee" },
      { term: "Masque causal", meaning: "Contrainte sur les colonnes accessibles à chaque ligne d’attention du décodeur.", lesson: "masque-causal" },
      { term: "Connexion résiduelle", meaning: "Addition de l’entrée de la sous-couche à sa sortie, de même largeur.", lesson: "residuel" },
    ],
    mechanism: [
      {
        title: "Qui peut lire quelle position pendant la traduction ?",
        paragraphs: [
          "Prenons une traduction dont la source contient quatre tokens et la cible trois. L’encodeur lit la source entière. Le décodeur reçoit la traduction de référence décalée d’un cran vers la droite. Ses entrées sont [début, y₁, y₂] et ses cibles [y₁, y₂, y₃]. À la deuxième position, il peut donc lire « début » et y₁ pour apprendre à produire y₂.",
          "Trois matrices en résultent. L’auto-attention de l’encodeur relie les quatre positions source entre elles. L’auto-attention du décodeur exclut les entrées cible futures. L’attention croisée part de chaque état du décodeur et lit toutes les sorties de l’encodeur. La causalité concerne la traduction en cours, puisque la phrase à traduire est déjà disponible.",
        ],
        source: cite("ATTN", 5, "Vaswani et al., v7, § 3.2.3 et § 3.1, fig. 1"),
      },
      {
        title: "Comment une ligne de scores devient-elle un vecteur ?",
        paragraphs: [
          "Une tête projette les états en requêtes Q, clés K et valeurs V. Pour m requêtes et n clés, QKᵀ a m lignes et n colonnes. À la ligne i, on divise les produits scalaires par √dₖ, on ajoute −∞ aux scores interdits, puis on applique un softmax sur les colonnes. Sur chaque ligne comportant au moins une clé accessible, les poids totalisent 1. Multiplier cette matrice par V donne m vecteurs de largeur dᵥ.",
          "Le facteur √dₖ limite la dispersion des scores lorsque la dimension augmente. Si les composantes des requêtes et des clés sont indépendantes, centrées et de variance unitaire, la variance de leur produit scalaire vaut dₖ. Des écarts très grands concentreraient presque tout le poids sur une seule valeur et rendraient le softmax peu sensible à de petites variations.",
        ],
        source: cite("ATTN", 4, "v7, § 3.2.1, équation (1), note 4"),
      },
      {
        title: "Reconstruire une couche du modèle de base",
        paragraphs: [
          "À l’entrée, des sinusoïdes de position s’ajoutent aux plongements pour distinguer l’ordre des tokens. Chaque couche d’attention utilise huit jeux de projections. Chacune des huit têtes produit 64 composantes par position. Leur concaténation retrouve la largeur 512, puis une projection mélange les résultats.",
          "Une sous-couche de l’architecture publiée calcule LayerNorm(x + sous-couche(x)), en omettant ici le dropout. Après le mélange entre positions, un réseau à deux projections et une ReLU transforme chaque position séparément, de 512 à 2 048 puis à 512 composantes. Les six couches de chaque pile ont des paramètres distincts. Les lignes cible peuvent être calculées ensemble à l’entraînement avec leur masque. En génération, le token choisi devient l’entrée du pas suivant.",
        ],
        source: cite("ATTN", 5, "v7, § 3.1, § 3.2.2–3.3, équation (2), § 3.5"),
      },
    ],
    diagram: {
      file: "figures/articles/lecture-transformer.svg",
      title: "Trois cartes de lecture pour une traduction",
      alt: "Grilles par position. L’encodeur peut lire ses quatre clés, le décodeur lit un triangle de trois clés, et chaque position cible lit les quatre clés source en attention croisée.",
      caption: "Une case pleine autorise un score. Sa couleur indique l’origine des clés. Les cases barrées reçoivent −∞ avant le softmax. La grille représente les connexions possibles avant le calcul des poids.",
      regions: [
        { label: "Les quatre positions source", explanation: "Ligne s₂, colonnes s₁ à s₄. La représentation de s₂ peut intégrer ses deux voisins et la dernière position. Le softmax décide combien chaque valeur contribue.", box: [2, 18, 30, 65] },
        { label: "Le triangle cible", explanation: "La ligne 2 apprend à prédire y₂. La colonne 2 contient déjà y₁ après décalage. La colonne 3 contiendrait la réponse y₂ et doit être exclue avant normalisation.", box: [34, 18, 31, 65] },
        { label: "La passerelle cible–source", explanation: "La ligne 2 du décodeur interroge s₁ à s₄. Les clés et les valeurs sont calculées à partir de la sortie de l’encodeur. Aucune des colonnes ne contient y₂.", box: [67, 18, 31, 65] },
      ],
      source: cite("ATTN", 5, "v7, § 3.2.3, trois usages de l’attention, exemple construit"),
    },
    worked: {
      title: "Calculer la deuxième ligne de l’auto-attention cible",
      assumptions: "Exemple construit pour une tête de dimension de clé 4. Les produits scalaires avec les trois clés valent 0, 2 et 4. On suit une seule composante de V, qui vaut respectivement 2, 6 et 100.",
      steps: [
        { label: "Mettre à l’échelle", detail: "Diviser chaque score par √4 = 2 donne [0, 1, 2]. À la ligne 2, la colonne 3 est future. Les scores utilisables deviennent [0, 1, −∞]." },
        { label: "Normaliser", detail: "Les exponentielles sont [1, e, 0]. En divisant par 1 + e, on obtient les poids [0,269, 0,731, 0], arrondis au millième." },
        { label: "Mélanger les valeurs", detail: "La composante de sortie vaut (2 + 6e)/(1 + e) ≈ 4,924. Changer la dernière valeur de 100 à 1 000 laisse cette sortie identique." },
      ],
      conclusion: "Une valeur future même très grande a une contribution nulle. En attention croisée, la même position cible pourrait accorder du poids à la dernière position source.",
    },
    experiment: {
      title: "Traduction sur newstest2014",
      protocol: "Vaswani et al. comparent leurs deux modèles sur WMT 2014. Les nombres sont des points BLEU sur le test. Les deux tailles sont entraînées sur huit NVIDIA P100. Les auteurs décrivent un décodage par faisceau de largeur 4 et une pénalité de longueur α = 0,6.",
      columns: ["Modèle", "Anglais → allemand", "Anglais → français"],
      rows: [["Transformer de base", "27,3", "38,1"], ["Transformer « big »", "28,4", "41,8"]],
      interpretation: "Le tableau 2 donne des écarts de 1,1 et 3,7 points. Pour l’anglais–français, le résumé et le tableau indiquent 41,8 tandis qu’une phrase du § 6.1 indique 41,0. Les cellules ci-dessus transcrivent le tableau.",
      boundary: "La taille, la durée d’entraînement et d’autres réglages changent ensemble. Le BLEU compare les groupes de mots de la traduction aux références, en plafonnant les répétitions comptabilisées et en pénalisant les sorties trop courtes. Un gain de 1,1 point de BLEU ne signifie donc pas que 1,1 % de phrases supplémentaires sont entièrement correctes. Ces lignes ne permettent pas d’attribuer l’écart à une tête particulière ni de déduire une latence de génération.",
      source: cite("ATTN", 8, "v7 du 2 août 2023, tableau 2, § 5.2 et § 6.1"),
    },
    check: { question: "Si le masque triangulaire est correct mais que l’entrée du décodeur contient [y₁, y₂, y₃] sans décalage, où fuit la réponse ?", answer: "Sur la diagonale. À la ligne 2, l’état d’entrée contient déjà y₂, y compris via la connexion résiduelle. Avec le décalage, cette même diagonale ne donne accès qu’à y₁ pour prédire y₂." },
  },
  "lecture-bert": {
    vocabulary: [
      { term: "WordPiece", meaning: "Unité du vocabulaire. Une position sélectionnée pour la reconstruction peut correspondre à un fragment de mot.", lesson: "sous-mot" },
      { term: "MLM", meaning: "Objectif de reconstruction du token original aux positions tirées au sort.", lesson: "preentrainement" },
      { term: "NSP", meaning: "Objectif binaire de prédiction de la contiguïté de deux segments dans le corpus." },
      { term: "[CLS]", meaning: "Position initiale dont l’état final sert à la décision portant sur la paire entière.", lesson: "tokens-speciaux" },
    ],
    mechanism: [
      {
        title: "Donner deux segments à un seul encodeur",
        paragraphs: [
          "BERT reçoit [CLS], les tokens du segment A, [SEP], ceux du segment B, puis [SEP]. Un segment peut être un passage continu de plusieurs phrases. À chaque position s’additionnent trois vecteurs appris de même largeur, ceux du token, de sa position et de son segment. Le résultat garde sa largeur initiale.",
          "Dans BERT-Base, douze couches à douze têtes transforment ces vecteurs de largeur 768. Une position peut lire les tokens à sa gauche et à sa droite, y compris dans l’autre segment. [SEP] délimite les passages sans bloquer leur attention mutuelle. Un encodeur bidirectionnel qui recevrait systématiquement le token à deviner pourrait apprendre à le recopier.",
        ],
        source: cite("BERT", 5, "Devlin et al., v2, figure 2, et § 3 p. 3–4, représentations d’entrée et de sortie"),
      },
      {
        title: "Choisir les cibles avant de modifier l’entrée",
        paragraphs: [
          "Le générateur d’exemples sélectionne 15 % des positions WordPiece. Pour chacune, il conserve une étiquette contenant l’identifiant original. Dans l’entrée présentée au réseau, 80 % des positions sélectionnées reçoivent [MASK], 10 % un token aléatoire, 10 % leur token d’origine. Ces proportions portent sur la sélection. Par exemple, 15 % × 80 % = 12 % des positions éligibles reçoivent [MASK] par la règle de remplacement. Le tirage aléatoire peut aussi redonner le token original.",
          "L’état final de chaque position choisie produit des scores sur le vocabulaire. Une entropie croisée pénalise la faible probabilité de son étiquette originale. Les positions non choisies fournissent le contexte et reçoivent des gradients par attention. Remplacer seulement une partie des tokens cibles par [MASK] limite le décalage avec les tâches ultérieures où ce symbole est absent.",
        ],
        source: cite("BERT", 4, "v2, § 3.1, tâche 1, et annexe C.2"),
      },
      {
        title: "Faire une prédiction sur la paire, puis changer de tâche",
        paragraphs: [
          "Pour NSP, B suit réellement A dans environ la moitié des exemples. Dans l’autre moitié, B est tiré ailleurs dans le corpus. Une tête binaire lit la représentation de [CLS]. Le modèle optimise à la fois la reconstruction des tokens choisis et la classification de la paire. La distinction demandée par NSP porte sur la construction du corpus, même si deux passages tirés au hasard traitent du même sujet.",
          "Lors de l’ajustement supervisé, les paramètres de l’encodeur sont mis à jour avec la nouvelle tête. Sur MNLI, une tête lit [CLS] pour déterminer si une hypothèse découle du texte, le contredit ou reste indéterminée. Pour extraire une réponse sur SQuAD, deux scores par position servent à localiser son début et sa fin dans le passage. Le même préentraînement alimente donc des unités de décision différentes.",
        ],
        source: cite("BERT", 5, "v2, § 3.1–3.2, fig. 1, § 4.1–4.2"),
      },
    ],
    diagram: {
      file: "figures/articles/lecture-bert.svg",
      title: "Une entrée corrompue, deux unités de supervision",
      alt: "Une paire de segments présente le token masqué « chat ». La tête MLM lit cette position, la tête NSP lit [CLS]. Une barre répartit mille positions en 850 non choisies et 150 cibles.",
      caption: "Exemple en français avec une position par mot illustré. Les sorties proviennent de deux états du même encodeur. Le bas de la figure donne les effectifs attendus pour 1 000 positions éligibles.",
      regions: [
        { label: "Une entrée à deux segments", explanation: "Les identifiants de segment distinguent A et B. Le mot remplacé disparaît de l’entrée. Les deux segments restent disponibles comme contexte pour retrouver son identité.", box: [2, 12, 96, 27] },
        { label: "Deux états de sortie", explanation: "L’état au site [MASK] alimente la distribution sur les tokens WordPiece. L’état en [CLS] alimente les deux classes de NSP. Les deux pertes mettent à jour l’encodeur partagé.", box: [2, 39, 96, 31] },
        { label: "Le bon dénominateur", explanation: "Sur 150 positions choisies en moyenne, 120 reçoivent [MASK], 15 un tirage aléatoire et 15 conservent le token par construction. Les trois groupes contribuent à la perte MLM.", box: [2, 71, 96, 27] },
      ],
      source: cite("BERT", 4, "v2, § 3.1 p. 4, figure 1 p. 3 et figure 2 p. 5, effectifs calculés"),
    },
    worked: {
      title: "Compter les étiquettes et calculer une perte",
      assumptions: "On agrège 1 000 positions WordPiece éligibles et on applique les proportions de l’article en espérance. Pour une paire particulière, supposons un seul site MLM sélectionné et une étiquette NSP « consécutifs ».",
      steps: [
        { label: "Sélectionner", detail: "1 000 × 0,15 = 150 étiquettes MLM attendues. La procédure place [MASK] à 150 × 0,80 = 120 positions. Les 30 autres cibles se répartissent en 15 tirages aléatoires et 15 identités conservées." },
        { label: "Évaluer le mot", detail: "Si l’étiquette est « chat » et que le modèle lui attribue 0,25, la perte de ce site vaut −ln(0,25) ≈ 1,386, quelle que soit la corruption appliquée." },
        { label: "Évaluer la paire", detail: "Avec une probabilité 0,80 pour la bonne classe NSP, sa perte vaut −ln(0,80) ≈ 0,223. Dans cet exemple à un seul site, la somme des deux pertes vaut environ 1,609." },
      ],
      conclusion: "Le nombre de symboles [MASK] visibles sous-estime le nombre de cibles de reconstruction. Les étiquettes MLM et NSP se comptent respectivement par position choisie et par paire.",
    },
    experiment: {
      title: "Que perd BERT-Base lorsqu’on retire un objectif ?",
      protocol: "Devlin et al., tableau 5. Après préentraînement, les variantes sont ajustées pour chaque tâche. Résultats sur les ensembles de développement. MNLI-m et QNLI utilisent l’exactitude en %, SQuAD v1.1 le F1 de chevauchement de tokens, sur 100. Cette mesure combine la part de l’extrait prédit qui correspond à la référence et la part de la référence que l’extrait couvre. L’annexe A.2 indique 16 puces TPU pour le préentraînement de BERT-Base.",
      columns: ["Préentraînement", "MNLI-m", "QNLI", "SQuAD v1.1 F1"],
      rows: [["MLM et NSP", "84,4", "88,4", "88,5"], ["MLM sans NSP", "83,9", "84,9", "87,9"], ["Gauche → droite sans NSP", "82,1", "84,3", "77,8"]],
      interpretation: "Entre les deux premières lignes, retirer NSP coûte 3,5 points sur QNLI et 0,6 point de F1 sur SQuAD. Entre les deux dernières, l’objectif de langage et le contexte accessible changent ensemble. L’écart SQuAD atteint alors 10,1 points.",
      boundary: "Cette ablation dépend du corpus, du réglage et de BERT-Base. Les scores évaluent des tâches supervisées après ajustement. La moyenne GLUE du tableau 1 utilise d’autres ensembles et exclut WNLI.",
      source: cite("BERT", 8, "v2 du 24 mai 2019, § 5.1, tableau 5, et annexe A.2"),
    },
    check: { question: "Une position conserve son mot d’origine. Comment savoir si elle participe à la perte MLM ?", answer: "Il faut consulter la sélection et son étiquette. Certaines positions sélectionnées restent intactes par construction. Les positions non sélectionnées peuvent être identiques à l’écran et ne portent aucune cible MLM directe." },
  },
  "lecture-rag": {
    vocabulary: [
      { term: "Index dense", meaning: "Ensemble de vecteurs de passages précalculés, interrogeables par produit scalaire.", lesson: "recherche-dense" },
      { term: "Variable latente", meaning: "Ici, l’identité du passage explicatif. L’exemple d’entraînement contient la réponse, mais aucune étiquette de passage." },
      { term: "Marginaliser", meaning: "Additionner les probabilités des possibilités cachées, pondérées par leur probabilité dans le modèle." },
      { term: "Mémoire paramétrique", meaning: "Information encodée par les poids du générateur. L’index documentaire constitue son autre source de contenu.", lesson: "poids" },
    ],
    mechanism: [
      {
        title: "Former la liste de passages une fois pour la question",
        paragraphs: [
          "Le corpus est une photographie de Wikipédia de décembre 2018, découpée en environ 21 millions de passages disjoints de 100 mots. Un encodeur DPR transforme chaque passage z en vecteur d(z) à indexer. À la réception d’une question x, un second encodeur calcule q(x). Le score de recherche est le produit scalaire d(z)ᵀq(x).",
          "L’index FAISS recherche approximativement les K meilleurs scores. Un softmax sur les passages retenus les transforme en poids w_z. BART-large reçoit séparément chaque couple (question, passage). Pour chaque pas de sortie, il produit donc autant de distributions candidates sur le vocabulaire qu’il y a de passages. Toutes utilisent le préfixe de réponse déjà connu.",
        ],
        source: cite("RAG", 3, "Lewis et al., v4, § 2.2–2.3 et § 3"),
      },
      {
        title: "Où placer la somme sur les documents ?",
        paragraphs: [
          "Notons pᵢ(z) la probabilité que BART attribue au token cible yᵢ étant donnés le passage z, la question et y₁…yᵢ₋₁. RAG-Sequence donne à la réponse le score Σ_z w_z × ∏ᵢ pᵢ(z). Chaque produit suit le même passage pendant toute la réponse. On additionne ensuite les contributions des différents passages.",
          "RAG-Token calcule ∏ᵢ [Σ_z w_z pᵢ(z)]. Il mélange les distributions à chaque position, ce qui autorise des contributions dominantes différentes d’un mot à l’autre. Les poids de recherche et la liste des passages sont partagés sur toute la réponse. La marginalisation répétée demande de nouveaux scores du générateur à chaque pas, sans nouvelle requête à l’index.",
        ],
        source: cite("RAG", 3, "v4, § 2.1, formules RAG-Sequence et RAG-Token"),
      },
      {
        title: "Apprendre à chercher sans annoter le passage",
        paragraphs: [
          "L’entraînement minimise −log p(réponse | question). Dans RAG-Sequence, supposons que le retriever donne 25 % de la masse à un passage mais que celui-ci fournisse 75 % de la probabilité de la bonne réponse après le mélange. Augmenter son score de recherche diminue alors la perte, toutes choses égales par ailleurs. La réponse annotée fournit ainsi un signal indirect à la recherche. Les auteurs ajustent l’encodeur de question et BART. Garder l’encodeur documentaire fixe permet de réutiliser les vecteurs indexés pendant l’entraînement. Un passage absent du top K ne contribue pas directement à la somme.",
          "Au décodage, RAG-Token fournit une seule distribution mélangée pour prolonger chaque préfixe. Pour RAG-Sequence, les auteurs proposent des réponses candidates par passage. Le mode « thorough » recalcule la probabilité d’une candidate sous les autres passages avant la somme. Le mode rapide omet certaines contributions pour limiter le coût sur les réponses longues.",
        ],
        source: cite("RAG", 4, "v4, § 2.4–2.5, entraînement et décodage"),
      },
    ],
    diagram: {
      file: "figures/articles/lecture-rag.svg",
      title: "Deux passages, deux mots, deux ordres de calcul",
      alt: "Pour A de poids 0,6, les probabilités des deux mots sont 0,9 et 0,2. Pour B de poids 0,4, elles valent 0,3 et 0,8. Les produits par ligne puis la somme donnent 0,204. Les mélanges par colonne puis le produit donnent 0,2904.",
      caption: "Les nombres sont des probabilités construites pour la même réponse à deux tokens. Dans les deux modèles, « bleu » est évalué après « lac ».",
      regions: [
        { label: "Les deux candidats du retriever", explanation: "La recherche a déjà eu lieu. Pour cette question, les poids 0,6 et 0,4 restent fixes à tous les pas. Les valeurs associées aux mots proviennent ensuite de BART conditionné sur chaque passage.", box: [2, 14, 96, 34] },
        { label: "Un passage par réponse", explanation: "La voie A porte la réponse entière avec une contribution de 0,108. La voie B contribue 0,096. Une seule identité de passage intervient dans chaque produit.", box: [2, 48, 96, 23] },
        { label: "Un mélange par position", explanation: "Le premier mot reçoit 0,66 après marginalisation, le second 0,44. Leur produit développe aussi les termes croisés A puis B et B puis A.", box: [2, 72, 96, 26] },
      ],
      source: cite("RAG", 3, "v4, § 2.1, deux marginalisations, exemple construit"),
    },
    worked: {
      title: "Évaluer une même réponse sous les deux modèles",
      assumptions: "Deux passages A et B ont des poids de recherche de 0,6 et 0,4. On impose une réponse de deux tokens pour isoler le calcul sur « lac bleu ». Si la longueur était libre, une réponse complète inclurait aussi la probabilité de sa fin. A attribue 0,9 à « lac » puis 0,2 à « bleu » après « lac ». B donne respectivement 0,3 et 0,8.",
      steps: [
        { label: "Calculer par passage", detail: "La probabilité conditionnelle de toute la réponse vaut 0,9 × 0,2 = 0,18 avec A et 0,3 × 0,8 = 0,24 avec B. RAG-Sequence donne 0,6 × 0,18 + 0,4 × 0,24 = 0,204." },
        { label: "Calculer par mot", detail: "Pour « lac », le mélange vaut 0,6 × 0,9 + 0,4 × 0,3 = 0,66. Pour « bleu » après « lac », il vaut 0,6 × 0,2 + 0,4 × 0,8 = 0,44. RAG-Token obtient 0,66 × 0,44 = 0,2904." },
        { label: "Identifier la différence", detail: "A soutient surtout le premier mot et B surtout le second. Le produit des mélanges peut combiner ces deux soutiens. Si la réponse ne comportait qu’un seul token, les deux expressions donneraient 0,66." },
      ],
      conclusion: "Le score plus élevé de RAG-Token concerne cet exemple. Si A donne 0,9 aux deux mots et B 0,3 aux deux, RAG-Sequence vaut 0,6 × 0,9² + 0,4 × 0,3² = 0,522. RAG-Token vaut alors 0,66² = 0,4356. Le classement s’inverse.",
    },
    experiment: {
      title: "Questions ouvertes, comparaison des réponses exactes",
      protocol: "Tableau 1 de Lewis et al., pourcentage de réponses exactes sur les tests Natural Questions et WebQuestions. Une question compte pour un succès si la réponse générée correspond à une référence selon la règle de comparaison du jeu. DPR associe recherche et extraction. Pour RAG, l’annexe A indique 15 passages au test pour Token et 50 pour Sequence, avec réévaluation complète des candidats pour Sequence. Les auteurs utilisent un décodage glouton pour ces questions. L’entraînement RAG utilise huit V100 de 32 Go et un index sur CPU.",
      columns: ["Système", "Natural Questions", "WebQuestions"],
      rows: [["DPR", "41,5", "41,1"], ["RAG-Token", "44,1", "45,5"], ["RAG-Sequence", "44,5", "45,2"]],
      interpretation: "RAG-Sequence devance RAG-Token de 0,4 point sur Natural Questions. Sur WebQuestions, RAG-Token devance RAG-Sequence de 0,3 point. L’ordre dépend donc du jeu de questions.",
      boundary: "Le nombre de passages change aussi. Ces écarts ne mesurent pas isolément l’effet de la formule de marginalisation. Une réponse exacte peut provenir des poids du générateur. La métrique ne vérifie ni la citation du document ni le rappel de la recherche.",
      source: cite("RAG", 6, "v4 du 12 avril 2021, tableau 1, § 4.1 et annexes A, C"),
    },
    check: { question: "Deux lectures différentes aux deux positions de RAG-Token impliquent-elles deux appels à l’index ?", answer: "Une seule recherche suffit pour former les K candidats à partir de la question. À chaque position, BART évalue le mot sous chaque candidat. Ce sont ces probabilités conditionnelles qui changent avec le préfixe." },
  },
  "lecture-lora": {
    vocabulary: [
      { term: "Rang", meaning: "Dimension de l’espace des vecteurs de sortie d’une matrice. Une correction de rang r dispose d’au plus r directions de sortie indépendantes.", lesson: "matrice" },
      { term: "Paramètre gelé", meaning: "Poids utilisé pour calculer les sorties mais maintenu à sa valeur initiale par l’optimiseur.", lesson: "poids" },
      { term: "Facteur de rang faible", meaning: "Matrice A ou B traversée par les r coordonnées intermédiaires de la correction." },
      { term: "Fusion", meaning: "Incorporation du produit des facteurs à la matrice de départ pour obtenir une projection unique à l’inférence.", lesson: "lora" },
    ],
    mechanism: [
      {
        title: "Restreindre le changement que peut apprendre une projection",
        paragraphs: [
          "Une projection préentraînée W₀ transforme k coordonnées d’entrée en d coordonnées de sortie. L’ajustement complet peut déplacer chacun de ses d × k coefficients. Hu et al. proposent de garder W₀ fixe et d’apprendre une correction ΔW en deux facteurs. A possède r lignes et k colonnes. B possède d lignes et r colonnes. Leur produit BA a la même forme que W₀.",
          "Le calcul s’écrit h = W₀x + (α/r)B(Ax). A extrait r coordonnées de l’entrée. B combine ses r colonnes avec ces coordonnées. Toutes les corrections de sortie se trouvent ainsi dans l’espace engendré par les colonnes de B. C’est la mise à jour qui est contrainte. La matrice adaptée W₀ + ΔW peut garder un rang élevé.",
        ],
        source: cite("LORA", 4, "Hu et al., v2, § 4.1, équation (3) et facteur α/r"),
      },
      {
        title: "Pourquoi initialiser un seul facteur à zéro ?",
        paragraphs: [
          "L’article tire A dans une loi gaussienne et initialise B à zéro. La correction est donc nulle au départ et la première sortie reproduit celle du modèle préentraîné. Dès la première rétropropagation, le gradient de B peut être non nul car Ax existe déjà. Celui de A passe par Bᵀ et vaut alors zéro. Dès que B bouge, A peut à son tour recevoir un signal.",
          "Pour une projection sans biais, l’optimiseur suit r(k + d) coefficients au lieu de dk. Diminuer r réduit le nombre de gradients et d’états d’optimiseur à stocker pour l’adaptation. Les poids gelés et les activations nécessaires à la rétropropagation continuent d’occuper de la mémoire. L’emplacement des corrections, par exemple sur les requêtes ou les valeurs de l’attention, constitue un second choix de capacité.",
        ],
        source: cite("LORA", 4, "v2, § 4.1–4.2, initialisation et placement, § 7.1"),
      },
      {
        title: "Passer d’une adaptation entraînée à une projection utilisable",
        paragraphs: [
          "Pour une tâche fixée, la distributivité donne (W₀ + (α/r)BA)x. On peut calculer cette matrice une fois, puis utiliser le même type de multiplication dense que pour W₀. Cette égalité est algébrique. La précision des poids et l’arrondi de la fusion peuvent influer sur les valeurs calculées.",
          "Des fichiers de facteurs distincts permettent de conserver plusieurs adaptations d’une base commune. Une matrice déjà fusionnée correspond à une adaptation précise. Des requêtes portant simultanément sur plusieurs adaptations demandent d’autres poids effectifs ou l’application des facteurs séparés. Les économies de stockage par tâche ne donnent donc pas directement le débit d’un service multi-adaptateurs.",
        ],
        source: cite("LORA", 5, "v2, § 4.1–4.2, fusion et limites du traitement par lot"),
      },
    ],
    diagram: {
      file: "figures/articles/lecture-lora.svg",
      title: "Voir la contrainte de rang dans la matrice de correction",
      alt: "Le produit de la colonne B de valeurs 2 et 1 par la ligne A de valeurs 1, −1 et 0 forme deux lignes proportionnelles. Appliquée à x = (3,1,2), la correction vaut (4,2) et s’ajoute à la sortie de base (3,1).",
      caption: "Exemple original à trois entrées et deux sorties. Le facteur α/r vaut 1. Les deux lignes de la correction sont proportionnelles et sa sortie reste sur la droite engendrée par B.",
      regions: [
        { label: "Le produit extérieur", explanation: "Avec r = 1, A est une ligne et B une colonne. La première ligne de BA vaut 2A et la seconde vaut A. Un unique facteur de rang explique cette proportionnalité.", box: [2, 14, 96, 37] },
        { label: "La seule direction possible", explanation: "Pour toute entrée x, la sortie de la branche apprise s’écrit s × (2,1) avec s = Ax. Le graphe représente cette relation et place (4,2) sur la droite.", box: [2, 52, 48, 45] },
        { label: "La somme de sorties", explanation: "Pour l’entrée choisie, W₀ fournit (3,1). La correction fournit (4,2). La projection adaptée fournit (7,3), calculable aussi par une multiplication avec les poids fusionnés.", box: [52, 52, 46, 45] },
      ],
      source: cite("LORA", 4, "v2, § 4.1, équation (3), exemple construit"),
    },
    worked: {
      title: "Calculer une adaptation de rang un, puis la dimensionner",
      assumptions: "Prenons x = (3, 1, 2), r = α = 1, A = [1, −1, 0] et B = (2, 1) en colonne. W₀ conserve simplement les deux premières coordonnées.",
      steps: [
        { label: "Suivre les deux branches", detail: "W₀x = (3, 1). Le scalaire Ax = 3 − 1 = 2. B(Ax) = (4, 2), ce qui donne h = (7, 3)." },
        { label: "Vérifier la fusion", detail: "BA a pour lignes [2, −2, 0] et [1, −1, 0]. W₀ + BA a pour lignes [3, −2, 0] et [1, 0, 0]. Appliquées à x, elles donnent 3 × 3 − 2 × 1 = 7 et 1 × 3 = 3." },
        { label: "Compter sur une grande projection", detail: "Pour k = d = 4 096 et r = 8, les facteurs totalisent 8 × (4 096 + 4 096) = 65 536 coefficients entraînables. W₀ en garde 16 777 216. Le rapport est 1/256, soit environ 0,39 % de la taille de cette matrice." },
      ],
      conclusion: "Le rapport concerne une projection ciblée. Le total pour le modèle dépend du nombre de couches et des matrices auxquelles on ajoute ces facteurs.",
    },
    experiment: {
      title: "Adapter GPT-3 175B sur deux validations",
      protocol: "Hu et al., tableau 4. WikiSQL mesure la proportion de requêtes dont la forme logique prédite correspond à la référence. MNLI-m mesure l’exactitude sur la validation MultiNLI de genres appariés. Les expériences utilisent des NVIDIA Tesla V100. Les auteurs règlent le taux d’apprentissage par méthode et par jeu.",
      columns: ["Méthode", "Paramètres entraînables", "WikiSQL (%)", "MNLI-m (%)"],
      rows: [["Ajustement complet", "175 255,8 M", "73,8", "89,5"], ["LoRA", "4,7 M", "73,4", "91,7"], ["LoRA", "37,7 M", "74,0", "91,6"]],
      interpretation: "Au budget de 4,7 millions, LoRA obtient 2,2 points de plus sur MNLI-m et 0,4 point de moins sur WikiSQL que l’ajustement complet. Sur WikiSQL, l’écart est inférieur à la fluctuation d’environ ±0,5 point indiquée par les auteurs.",
      boundary: "Le tableau 15 détaille les placements. À 4,7 M, V seule au rang 2 donne 73,4 et 91,7. À 37,7 M, Q et V au rang 8 donnent 73,8 et 91,6, tandis que Q, K, V et O au rang 4 donnent 74,0 et 91,7. Aucune de ces deux lignes détaillées ne donne exactement la paire 74,0 et 91,6 du tableau 4. Celui-ci agrège par budget et ne suffit pas à identifier un placement unique.",
      source: cite("LORA", 8, "v2 du 16 octobre 2021, § 5.5, tableau 4, § 5, annexe D.4 et tableau 15 p. 23"),
    },
    check: { question: "Si A et B étaient tous deux initialisés à zéro, lequel recevrait un gradient utile au premier pas ?", answer: "Aucun des deux pour cette branche. Le gradient de B dépend de Ax, nul, et celui de A passe par Bᵀ, nul aussi. Une initialisation aléatoire de A conserve une correction initiale nulle tout en permettant à B d’apprendre." },
  },
  "lecture-mtp": {
    demo: "mtp-cibles",
    vocabulary: [
      { term: "Horizon i", meaning: "Décalage entre la dernière position d’entrée t et la cible d’entraînement xₜ₊ᵢ.", lesson: "mtp" },
      { term: "Tronc partagé", meaning: "Pile causale dont les états alimentent toutes les têtes et reçoivent leurs gradients." },
      { term: "Projection de sortie partagée", meaning: "Matrice commune qui transforme la sortie de chaque tête en scores sur le même vocabulaire.", lesson: "logits" },
      { term: "Pass@k", meaning: "Probabilité estimée qu’au moins une solution parmi k générations réussisse les tests d’un problème." },
    ],
    mechanism: [
      {
        title: "Décaler les étiquettes, conserver le même préfixe",
        paragraphs: [
          "Le modèle autorégressif classique lit x₁…xₜ et apprend la cible xₜ₊₁. Gloeckle et al. conservent cette cible et ajoutent plusieurs futurs du même texte. Si le tronc a lu « si x », trois têtes peuvent apprendre respectivement « < », « 3 » et « : ». La tête à l’horizon trois reçoit exactement le contexte disponible à la première. Les tokens intermédiaires sont connus du calcul de la perte comme étiquettes.",
          "Le tronc causal partagé produit les états z. Chaque tête applique sa propre couche Transformer aux états du préfixe. Une même projection de sortie U et un softmax transforment le résultat de chaque tête en distribution sur le vocabulaire. À la position t, la perte est la somme sur i de −log pᵢ(xₜ₊ᵢ | x₁…xₜ). Chaque terme pousse les états communs à porter des indices utiles à son horizon.",
        ],
        source: cite("MTP", 2, "Gloeckle et al., v1, § 2, équations (1)–(2) et factorisation, figure 1"),
      },
      {
        title: "Calculer tous les gradients sans garder tous les logits",
        paragraphs: [
          "Le vocabulaire peut être beaucoup plus large que les états du tronc. Matérialiser n vecteurs de logits par position, puis leurs gradients, augmente le pic mémoire. L’article conserve le résultat du tronc et parcourt les têtes l’une après l’autre. Pour chaque tête, il calcule la perte, rétropropage jusqu’à l’interface avec le tronc, additionne le gradient à cette interface puis libère les logits temporaires.",
          "Une fois les contributions réunies, la rétropropagation continue dans le tronc. Les projections de sortie communes reçoivent aussi les gradients de toutes les têtes. À budget de paramètres comparable, les auteurs retirent n − 1 couches du tronc lorsqu’ils ajoutent n − 1 couches de tête. L’étude compare donc à la fois un objectif enrichi et une répartition différente des couches.",
        ],
        source: cite("MTP", 3, "v1, figure 2, § 2 et début du § 3"),
      },
      {
        title: "Distinguer le signal d’apprentissage du décodage",
        paragraphs: [
          "Après l’entraînement, utiliser uniquement la tête de prochain token donne une génération autorégressive ordinaire. Chaque nouveau token est choisi avec le préfixe réellement produit. Les autres têtes ont déjà influencé les représentations par leurs pertes, même si on ne les exécute plus.",
          "Un second usage, facultatif, consiste à proposer un bloc et à le vérifier. Les propositions lointaines ignorent encore le choix effectif des tokens intermédiaires. Dans le décodage glouton étudié, la tête de prochain token vérifie les candidats sur leurs préfixes prolongés. On conserve le plus long préfixe de propositions concordantes. Dès la première divergence, la suite proposée doit être recalculée. La vitesse dépend entre autres du nombre de propositions acceptées et du coût de la vérification.",
        ],
        source: cite("MTP", 3, "v1, § 2, inférence, § 3.2 et annexe A, tableau S2"),
      },
    ],
    diagram: {
      file: "figures/articles/lecture-mtp.svg",
      title: "Un préfixe observé, trois distances de prédiction",
      alt: "Dans le corpus illustratif « si x < 3 : », les trois têtes lisent les états du préfixe « si x ». Elles visent les positions +1, +2 et +3. Un encart montre la validation facultative d’un bloc proposé.",
      caption: "À gauche de la frontière, le tronc a lu les tokens du préfixe. À droite, les trois positions donnent les étiquettes de la perte. L’exemple du bas montre une décision de génération distincte.",
      regions: [
        { label: "La frontière du contexte", explanation: "Dans cette ligne d’entraînement, t se trouve sur « x ». Les états du tronc n’incluent ni « < » ni les tokens suivants. Le corpus entier fournit les étiquettes décalées.", box: [2, 12, 96, 27] },
        { label: "Trois distributions distinctes", explanation: "Les trois têtes ont leurs paramètres propres et la même projection sur le vocabulaire. Elles évaluent les trois bonnes réponses à partir du même préfixe. La somme de leurs gradients entraîne le tronc.", box: [2, 39, 96, 33] },
        { label: "Vérification gloutonne facultative", explanation: "Si la troisième proposition est « ) » et que la tête principale préfère « : » après « si x < 3 », la proposition divergente est rejetée. Les propositions à droite d’une divergence ne peuvent plus être validées sur ce préfixe.", box: [2, 73, 96, 25] },
      ],
      source: cite("MTP", 2, "v1, § 2 p. 2, figure 1 p. 1 et § 3.2 p. 3–4, trace construite"),
    },
    worked: {
      title: "Calculer la contribution d’une position à la perte",
      assumptions: "Dans l’exemple pédagogique, chaque symbole est un token. Pour le préfixe « si x », les probabilités attribuées aux trois cibles correctes « < », « 3 », « : » sont respectivement 0,8, 0,5 et 0,25.",
      steps: [
        { label: "Aligner les cibles", detail: "La tête 1 lit le préfixe et vise « < ». La tête 2 lit le même préfixe et vise « 3 », sans avoir consommé « < ». La tête 3 vise « : » sans avoir reçu « < 3 »." },
        { label: "Additionner les contributions", detail: "En logarithmes naturels, −ln(0,8) ≈ 0,223, −ln(0,5) ≈ 0,693 et −ln(0,25) ≈ 1,386. La somme exacte est −ln(0,8 × 0,5 × 0,25) = −ln(0,1) ≈ 2,303." },
        { label: "Changer un seul horizon", detail: "Si la probabilité de « : » monte à 0,5 et que les autres restent fixes, la perte descend à −ln(0,2) ≈ 1,609. Le gain est ln(2) ≈ 0,693, même si la distribution du prochain token n’a pas changé dans cet exemple." },
      ],
      conclusion: "Le produit des trois probabilités représente la factorisation utilisée dans cet objectif auxiliaire. Pour connaître la probabilité que le décodeur ordinaire génère cette suite, il faudrait réévaluer la première tête après chaque nouveau token.",
    },
    experiment: {
      title: "Quatre horizons changent-ils la réussite au premier essai ?",
      protocol: "Tableau 1 de Gloeckle et al. Modèles de code de 7 milliards de paramètres, entraînés depuis zéro sur 200 milliards de tokens, vocabulaire de 32 000 tokens. Pour le pass@1, on compte les solutions qui passent tous les tests parmi 200 générations par problème, puis on moyenne la proportion sur les problèmes. Par exemple, 30 solutions valides pour un problème donnent 15 % pour celui-ci. Les températures sont choisies d’après les scores de test pour chaque combinaison. L’étude indique des GPU A100 80 Go et H100 sans attribuer un type à chaque ligne.",
      columns: ["Horizons", "MBPP", "HumanEval", "APPS/Intro"],
      rows: [["1", "30,0", "22,8", "2,8"], ["2", "30,3", "22,2", "2,1"], ["4", "33,8", "24,0", "1,6"], ["6", "31,9", "20,6", "3,5"], ["8", "30,7", "20,0", "3,5"]],
      interpretation: "Passer de un à quatre horizons ajoute 3,8 points sur MBPP et 1,2 sur HumanEval, avec une baisse de 1,2 point sur APPS/Intro. Sur APPS/Intro, six et huit horizons arrivent à égalité à 3,5 %. Leurs scores HumanEval sont tous deux inférieurs à celui du modèle à un horizon.",
      boundary: "Le choix de température sur le test favorise chaque configuration. Ce tableau mesure la réussite du code généré. L’accélération de décodage fait l’objet d’une autre expérience, avec lots, longueurs, têtes utilisées et matériel propres au protocole.",
      source: cite("MTP", 4, "v1 du 30 avril 2024, tableau 1, § 3.4, tableau S12 et § Empreinte carbone"),
    },
    check: { question: "Pourquoi les trois meilleurs tokens des trois têtes peuvent-ils former une suite incohérente ?", answer: "Chaque tête choisit son meilleur token en conditionnant sur le même préfixe. La deuxième n’a pas reçu le token effectivement proposé par la première. La vérification réintroduit cette dépendance avant d’accepter la suite." },
  },
}
