import type { PaperStudy } from "./types"

const spec = (at: string, page: number) => ({ id: "AC-SPEC-DECODE", at, page })
const eagle = (at: string, page: number) => ({ id: "AC-EAGLE", at, page })
const dflash = (at: string, page: number) => ({ id: "AC-DFLASH", at, page })
const dspark = (at: string, page: number) => ({ id: "AC-DSPARK", at, page })

export const studies: Record<string, PaperStudy> = {
  "article-speculative-decoding": {
    vocabulary: [
      { term: "Loi conditionnelle", meaning: "Probabilités des tokens suivants pour un préfixe et une règle d’échantillonnage donnés." },
      { term: "Recouvrement", meaning: "Somme, sur le vocabulaire, de la masse commune aux deux lois. Elle donne la probabilité d’accepter une proposition à ce préfixe.", lesson: "acceptation-speculative" },
      { term: "Loi résiduelle", meaning: "Distribution des corrections au premier rejet, construite à partir du déficit du brouillon pour chaque token.", lesson: "verification-speculative" },
    ],
    mechanism: [
      {
        title: "Calculer les suites possibles d’un même préfixe",
        paragraphs: ["À partir du texte confirmé, le petit modèle tire successivement γ tokens. À chaque rang i, il conserve sa distribution qᵢ sachant les propositions précédentes. La cible reçoit le préfixe suivi de toute la chaîne. Son masque causal permet de lire en parallèle les γ distributions pᵢ conditionnées sur les mêmes préfixes que les qᵢ, plus celle du préfixe prolongé des γ candidats. Les états du préfixe peuvent être réutilisés."],
        source: spec("v2, §2.1–2.3 et algorithme 1", 3),
      },
      {
        title: "Répartir la masse entre acceptation et correction",
        paragraphs: ["Pour un token x tiré sous q, on l’accepte avec probabilité min(1, p(x)/q(x)). La masse de sortie déjà attribuée à x vaut donc min(p(x), q(x)). Au premier rejet, on retire cette masse déjà attribuée de p, puis on normalise le reste. Pour chaque x, la somme de la masse acceptée et de la masse corrigée restitue exactement p(x). Ce calcul vaut à chaque préfixe, y compris si certaines probabilités sont nulles.", "Le rejet invalide les candidats suivants car leurs lois avaient pour condition le token rejeté. On émet la correction et on recommence. Si toute la chaîne passe, un dernier tirage dans la distribution de la cible après le dernier candidat fournit le token supplémentaire du tour."],
        source: spec("v2, §2.3, algorithme 1 et démonstration de l’annexe A.1", 11),
      },
      {
        title: "Choisir combien de propositions payer",
        paragraphs: ["Sous l’hypothèse simplificatrice de taux d’acceptation indépendants et de moyenne α, le tour produit en moyenne 1 + α + … + α^γ tokens. Chaque terme correspond à la probabilité d’atteindre un rang supplémentaire. Si un pas du brouillon coûte c fois un pas cible et si la vérification parallèle dure un pas cible, le facteur de vitesse prévu est cette somme divisée par 1 + γc. Allonger la chaîne ajoute un coût certain pour un bénéfice qui diminue à chaque rang. Une vérification devenue coûteuse en calcul ou des taux fortement corrélés limitent cette approximation."],
        source: spec("v2, §3.1, équation 1, §3.3–3.5 et annexe A.3", 4),
      },
    ],
    diagram: {
      file: "figures/articles/article-speculative-decoding.svg", title: "Suivre 100 unités de probabilité",
      alt: "Pour A, B et C, trois paires de barres comparent brouillon et cible. Vingt unités du brouillon excèdent la cible sur A. Elles se répartissent en quinze unités sur B et cinq sur C après rejet.",
      caption: "Chaque unité représente un centième de probabilité à préfixe fixé. Exemple construit à partir du test de rejet de Leviathan, Kalman et Matias.",
      regions: [
        { label: "Excédent sur A", box: [3, 22, 31, 45], explanation: "Sur 60 unités proposées comme A, 40 peuvent être émises immédiatement. Les 20 autres déclenchent un tirage de correction." },
        { label: "Déficits sur B et C", box: [34, 22, 63, 45], explanation: "Le brouillon fournit 25 unités pour B et 15 pour C. Les cibles de 40 et 20 laissent respectivement 15 et 5 unités à compléter." },
        { label: "Conditionner sur le rejet", box: [3, 75, 94, 21], explanation: "Le rejet a une masse totale de 20. Sur cette seule branche, les choix B et C ont donc des probabilités 15/20 et 5/20." },
      ],
      source: spec("v2, §2.3, algorithme 1 et annexe A.1", 3),
    },
    worked: {
      title: "Reconstruire la loi de la cible",
      assumptions: "Exemple calculé sur trois tokens. Dans l’ordre A, B, C, q = (0,60 ; 0,25 ; 0,15) et p = (0,40 ; 0,40 ; 0,20).",
      steps: [
        { label: "Tester la proposition", detail: "Si le brouillon propose A, la probabilité d’accepter est 0,40/0,60 = 2/3. Un uniforme de 0,80 entraîne son rejet. B et C, eux, passent toujours le test." },
        { label: "Tirer une correction", detail: "La partie positive de p − q est (0 ; 0,15 ; 0,05). En divisant par 0,20, on obtient (0 ; 0,75 ; 0,25). Un second uniforme de 0,60 choisit B si les catégories sont parcourues dans l’ordre indiqué." },
        { label: "Vérifier sur tous les tirages", detail: "P(sortie B) = 0,25 + 0,20 × 0,75 = 0,40. De même, A reçoit 0,60 × 2/3 = 0,40 et C reçoit 0,15 + 0,20 × 0,25 = 0,20." },
      ],
      conclusion: "Une correction tirée directement sous p remettrait de la masse sur A, dont les 0,40 sont déjà entièrement attribués. La soustraction dans la loi résiduelle évite ce double comptage.",
    },
    experiment: {
      title: "Un brouillon plus fidèle peut ralentir la traduction",
      protocol: "Leviathan et al., traduction WMT anglais–allemand, cible T5-XXL 11B, T5X, lot unitaire sur un TPU v4. Décodage glouton, sept propositions par tour. Le facteur compare les temps écoulés avec et sans spéculation.",
      columns: ["Brouillon", "Acceptation α", "Facteur de vitesse"], rows: [["T5-small (77 M)", "0,75", "3,4×"], ["T5-base (250 M)", "0,80", "2,8×"], ["T5-large (800 M)", "0,82", "1,7×"]],
      interpretation: "De small à large, l’acceptation augmente de sept points tandis que le facteur de vitesse est divisé par deux. Les traces de profilage de l’annexe A.3 estiment c à 0,02 et 0,11 respectivement.",
      boundary: "Ce compromis dépend du temps de proposition, du matériel, de la tâche et du lot. La démonstration d’exactitude ne fixe aucune valeur au gain temporel.",
      source: spec("v2, §4.1 tableau 2, trois premières lignes, et annexe A.3 tableau 4", 6),
    },
    check: { question: "Si p = q au préfixe courant, comment traiter la division par la somme des résidus, égale à zéro ?", answer: "Chaque proposition passe avec probabilité un. Le code calcule et normalise le résidu uniquement après un rejet, branche ici inaccessible." },
    demo: "probabilite-spec",
  },
  "article-eagle": {
    vocabulary: [
      { term: "Représentation fᵢ", meaning: "Vecteur caché à la position i, immédiatement avant la projection de la cible sur le vocabulaire.", lesson: "eagle" },
      { term: "Token décalé", meaning: "Token tᵢ₊₁ déjà choisi à partir de fᵢ et fourni au brouillon pour extrapoler fᵢ₊₁." },
      { term: "Attention en arbre", meaning: "Chaque nœud voit le préfixe commun et son propre chemin depuis la racine.", lesson: "verification-speculative" },
    ],
    mechanism: [
      {
        title: "Quel futur état faut-il extrapoler ?",
        paragraphs: ["La tête de sortie transforme fᵢ en probabilités du prochain token. Un même vecteur peut conduire à plusieurs tirages. Si « un » et « une » sont possibles, l’état suivant de la cible dépend du mot choisi. Un régresseur qui ne voit que fᵢ doit concilier ces futurs distincts. EAGLE lui donne aussi tᵢ₊₁, déjà tiré. Ce décalage d’un rang précise la branche dont le brouillon doit prédire la représentation."],
        source: eagle("v3, figures 3, 5 et §3.1", 2),
      },
      {
        title: "De l’état prédit au candidat suivant",
        paragraphs: ["Pour un lot b, une longueur s et une largeur cachée d, les états ont la forme [b, s, d]. Les embeddings des tokens avancés ont la même forme. Leur concaténation donne [b, s, 2d], qu’une projection ramène à d. Une couche de décodeur produit l’état prédit. La tête de sortie partagée avec la cible en déduit des logits sur le vocabulaire. Le brouillon réinjecte ensuite sa propre prédiction avec le token tiré.", "La tête auxiliaire apprend à rapprocher le vecteur prédit du vecteur cible par une perte Smooth L1. Une seconde perte compare les distributions de tokens issues de ces deux vecteurs. Elle pénalise une erreur de représentation qui change le choix des mots. Les auteurs ajoutent du bruit aux états d’entraînement pour exposer le brouillon à des entrées imparfaites, comme celles qu’il produit en génération."],
        source: eagle("v3, §3.1–3.2, figure 6", 4),
      },
      {
        title: "Vérifier plusieurs branches en respectant leur historique",
        paragraphs: ["À profondeur égale, le brouillon peut proposer des enfants de plusieurs parents en parallèle. Pour la cible, on range tous les nœuds en une séquence de calcul et on masque les branches incompatibles. Les logits en un nœud évaluent ses enfants. Un frère placé avant le nœud dans le tenseur doit rester invisible. Sinon la cible conditionnerait sa réponse sur du texte absent du chemin.", "En échantillonnage, l’algorithme de l’annexe A.2 teste successivement les enfants d’un même parent. Un rejet met à jour la distribution résiduelle avant le test suivant. Si tous échouent, la correction est tirée dans le résidu final. Les états cibles du chemin retenu alimentent le prochain tour. Élargir l’arbre augmente les chances de couvrir un bon chemin, mais mobilise davantage de positions en vérification."],
        source: eagle("v3, §3.3, §4.3.1 et annexe A.2", 5),
      },
    ],
    diagram: {
      file: "figures/articles/article-eagle.svg", title: "Lire un arbre comme un masque d’attention",
      alt: "Deux chemins A–B–D et A–C–E partagent A. Dans la matrice des visibilités, E lit A, C et E et ne lit ni B ni D. Le chemin A–C–E est retenu.",
      caption: "Arbre miniature construit pour relier chaque arête à une ligne du masque. Les cinq positions évaluées partagent aussi le préfixe antérieur à A.",
      regions: [
        { label: "Deux futurs pour A", box: [3, 22, 44, 55], explanation: "A est déjà acquis. Le brouillon lui donne deux enfants, puis un descendant à chaque enfant. Les scores calculés à B ont pour historique A, B." },
        { label: "Masque du chemin", box: [51, 22, 46, 57], explanation: "Lire une ligne horizontalement. D dispose de A, B et D. E dispose de A, C et E. Les colonnes visibles ne sont donc pas nécessairement contiguës dans le tenseur." },
        { label: "Parcours retenu", box: [3, 81, 94, 15], explanation: "Dans l’exemple glouton, la cible désigne C au nœud A puis E au nœud C. À la feuille E, ses logits fournissent directement le token F." },
      ],
      source: eagle("v3, §3.1 figure 6, §3.3 et annexe A.1", 4),
    },
    worked: {
      title: "Vérifier quatre candidats dans un seul passage cible",
      assumptions: "Exemple construit en décodage glouton. Le préfixe se termine par A. L’arbre propose les deux suites B–D et C–E.",
      steps: [
        { label: "Choisir l’enfant de A", detail: "La ligne de A donne p(B) = 0,35 et p(C) = 0,65. Le maximum est C. Toute la branche B–D sort du parcours, même si p(D | A,B) = 0,80." },
        { label: "Changer de ligne", detail: "La distribution en C, calculée avec A et C visibles, place E en tête à 0,72. On valide E. Le score de D en B concernait un autre historique et n’entre pas dans cette comparaison." },
        { label: "Sortir de l’arbre", detail: "Le maximum de la distribution en E est F. Le tour ajoute C, E et F au préfixe, soit deux candidats acceptés et un token directement fourni par la cible." },
      ],
      conclusion: "Une cible peut calculer toutes les distributions avant de connaître le parcours final car chaque ligne a son propre historique causal. Seuls les choix effectués sur le parcours prolongent la sortie.",
    },
    experiment: {
      title: "Combien de tokens gagne le passage de la chaîne à l’arbre ?",
      protocol: "Ablation de Li et al. sur MT-Bench à température nulle. Pour chaque cible Vicuna, la référence est le brouillon EAGLE en chaîne. τ est la longueur moyenne d’acceptation par passage cible. Le tableau 5 ne précise pas le GPU de cette ablation.",
      columns: ["Cible", "τ chaîne", "τ arbre"], rows: [["Vicuna 7B", "3,20", "3,94"], ["Vicuna 13B", "3,23", "3,98"], ["Vicuna 33B", "2,97", "3,68"]],
      interpretation: "Avec Vicuna 7B, la différence vaut 0,74 token par passage. Le tableau isole l’effet de la structure. Le gain temporel fait l’objet d’une mesure distincte en figure 7.",
      boundary: "Ces données portent sur l’EAGLE initial. Pour étudier l’effet du décalage des tokens à architecture fixée, la comparaison appropriée est celle des entrées du brouillon en figure 8.",
      source: eagle("v3, §4, §4.3.1 tableau 5 et figure 7, §4.3.2 figure 8", 7),
    },
    check: { question: "Pourquoi un masque simplement triangulaire sur l’ordre A, B, C, D, E fausserait-il la vérification ?", answer: "La ligne de C verrait B et celle de E verrait D. Ces tokens appartiennent à une autre branche. Les logits calculés pour le chemin A–C–E différeraient de ceux de la cible exécutée sur ce chemin seul." },
    demo: "arbre-draft",
  },
  "article-dflash": {
    vocabulary: [
      { term: "Ancre", meaning: "Premier token du bloc, déjà choisi par la cible. Sa valeur est connue quand commence la proposition parallèle.", lesson: "dflash" },
      { term: "Injection KV", meaning: "Projection des représentations du préfixe en clés et valeurs spécifiques à chacune des couches du brouillon.", lesson: "cache-kv" },
      { term: "Masque de prédiction", meaning: "Embedding qui indique un token à prédire. Plusieurs de ces positions interagissent dans un même bloc." },
    ],
    mechanism: [
      {
        title: "Donner au brouillon le contexte interne de la cible",
        paragraphs: ["Lors du traitement du préfixe, la cible produit son prochain token et des représentations intermédiaires des positions déjà lues. Pour la configuration Qwen3 étudiée, les auteurs prélèvent cinq couches. À chaque position on concatène leurs vecteurs, puis on applique une projection et une normalisation RMS. Cette opération fusionne les profondeurs en un seul vecteur par position. Elle conserve l’ordre et la longueur du préfixe.", "Dans chaque couche i du petit modèle, les positions de brouillon fournissent les requêtes Qᵢ. Les clés et les valeurs proviennent à la fois du contexte fusionné et des positions du bloc, projetés avec les poids K et V de cette couche. Les clés et valeurs du contexte peuvent être gardées en cache. Les positions anciennes restent consultables à chaque profondeur, sans devoir traverser de nouveau le réseau du brouillon."],
        source: dflash("v2, §4.1 figure 2 et annexe A.3, projections Qᵢ, Kᵢ, Vᵢ", 12),
      },
      {
        title: "Prédire les positions masquées en un seul passage",
        paragraphs: ["Le premier emplacement reçoit l’ancre, les autres un embedding de masque. L’attention entre positions du bloc est bidirectionnelle. Chaque emplacement voit donc où se trouvent les autres masques et peut exploiter leurs représentations, mais les identités des tokens qui y seront tirés sont encore inconnues. La tête de sortie projette simultanément les états des masques sur le vocabulaire. Dans la convention de DFlash, un bloc de taille 16 fournit ainsi 15 propositions en un passage."],
        source: dflash("v2, §4.1–4.2, figure 4 et construction des blocs masqués", 5),
      },
      {
        title: "Aligner l’entraînement sur le rang du premier rejet",
        paragraphs: ["Les auteurs tirent des ancres dans les réponses et masquent tous les emplacements suivants du bloc. Plusieurs blocs peuvent être entraînés ensemble. Le masque d’attention autorise les échanges à l’intérieur de chacun et l’accès au contexte cible qui le précède. Il interdit les échanges entre blocs, où un token propre pourrait divulguer la réponse d’un autre bloc. L’entropie croisée reçoit un poids décroissant exp(−(k−1)/γ) au rang k. Une erreur précoce prive le tour de tous les rangs ultérieurs.", "En génération, la cible vérifie de gauche à droite les choix que le brouillon a produits en parallèle. Le coût d’allonger le bloc dépend du calcul supplémentaire pour le proposer et le vérifier. Son bénéfice dépend de la fréquence à laquelle on atteint réellement les derniers rangs."],
        source: dflash("v2, §3.1–3.2, §4.2, figure 4 et équation 4", 5),
      },
    ],
    diagram: {
      file: "figures/articles/article-dflash.svg", title: "Quelles positions fournissent Q, K et V ?",
      alt: "Trois positions de contexte alimentent les clés et valeurs d’une couche de brouillon. Quatre requêtes du bloc, une ancre et trois masques, voient ces trois positions et les quatre positions du bloc. Les trois masques fournissent trois distributions.",
      caption: "Coupe d’une couche pour trois positions de contexte et un bloc de quatre. La cible a déjà choisi l’ancre. Le calcul se répète avec les projections propres à chaque couche de brouillon.",
      regions: [
        { label: "Fusion du contexte", box: [3, 22, 32, 48], explanation: "Pour chacun des trois tokens anciens, cinq vecteurs de couches cibles sont concaténés puis projetés en un seul. Ce contexte devient trois colonnes supplémentaires de clés et de valeurs." },
        { label: "Matrice 4 × 7", box: [41, 22, 55, 48], explanation: "Les quatre lignes sont les requêtes issues du bloc. Chaque ligne lit les trois colonnes de contexte et les quatre du bloc. Les positions de contexte ne produisent aucune requête dans cette opération." },
        { label: "Sorties des masques", box: [3, 73, 94, 23], explanation: "Une position d’entrée est déjà connue. Les trois autres produisent trois lignes de logits en parallèle. À la vérification, la ligne après le premier rejet cesse d’être exploitable." },
      ],
      source: dflash("v2, §4.1 figure 2, §4.2 figure 4 et annexe A.3", 4),
    },
    worked: {
      title: "D’une matrice 4 × 7 au prochain token confirmé",
      assumptions: "Exemple construit, un seul élément du lot, une tête visualisée et décodage glouton. Trois tokens de contexte sont suivis de l’ancre « boit ». Chaque mot de l’exemple représente un seul token.",
      steps: [
        { label: "Compter les états", detail: "Chaque couche dispose de quatre requêtes, une pour « boit » et trois pour les masques. Elle lit 3 + 4 = 7 clés et autant de valeurs. Il y a donc 4 × 7 = 28 scores d’attention avant le mélange des valeurs." },
        { label: "Proposer le bloc", detail: "Les trois lignes de sortie correspondant aux masques donnent par exemple « du », « café », « noir ». Le calcul de la troisième distribution n’a pas reçu le mot « café » échantillonné au deuxième emplacement." },
        { label: "Tester les préfixes", detail: "Supposons que la cible choisisse « du » après « boit » et « thé » après « boit du ». On conserve « du » et on émet « thé ». Les logits calculés après « boit du café » ne peuvent plus servir. « thé » est la nouvelle ancre." },
      ],
      conclusion: "Le passage parallèle a fourni trois propositions. Le tour a ajouté deux tokens, dont un seul issu du brouillon. Les 28 scores décrivent le calcul d’une tête dans une couche, sans renseigner sa durée.",
    },
    experiment: {
      title: "À bloc identique, la tâche change la longueur acceptée",
      protocol: "Chen et al., Qwen3-8B, backend Transformers sur NVIDIA H200, raisonnement désactivé, température 0, plafond de 2 048 tokens générés. Brouillon DFlash à cinq couches, bloc de 16. τ inclut le token fourni par la cible. Le temps de décodage de référence est celui de la cible autorégressive seule.",
      columns: ["Jeu de données", "Longueur moyenne τ", "Facteur de vitesse"], rows: [["MATH-500", "7,87", "6,08×"], ["HumanEval", "6,50", "5,14×"], ["MT-Bench", "4,24", "2,75×"]],
      interpretation: "La même largeur de bloc donne 3,63 tokens de moins par tour sur MT-Bench que sur MATH-500. Le moindre gain temporel mesuré en conversation est cohérent avec cette baisse d’amortissement.",
      boundary: "Ce tableau change le jeu de données. Il ne permet pas d’attribuer l’écart à une cause linguistique unique ni d’isoler l’effet de l’injection KV. Le §5.5.5 traite cette dernière question par ablation.",
      source: dflash("v2, §3.1 équation 1 et §5.1 tableau 1, Q3-8B, DFlash (16), température 0", 6),
    },
    check: { question: "Les entrées de contexte sont-elles à nouveau transformées par le MLP de chaque couche de brouillon ?", answer: "Elles fournissent des clés et valeurs supplémentaires. Seules les positions du bloc portent les requêtes et reçoivent la mise à jour d’attention puis celle du MLP. Le cache réutilise les projections du contexte." },
    demo: "blocs-brouillon",
  },
  "article-dspark": {
    vocabulary: [
      { term: "Biais de transition", meaning: "Correction des logits de base qui dépend des propositions déjà tirées dans le bloc.", lesson: "dspark" },
      { term: "Confiance conditionnelle", meaning: "Estimation de la probabilité d’accepter le rang k si tous les précédents ont passé la vérification." },
      { term: "Survie du préfixe", meaning: "Probabilité que les k premiers candidats soient tous acceptés, estimée par le produit des confiances jusqu’à k.", lesson: "acceptation-speculative" },
    ],
    mechanism: [
      {
        title: "Séparer le calcul parallèle de la décision séquentielle",
        paragraphs: ["Un brouillon parallèle peut prévoir « un » ou « une », puis « chat » ou « table ». Il produit ces deux distributions avant de connaître le premier mot effectivement tiré. DSpark calcule une matrice de logits de base U de forme [γ, V] pour γ candidats et un vocabulaire de taille V. Une particularité du modèle décrit est que l’ancre sert elle-même de première position de prédiction. On entre une ancre et γ − 1 masques pour obtenir γ distributions de base."],
        source: dspark("v1, §3.1, étape parallèle et figure 1", 5),
      },
      {
        title: "Corriger les logits avant chaque tirage",
        paragraphs: ["La petite tête de Markov lit l’identifiant du token précédent dans une table W₁ de taille V × r. Le vecteur de rang r est multiplié par W₂ de taille r × V. Cela produit V biais à additionner à la ligne Uₖ avant le softmax. La séquence suit ainsi un produit de distributions conditionnelles. Le rang par défaut est 256. Cette factorisation économise le stockage d’une table V × V. Le calcul lourd sur tout le bloc a déjà eu lieu, seule la boucle de correction reste séquentielle.", "Avec deux logits de base égaux pour « chat » et « table », ajouter (ln 3, 0) après « un » donne les poids (3, 1), donc les probabilités (0,75 ; 0,25). La tête de Markov utilise un seul prédécesseur pour cette correction. La variante récurrente transporte aussi un état issu des choix plus anciens du bloc."],
        source: dspark("v1, §3.1, équations 4–6", 6),
      },
      {
        title: "Estimer le gain marginal d’un rang supplémentaire",
        paragraphs: ["Une tête distincte apprend à prédire cₖ, la probabilité d’accepter le candidat au rang k sachant que le préfixe a survécu. Sa cible d’apprentissage est le recouvrement des distributions de proposition et de vérification. Les auteurs calibrent successivement les produits cumulés sur un jeu réservé. Un score cₖ élevé à un rang tardif peut coexister avec une faible probabilité d’atteindre ce rang.", "L’ordonnanceur classe les extensions par survie décroissante entre requêtes. Il additionne leur rendement espéré et multiplie le total par le nombre de pas par seconde profilé pour cette taille de lot. Il s’arrête dès que le débit prévu cesse de croître. Poursuivre la recherche et revenir sur un choix après avoir vu les scores suivants risquerait de sélectionner le token courant en fonction de sa propre valeur. L’annexe A donne un contre-exemple. L’arrêt précoce suppose une courbe d’objectif unimodale pour garantir le maximum global."],
        source: dspark("v1, §3.2, équations 7–8, algorithme 1 et annexe A", 8),
      },
      {
        title: "Pourquoi le service réserve ses places deux pas à l’avance",
        paragraphs: ["Dans l’algorithme 1, une baisse du débit estimé suffit pour arrêter la recherche. Sur le matériel étudié, la courbe de vitesse présente des paliers et la taille du prochain lot doit être connue avant la fin du calcul courant. Au §5.2, les auteurs utilisent les prédictions faites deux pas plus tôt pour choisir une capacité K. Sur ces prédictions historiques, ils peuvent examiner les tailles au-delà d’une première baisse. Au pas courant, ils classent les candidats par leur probabilité de survie et prennent les K premiers.", "Supposons que l’ancien calcul ait réservé trois places. Le lot actuel peut les attribuer à deux préfixes de A et un de B. Même si les nouveaux scores sont tous très élevés, ce lot conserve trois places. Les scores actuels choisissent les bénéficiaires, les anciens ont fixé le budget. Une variation rapide de la charge peut donc rendre le budget moins adapté au lot présent."],
        source: dspark("v1, §5.2, capacité calculée deux pas en amont et allocation des places aux préfixes actuels", 17),
      },
    ],
    diagram: {
      file: "figures/articles/article-dspark.svg", title: "Du biais de Markov au préfixe envoyé à la cible",
      alt: "À gauche, le biais de Markov change les probabilités de chat et table de 50/50 à 75/25 après un. À droite, les probabilités de survie tombent de 1 à 0,80, 0,60 puis 0,30. Le profil de coût de l’exemple conduit à vérifier les deux premiers candidats.",
      caption: "Deux calculs distincts dans un exemple construit. La tête de Markov modifie les mots proposés. La tête de confiance estime jusqu’où il vaut la peine de les vérifier.",
      regions: [
        { label: "Changer la loi de proposition", box: [3, 22, 43, 45], explanation: "Après « un », les multiplicateurs de poids sont 3 pour « chat » et 1 pour « table ». Le softmax donne donc les trois quarts de la masse à « chat »." },
        { label: "Cumuler les confiances", box: [51, 22, 45, 47], explanation: "Les hauteurs sont des probabilités cumulées. Le rang 3 apporte 0,30 token espéré parce que 0,80 × 0,75 × 0,50 = 0,30. La confiance conditionnelle au rang 3 vaut pourtant 0,50." },
        { label: "Tronquer au rang 2", box: [3, 72, 94, 24], explanation: "Avec le profil de coût illustratif, le débit prévu passe de 158,4 à 140,4 tokens/s si le rang 3 est ajouté. Le dernier préfixe améliorant le débit compte deux candidats." },
      ],
      source: dspark("v1, §3.1 équations 4–5 et §3.2.2 algorithme 1", 8),
    },
    worked: {
      title: "Deux ou trois positions à vérifier ?",
      assumptions: "Exemple calculé pour une requête. Confiances calibrées hypothétiques 0,80, 0,75 et 0,50. Pour un lot de B = 1, 2, 3 ou 4 positions, supposons un profil de 100, 80, 66 ou 52 pas/s. Ces valeurs servent au calcul.",
      steps: [
        { label: "Évaluer la survie", detail: "Les probabilités d’atteindre les rangs 1, 2 et 3 sont 0,80, puis 0,80 × 0,75 = 0,60, puis 0,60 × 0,50 = 0,30. Chaque rang additionnel rapporte sa propre probabilité de survie en tokens espérés." },
        { label: "Inclure le token cible", detail: "Avec zéro candidat, le tour émet un token. Pour 1, 2 et 3 candidats admis, les longueurs prévues deviennent respectivement 1,80, 2,40 et 2,70. Le lot soumis à la cible compte une position de plus que le nombre de candidats admis." },
        { label: "Appliquer l’arrêt précoce", detail: "Les débits prévus valent successivement 1 × 100 = 100, 1,80 × 80 = 144, 2,40 × 66 = 158,4, puis 2,70 × 52 = 140,4 tokens/s. La dernière extension déclenche l’arrêt." },
      ],
      conclusion: "L’ordonnanceur envoie deux candidats. Le troisième aurait augmenté la longueur moyenne, mais il ferait perdre davantage de pas par seconde dans ce profil de coût.",
    },
    experiment: {
      title: "Comparer la qualité des brouillons sans ordonnanceur",
      protocol: "Cheng et al., cible Qwen3-8B, température 1 et raisonnement désactivé. Entraînement commun sur les mêmes données, mêmes couches cibles, horizon de sept, vérification en chaîne à longueur fixe. EAGLE3 utilise une couche, les deux autres méthodes cinq. Le tableau hors ligne mesure τ en tokens par tour, bonus de la cible inclus. Le GPU n’y est pas spécifié.",
      columns: ["Brouillon", "MT-Bench", "HumanEval", "GSM8K"], rows: [["EAGLE3", "2,66", "4,33", "5,30"], ["DFlash", "3,11", "4,64", "5,33"], ["DSpark (Markov)", "3,72", "5,52", "6,17"]],
      interpretation: "Sur MT-Bench, le gain de DSpark sur le DFlash réentraîné est de 0,61 token par tour. Sur HumanEval, il vaut 0,88. Ces colonnes comparent des brouillons dans un même protocole.",
      boundary: "L’ordonnanceur est désactivé pour ce tableau. Isoler son effet exige un profil de coût et une expérience temporelle à charge précisée. Les auteurs étudient la mise en service séparément au §5.",
      source: dspark("v1, §4.1 note 4 et §4.2 tableau 1, trois lignes Qwen3-8B", 11),
    },
    check: { question: "Une confiance de 0,95 au troisième rang suffit-elle à justifier sa vérification ?", answer: "Il faut la multiplier par les probabilités de survie des rangs précédents puis chiffrer le coût du lot élargi. Avec c₁ = c₂ = 0,5, le troisième rang ne rapporte que 0,2375 token en espérance." },
    demo: "blocs-brouillon",
  },
}
