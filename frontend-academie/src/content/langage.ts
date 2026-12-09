import type { Lesson, Paper } from "../types"
import { apprentissage } from "./langage-apprentissage"
import { fondamentaux } from "./langage-fondamentaux"
import { generation } from "./langage-generation"
import { source } from "./langage-schema"
import { texte } from "./langage-texte"

export const lessons: Lesson[] = [...fondamentaux, ...texte, ...apprentissage, ...generation]

export const papers: Paper[] = [
  {
    id: "lecture-transformer", title: "Attention Is All You Need", year: "2017",
    question: "Peut-on traduire une phrase avec une architecture construite autour de l’attention, sans récurrence ?",
    method: "Vaswani et al. relient un encodeur à un décodeur causal par attention croisée. Les projections en têtes, les réseaux appliqués par position et les signaux de position permettent de combiner les mots de la source et ceux de la cible.",
    result: "Pour le Transformer « big », les auteurs rapportent 28,4 BLEU sur WMT 2014 anglais–allemand et 41,8 sur anglais–français au tableau 2. Le résumé donne également 41,8, alors que le texte du § 6.1 indique 41,0.",
    limit: "Ces scores évaluent deux tâches de traduction avec le protocole de l’article. Ils ne mesurent ni un modèle de dialogue actuel ni son débit d’inférence. Le décodeur reste autorégressif à la génération.",
    source: source("ATTN", "§ 3, figure 1, équation (1), tableau 2 et § 6.1"), related: ["encodeur-decodeur", "somme-ponderee", "masque-causal", "residuel"],
  },
  {
    id: "lecture-bert", title: "BERT", year: "2018",
    question: "Comment préentraîner un encodeur à exploiter le contexte des deux côtés d’un mot ?",
    method: "Devlin et al. sélectionnent des positions à reconstruire et ajoutent une tâche de prédiction de la phrase suivante. L’encodeur est ensuite ajusté avec une tête adaptée à chaque tâche supervisée.",
    result: "Au tableau 1, BERT-Large atteint 82,1 de moyenne et BERT-Base 79,6 sur les tâches GLUE retenues par les auteurs. La figure 2 détaille la somme des embeddings de token, de segment et de position.",
    limit: "La moyenne du tableau exclut WNLI et diffère de l’agrégat officiel GLUE. Elle porte sur des modèles ajustés aux tâches. Un objectif masqué bidirectionnel ne définit pas à lui seul un générateur causal.",
    source: source("BERT", "§ 3.1–3.2, figure 2 et tableau 1, note sur WNLI"), related: ["encodeur", "embedding", "tokens-speciaux", "fine-tuning"],
  },
  {
    id: "lecture-rag", title: "Retrieval-Augmented Generation", year: "2020",
    question: "Comment combiner la mémoire des paramètres et des documents récupérés pendant la génération ?",
    method: "Lewis et al. relient un retriever dense et un générateur séquence à séquence. RAG-Sequence marginalise sur le document au niveau de la réponse complète. RAG-Token réutilise les mêmes passages récupérés pour la question et réalise le mélange à chaque position de sortie.",
    result: "Sur le test Natural Questions en question-réponse ouverte, les auteurs rapportent 44,5 en exact match pour RAG-Sequence et 44,1 pour RAG-Token, avec un index issu de Wikipédia de décembre 2018.",
    limit: "L’exact match compare la réponse aux références. Il n’isole ni le rappel des passages ni la fidélité aux sources, et l’index fige le contenu disponible à la date du corpus.",
    source: source("RAG", "figure 1, § 2.1, § 3, § 4.1 et tableau 1"), related: ["rag", "recherche-dense", "fragment", "encodeur-decodeur"],
  },
  {
    id: "lecture-lora", title: "LoRA", year: "2021",
    question: "Une correction de faible rang suffit-elle pour adapter une grande projection à une tâche ?",
    method: "Hu et al. gèlent les poids de départ et apprennent deux facteurs dont le produit modifie certaines projections. Une fois l’adaptation fixée, la correction peut être incorporée dans la matrice de base.",
    result: "Sur GPT-3 175B, l’adaptation des projections de valeurs au rang 2, soit 4,7 millions de paramètres entraînables, atteint 91,7 % d’exactitude en validation MultiNLI-matched, contre 89,5 % pour l’ajustement complet. Sur WikiSQL, la même ligne donne 73,4 % contre 73,8 %.",
    limit: "Le tableau compare des tâches, rangs et réglages particuliers. Le nombre de paramètres optimisés exclut le modèle de base gelé, toujours utilisé pour le calcul. Les scores ne donnent pas sa mémoire totale.",
    source: source("LORA", "§ 4.1–4.2, équation (3), § 5.5 et tableaux 4 et 15"), related: ["lora", "fine-tuning", "matrice", "poids"],
  },
  {
    id: "lecture-mtp", title: "Better & Faster Large Language Models via Multi-token Prediction", year: "2024",
    question: "Superviser plusieurs horizons améliore-t-il un modèle de code à budget de données fixé ?",
    method: "Gloeckle et al. donnent à un tronc commun plusieurs têtes associées à des horizons distincts. Ils comparent des modèles entraînés depuis zéro avec des objectifs à un ou plusieurs tokens, puis évaluent leur génération de code. Pour n horizons, ils retirent n − 1 couches du tronc pour maintenir le nombre global de paramètres.",
    result: "Au tableau 1, pour les modèles 7B entraînés sur 200 milliards de tokens avec le vocabulaire 32k, le pass@1 MBPP passe de 30,0 % à 33,8 % entre un et quatre horizons. HumanEval passe de 22,8 % à 24,0 %.",
    limit: "Les auteurs estiment pass@k à partir de 200 générations par problème et choisissent les températures sur les scores de test. Dans la même comparaison, APPS/Intro pass@1 recule de 2,8 % à 1,6 %. Le bénéfice varie selon la tâche.",
    source: source("MTP", "§ 2, figures 1–2, § 3.1 et tableau 1 avec sa légende"), related: ["mtp", "preentrainement", "entropie-croisee", "temperature"],
  },
]
