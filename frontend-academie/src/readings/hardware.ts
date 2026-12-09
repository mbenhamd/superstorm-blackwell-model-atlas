import type { PaperStudy } from "./types"

const fa = (at: string, page: number) => ({ id: "ATTF-FLASHATTENTION", at, page })
const fp8 = (at: string, page: number) => ({ id: "ACAD-FP8-FORMATS", at, page })

export const studies: Record<string, PaperStudy> = {
  "papier-flashattention": {
    demo: "tuiles-softmax",
    vocabulary: [
      { term: "Tuile", meaning: "Petit rectangle de scores calculé pour un groupe de requêtes et un groupe de clés. Sa taille est choisie pour tenir dans la mémoire de travail du noyau." },
      { term: "HBM", meaning: "Mémoire à grande bande passante du GPU. Le volume total lu et écrit à travers cette interface influence la durée d’un noyau.", lesson: "hbm" },
      { term: "Softmax en ligne", meaning: "Calcul des poids normalisés au fil de plusieurs blocs, en gardant un maximum et une somme par ligne.", lesson: "softmax" },
    ],
    mechanism: [
      { title: "De quelle matrice peut-on se passer ?", paragraphs: [
        "Une requête q compare sa représentation aux clés k des positions autorisées. Chaque score détermine, après normalisation, la contribution de la valeur v correspondante. Avec N requêtes et N clés, une implémentation directe écrit une matrice de N × N scores en HBM, la relit, puis matérialise les probabilités avant de les multiplier par V.",
        "L’appelant demande la sortie pondérée O, de taille N × d par tête de dimension d. FlashAttention exploite cette différence de taille. Le noyau calcule un rectangle de scores en mémoire locale, l’utilise pour mettre à jour O, puis peut réutiliser cet espace pour le rectangle suivant.",
      ], source: fa("§2.2, algorithme 0 p. 4, puis §3.1, algorithme 1 p. 5", 4) },
      { title: "Comment changer de maximum sans perdre le premier bloc ?", paragraphs: [
        "Pour une ligne, appelons m le plus grand score déjà vu, ℓ la somme des exp(score − m) et u la somme de ces mêmes poids multipliés par les valeurs. La sortie partielle vaut u/ℓ. Soustraire m évite de calculer directement l’exponentielle d’un score très grand.",
        "Si le bloc suivant fait monter le maximum à m′, les contributions précédentes changent d’unité. On multiplie u et ℓ par exp(m − m′), puis on ajoute les contributions du nouveau bloc exprimées autour de m′. Cette opération conserve le poids relatif de toutes les positions. À chaque mise à jour, l’algorithme 1 du papier écrit en HBM la sortie déjà normalisée O, le maximum m et la somme ℓ. Notre écriture équivalente utilise u = ℓO pour rendre le calcul visible.",
      ], source: fa("§3.1, décomposition du softmax et algorithme 1, lignes 9–13", 5) },
      { title: "Que faut-il garder pour la passe arrière ?", paragraphs: [
        "Pendant l’entraînement, le gradient dépend aussi des probabilités intermédiaires. Le noyau conserve la sortie et les statistiques de normalisation. Il reconstruit localement les probabilités dont chaque bloc a besoin pendant la rétropropagation. Ce recalcul échange des opérations arithmétiques contre des lectures et des écritures en HBM.",
        "À dimension de tête fixée, le stockage auxiliaire décrit au théorème 1 croît linéairement en N. L’attention dense visite toujours les paires de positions et son coût arithmétique reste en O(N²d). Les résultats de la variante qui saute des blocs entiers dans la section 3.3 relèvent d’un autre masque.",
      ], source: fa("§3.1, recomputation et théorème 1", 5) },
    ],
    diagram: {
      file: "figures/articles/papier-flashattention.svg", title: "Suivre une requête à travers deux tuiles",
      alt: "Pour une requête, la première tuile donne u = 6 et ℓ = 1,5. Le nouveau maximum de la deuxième tuile divise l’ancien état par deux. La sortie finale vaut 44/7.",
      caption: "Schéma original du calcul direct pour une ligne, avec des valeurs scalaires. Les cases colorées représentent les scores de positions différentes. Une fois la contribution intégrée, l’emplacement occupé par cette tuile de scores en mémoire locale peut accueillir la suivante.",
      regions: [
        {label:"Les positions visibles", explanation:"Une ligne de Q est fixe. Ses trois scores sont déjà calculés ici. Deux entrent dans la première tuile, le troisième dans la suivante. En pratique une tuile regroupe plusieurs lignes et colonnes.",box:[3,7,93,22]},
        {label:"Le premier état",explanation:"Au maximum ln 2, les exponentielles relatives valent 1/2 et 1. Les valeurs 2 et 5 produisent le numérateur 6. Leur somme de poids est 1,5.",box:[3,36,43,38]},
        {label:"Le changement de référence",explanation:"Le maximum passe de ln 2 à ln 4. Le facteur exp(ln 2 − ln 4) vaut 1/2. Le nouveau bloc ajoute ensuite un poids de 1 et une valeur pondérée de 8.",box:[51,36,46,38]},
        {label:"La sortie de la ligne",explanation:"Dans cette écriture avec le numérateur u, une division finale donne la moyenne pondérée. Le même résultat s’obtient en normalisant les trois positions ensemble en arithmétique exacte.",box:[3,80,94,15]},
      ],
      source: fa("§3.1, algorithme 1, lignes 9–13 · illustration numérique dérivée",5),
    },
    worked:{title:"Retrouver la sortie avec et sans tuilage",assumptions:"Une tête, une requête, trois clés accessibles, valeurs scalaires 2, 5 et 8. Les scores après mise à l’échelle sont 0, ln 2 et ln 4. On raisonne en arithmétique exacte, sans dropout.",
      steps:[
        {label:"Normaliser les deux premiers scores",detail:"Au premier maximum m = ln 2, les poids relatifs sont 0,5 et 1. On obtient ℓ = 1,5 et u = 0,5 × 2 + 1 × 5 = 6. La sortie provisoire est 4."},
        {label:"Intégrer le troisième score",detail:"Le maximum devient ln 4. L’ancienne somme des poids devient 0,75 et l’ancien numérateur 3. Le dernier poids vaut 1, donc ℓ = 1,75 et u = 3 + 8 = 11."},
        {label:"Contrôler avec la ligne entière",detail:"Sans découpage, les exponentielles sont 1, 2 et 4. La moyenne est (1 × 2 + 2 × 5 + 4 × 8) / (1 + 2 + 4) = 44/7. Avec les deux tuiles, 11/1,75 donne aussi 44/7."},
      ],conclusion:"L’équivalence porte sur la fonction d’attention. En virgule flottante, changer l’ordre des opérations peut modifier les derniers bits."},
    experiment:{title:"Davantage d’opérations, moins de temps sur A100",protocol:"Panneau gauche de la figure 2. Les auteurs comparent l’attention de GPT-2 medium sur A100, pour le passage avant et le passage arrière réunis. Séquence de 1 024 positions, lot de 64, 16 têtes de dimension 64.",
      columns:["Mesure des auteurs","Attention standard","FlashAttention"],rows:[["Calcul (GFLOP)","66,6","75,2"],["Lectures + écritures HBM (Go)","40,3","4,4"],["Durée (ms)","41,7","7,3"]],
      interpretation:"Le quotient 41,7/7,3 donne environ 5,7 pour la durée. Le trafic est divisé par environ 9,2 alors que le nombre d’opérations augmente d’environ 13 %. Ces trois lignes ensemble expliquent pourquoi un simple décompte des opérations prédit mal cette mesure.",
      boundary:"Le volume HBM est un trafic cumulé. La mémoire occupée à un instant donné est une mesure différente. Ce facteur de 5,7 concerne le lot de 64 de la figure 2. La figure 3 et l’annexe E comparent d’autres entrées, avec un lot de 16 et huit têtes, et rapportent jusqu’à 3× contre PyTorch. Déduire une latence de génération à un token sur B300 demanderait une mesure de ce workload.",
      source:fa("§3.2, figure 2, panneau gauche et légende. Comparaison avec §4.3, figure 3 et annexe E",6)},
    check:{question:"Si le second bloc a un maximum plus faible que le premier, quel état faut-il remettre à l’échelle ?",answer:"Le maximum global reste celui du premier bloc. Son état conserve le facteur 1. Si le nouveau bloc a été normalisé autour de son propre maximum, on multiplie ses contributions par exp(m_bloc − m_global) avant de les ajouter."},
  },
  "papier-formats-fp8":{
    demo: "grille-fp8",
    demoSource: { id: "ACAD-OCP-OFP8-11", at: "OFP8, révision 1.1, §5.2.1 p. 14 et annexe A p. 16 · arrondi et seuils de saturation", page: 16 },
    vocabulary:[
      {term:"Exposant biaisé",meaning:"L’exposant est stocké comme un entier non signé. Pour une valeur normale, on retranche le biais du format afin de retrouver la puissance de deux."},
      {term:"Fraction",meaning:"Bits qui affinent la valeur entre deux puissances de deux successives. Pour un nombre normal, un premier chiffre binaire 1 est implicite.",lesson:"fp8"},
      {term:"Facteur d’échelle",meaning:"Coefficient partagé par un ensemble de valeurs qui déplace leur plage avant conversion. Ici s est le facteur de reconstruction, donc la valeur à coder est x/s.",lesson:"echelle"},
      {term:"PTQ",meaning:"Quantification après entraînement. Les poids entraînés sont convertis et le choix des échelles peut s’appuyer sur des données de calibration.",lesson:"ptq"},
    ],
    mechanism:[
      {title:"Comment huit bits codent-ils un nombre ?",paragraphs:[
        "Dans E4M3, un bit fixe le signe, quatre codent l’exposant et trois la fraction. Dans E5M2, le bit supplémentaire de l’exposant vient du champ de fraction. Pour un nombre normal positif, la valeur est 2^(E − biais) × (1 + F/2ᵐ), où E et F sont les entiers lus dans les deux champs et m le nombre de bits de fraction.",
        "Prenons le code E4M3 0 0111 001. L’exposant stocké vaut 7, égal au biais. La fraction vaut 1/8. Le nombre codé est 1 × (1 + 1/8) = 1,125. Les sous-normaux, les zéros et les codes spéciaux obéissent à des règles distinctes.",
      ],source:fp8("§3, tableau 1 et §3.1, valeurs spéciales",3)},
      {title:"Que gagne-t-on en déplaçant un bit ?",paragraphs:[
        "Entre 1 inclus et 2 exclu, E4M3 dispose de huit valeurs également espacées de 0,125. E5M2 en dispose de quatre espacées de 0,25. À mesure que l’exposant croît, le pas grandit lui aussi. E5M2 atteint 57 344 en valeur finie maximale, E4M3 atteint 448. Le plus petit sous-normal positif vaut respectivement 2⁻¹⁶ et 2⁻⁹.",
        "Le format E4M3 spécifié dans l’article libère des codes pour les grandes valeurs finies et ne représente pas l’infini. E5M2 conserve des codes pour les infinis. Les auteurs privilégient E4M3 pour les poids et activations, et envisagent E5M2 pour les gradients dont les amplitudes peuvent être plus dispersées.",
      ],source:fp8("§3, tableau 1, plage et représentations spéciales",3)},
      {title:"Où intervient l’échelle dans un produit matriciel ?",paragraphs:[
        "On choisit une échelle s, on convertit x/s en FP8, puis on interprète le code obtenu comme s × FP8(x/s). Pour des entrées ayant chacune une échelle constante sur un produit scalaire, les deux facteurs peuvent être appliqués à la sortie accumulée en précision supérieure. Le format d’entrée, la précision d’accumulation et celle du résultat stocké sont trois décisions différentes.",
        "L’échelle déplace toutes les valeurs concernées ensemble. Agrandir s aide à loger une grande amplitude, mais un petit élément peut alors tomber dans les sous-normaux ou s’arrondir à zéro. Le choix du groupe qui partage s compte donc autant que le nombre de bits. Dans l’essai de PTQ ci-dessous, les poids ont des échelles par canal et les activations par tenseur.",
      ],source:fp8("§2 p. 2, conversions et échelles. §4.2 p. 6, granularité de la calibration du tableau 5",2)},
    ],
    diagram:{file:"figures/articles/papier-formats-fp8.svg",title:"Du champ de bits à l’erreur d’arrondi",alt:"Deux octets décomposés en signe, exposant et fraction. Des graduations de 1 à 1,5 montrent que 1,14 s’arrondit à 1,125 en E4M3 et à 1,25 en E5M2.",
      caption:"Schéma original des deux encodages de l’article. Les graduations ont la même échelle sur les deux lignes. Le segment qui rejoint le point orange matérialise l’erreur absolue d’arrondi.",
      regions:[
        {label:"Les deux octets",explanation:"Les deux codes dessinés sont les voisins retenus pour 1,14. Avec l’exposant égal au biais, la fraction binaire 001 vaut 1/8 en E4M3 et la fraction 01 vaut 1/4 en E5M2.",box:[3,5,94,37]},
        {label:"Les graduations près de 1",explanation:"Sur cet intervalle, une graduation E4M3 sur deux coïncide avec une graduation E5M2. La valeur d’entrée est la même pour les deux arrondis.",box:[3,45,94,36]},
        {label:"Les bornes finies",explanation:"Les bornes positives indiquées sont celles des deux encodages à échelle unitaire. Un facteur de reconstruction s multiplie les bornes, mais il déplace aussi le seuil des petites valeurs.",box:[3,83,94,13]},
      ],source:fp8("§3, tableau 1 · encodages et graduations dérivées",3)},
    worked:{title:"Coder 1,14 puis accueillir une valeur de 480",assumptions:"On utilise les encodages exacts de l’article, l’arrondi au plus proche et une conversion saturante pour les dépassements. Les exemples sont calculés avec s = 1, puis s = 2.",
      steps:[
        {label:"Choisir le voisin E4M3",detail:"Avec s = 1, les voisins de 1,14 sont 1,125 et 1,25. La distance au premier vaut 0,015, contre 0,11 au second. Le code choisi représente donc 1,125."},
        {label:"Changer l’allocation des bits",detail:"En E5M2, les voisins de 1,14 sont 1 et 1,25. Leurs distances sont 0,14 et 0,11. Le voisin le plus proche est cette fois 1,25."},
        {label:"Changer l’échelle du groupe",detail:"Pour x = 480 et s = 1, le mode saturant E4M3 renvoie 448. Avec s = 2, on code 240, représentable exactement, puis on reconstruit 2 × 240 = 480. Le plus petit nombre positif reconstructible passe simultanément de 2⁻⁹ à 2⁻⁸."},
      ],conclusion:"L’erreur sur 1,14 vient de l’espacement entre voisins. L’erreur sur 480 à échelle unitaire vient d’un dépassement de plage. Les deux erreurs appellent des diagnostics différents."},
    experiment:{title:"Lire le F1 de BERT après quantification",protocol:"Au tableau 5, deux BERT entraînés en FP16 sont évalués sur SQuAD v1.1 en F1 (plus haut est meilleur). Les auteurs quantifient les entrées des multiplications matricielles, y compris dans l’attention, calibrent les poids par canal avec leur maximum et retiennent pour les activations par tenseur la meilleure des trois méthodes essayées (maximum, percentile ou erreur quadratique moyenne).",
      columns:["Modèle","Référence 16 bits","INT8","E4M3"],rows:[["BERT Base","88,19","76,89","88,09"],["BERT Large","90,87","89,65","90,94"]],
      interpretation:"Pour Base, l’écart E4M3 − référence est −0,10 point de F1, contre −11,30 pour INT8 sous ce protocole. Pour Large, l’écart E4M3 est +0,07 point. Le tableau donne un score par cellule, sans dispersion. Il ne permet pas de décider si +0,07 point est un gain reproductible.",
      boundary:"Le tableau porte sur le score de tâche de ces modèles et cette calibration. Il ne chiffre ni le débit d’un noyau FP8, ni le temps de service sous KServe. Les autres lignes GPT du tableau portent sur la perplexité, dont le sens de lecture est inverse.",
      source:fp8("§4.2, tableau 5 et protocole de calibration",6)},
    check:{question:"En E4M3, x = 0,001 s’arrondit à zéro avec s = 2. Que devient ce nombre si on ramène s à 1 ?",answer:"Le point milieu entre zéro et le premier sous-normal du code est 2⁻¹⁰ ≈ 0,000977. Avec s = 2, on code 0,0005, qui tombe sous ce seuil. Avec s = 1, on code 0,001, qui le dépasse et s’arrondit à 2⁻⁹ ≈ 0,001953. Réduire s préserve ici une petite valeur au prix d’une plage maximale plus étroite pour le reste du groupe."},
  },
}
