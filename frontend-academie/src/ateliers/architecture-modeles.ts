import type { CaseStudy } from "./types"
import { plate, bars, caseFrom, hi, lanes, matrix, ref, state } from "./architecture-schema"
import { modelSourceKey } from "../content/model-source"

type ModelWalk = Parameters<typeof caseFrom>[1] & {
  fields: string
  indices: number[]
  inspection: string
  expected: string
  why: string
}

function model(id: string, pin: string, walk: ModelWalk): CaseStudy {
  const { fields, indices, inspection, expected, why, ...details } = walk
  const source = ref(modelSourceKey(id) + "-CFG", fields)
  const code = {
    title: "Lire la carte et le catalogue locaux depuis la racine du dépôt",
    language: "Python 3",
    snippet: `import json
from pathlib import Path

model_id = "${id}"
maps = json.loads(Path("frontend-academie/src/content/model-maps.json").read_text())
model = next(item for item in maps if item["id"] == model_id)
assert model["revision"] == "${pin}"
records = json.loads(Path("catalog/models.json").read_text())["models"]
record = next(item for item in records if item["key"] == model_id)
publisher = next(v for v in record["variants"] if v["hf_id"] == record["hf_id"])
assert publisher["revision"] == model["revision"]
cfg = record["config_projection"]
for index in ${JSON.stringify(indices)}:
    layer = model["styles"][model["positions"][index]]
    print(f"{index} {layer['kind']} {layer['note']}".rstrip())
${inspection}`,
    expected,
    why,
  }
  return caseFrom(source, { ...details, code })
}

export const modelCases: Record<string, CaseStudy> = {
  "modele-kimi-k3": model("kimi-k3", "f831ab66814297da540d832a5235f8e904f29d06", {
    fields: "text_config.linear_attn_config.kda_layers et full_attn_layers, num_hidden_layers.",
    simple: "Deux sortes de mémoire se relayent. Une couche KDA met à jour un résumé. Une couche MLA peut relire les représentations des positions antérieures. Pour savoir ce que coûte un token de plus, il faut compter où se trouve chaque sorte de mémoire.",
    application: ["Kimi K3, les deux derniers blocs", "Les listes de la configuration de Moonshot comptent 69 KDA et 24 MLA. Les numéros éditeur 92 et 93 sont tous les deux dans full_attn_layers. Ils correspondent aux indices 91 et 92 du dessin."],
    title: "Suivre une position à la fin de la pile",
    setup: "On suit un seul token dans le réseau cible. Le compteur pédagogique compte les couches MLA traversées par ce token depuis le début du réseau. Chaque passage ajoute une entrée logique de contenu dans l’historique de sa couche.",
    states: [
      state("Après le bloc 91", lanes("Indices zéro de la fin de pile", [["Bloc", "89 · KDA", "90 · KDA", hi("91 · MLA")], ["Compteur MLA", "22", "22", hi("23")]]), "Jusqu’au bloc d’indice 90, 22 MLA ont vu le token. Le bloc 91 écrit sa propre représentation dans son historique.", "Le compteur atteint 23. Les mises à jour KDA ont un état séparé."),
      state("Après le bloc 92", lanes("Le dernier bloc est encore MLA", [["Bloc", "90 · KDA", "91 · MLA", hi("92 · MLA")], ["Compteur MLA", "22", "23", hi("24")]]), "Avancer d’un bloc. Le dernier élément des listes épinglées prévoit une deuxième MLA consécutive.", "Le même token entraîne une 24ᵉ entrée de couche. Extrapoler simplement « trois KDA puis une MLA » aurait manqué la dernière."),
    ],
    insight: "Cette carte donne le nombre de couches concernées. Le format physique des entrées, la taille des états KDA et les éventuels instantanés exigent d’autres données.",
    transfer: ["Pour huit nouveaux tokens sans reprise de préfixe, combien de couples (token, couche MLA) ?", "8 × 24 = 192 pour la cible. Chaque couple concerne l’historique propre à une couche."],
    indices: [89, 90, 91, 92],
    inspection: 'print(cfg["full_attention_layer_indices_1based"][-3:], cfg["mla_layers"])',
    expected: "89 kda\n90 kda\n91 full\n92 full\n[88, 92, 93] 24",
    why: "La liste de la configuration compte à partir de un. La carte et la boucle Python comptent à partir de zéro.",
  }),
  "modele-kimi-k3-1-pro": model("kimi-k3.1-pro", "d9e99b0792a5e93b78ea9bea62a68167e36ddd9e", {
    fields: "text_config.dsa_config.{dsa_layers,index_topk,index_num_heads} et linear_attn_config.",
    simple: "Avant de relire une grande collection, certains blocs choisissent quelles positions méritent une lecture détaillée. Les blocs récurrents voisins mettent à jour leur propre résumé.",
    application: ["Les positions DSA de Kimi K3.1 Pro", "Les 24 emplacements DSA du checkpoint correspondent à ses 24 couches MLA. L’indexeur a un budget de 2 048 positions. Les trois premiers blocs sont KDA, le quatrième est une MLA avec DSA."],
    title: "Franchir le seuil de sélection du quatrième bloc",
    setup: "Une séquence, une requête causale à son extrémité. Toutes les positions comptées sont admissibles. On suit le passage de l’indice de couche 2 à 3 et on ajoute une seule position à un historique déjà long.",
    states: [
      state("2 048 positions", lanes("Ce que rencontrent les deux couches", [["Bloc 2 · KDA", "mise à jour du résumé"], ["Bloc 3 · DSA", "2 048 admissibles", hi("jusqu’à 2 048 lues")]]), "La borne min(longueur, 2 048) égale la longueur. Le budget peut contenir tous les candidats.", "Aucune exclusion n’est imposée par cette seule borne."),
      state("2 049 positions", lanes("Le budget de la couche DSA est saturé", [["Bloc 2 · KDA", "mise à jour du résumé"], ["Bloc 3 · DSA", hi("2 049 admissibles"), "au plus 2 048 lues"]]), "Ajouter une position sans augmenter le budget. Les scores de l’indexeur décident quelles positions entrent dans la lecture principale.", "Au moins une position reste hors de la lecture détaillée de ce bloc."),
    ],
    insight: "La borne décrit les lectures après sélection. L’historique utilisé par l’indexeur et le classement lui-même ont aussi un coût. Les identités écartées dépendent des données.",
    transfer: ["L’indexeur sélectionne-t-il forcément les 2 048 positions les plus récentes ?", "Le budget fixe un nombre. Il faut les scores de l’indexeur pour identifier les positions retenues."],
    indices: [2, 3, 91, 92], inspection: 'print(cfg["dsa_layers"], cfg["dsa_index_topk"])',
    expected: "2 kda\n3 sparse\n91 sparse\n92 sparse\n24 2048",
    why: "Le type sparse de cette carte désigne DSA sur MLA. La valeur top-k se lit dans le catalogue du même checkpoint.",
  }),
  "modele-glm-5-3": model("glm-5.3", "ba32f8c19c8738e2c57c71798c601d477a7bf844", {
    fields: "indexer_types[2:7], index_topk, num_hidden_layers.",
    simple: "Pour retrouver des détails dans une longue liste, on peut transmettre les numéros des pages retenues au lecteur suivant. Transmettre les numéros ne lui impose pas d’en faire la même lecture.",
    application: ["Réutilisation des indices dans GLM 5.3", "L’artefact liste full, full, full, shared, shared, shared, full pour les blocs d’indices 0 à 6. Sur les 78 blocs cibles, 21 construisent une sélection propre et 57 réutilisent une sélection."],
    title: "Retrouver l’origine de la liste à la couche 5",
    setup: "On suit le même token à travers les couches. Pour visualiser les références, imaginons que la liste du bloc 2 commence par [17, 81]. Son contenu est construit pour l’exercice.",
    states: [
      state("Bloc 5 · réutilisation", lanes("Provenance de la liste récente", [["Indice de bloc", "2", "3", "4", hi("5")], ["Liste utilisée", "L₂", "L₂", "L₂", hi("L₂")]]), "Les trois blocs shared qui suivent l’indice 2 récupèrent des positions sélectionnées auparavant.", "Les indices 17 et 81 de l’exemple restent dans la liste disponible au bloc 5."),
      state("Bloc 6 · sélection propre", lanes("La source d’indices change", [["Indice de bloc", "4", "5", hi("6")], ["Liste utilisée", "L₂", "L₂", hi("L₆")]]), "Avancer d’une couche ramène le libellé full pour l’indexeur. Cette couche produit son propre classement.", "Les indices retenus peuvent différer. Sans scores, on ignore si 17 ou 81 seront de nouveau sélectionnés."),
    ],
    insight: "La réutilisation économise une étape de choix aux blocs concernés et contraint les positions qu’ils peuvent consulter. Elle ne suffit pas à déduire le partage des contenus KV entre eux.",
    transfer: ["En ajoutant un quatrième bloc shared après une sélection, combien de listes propres supplémentaires faudrait-il pour ce bloc ?", "Zéro pour l’indexeur dans ce scénario. Ce bloc exécuterait tout de même la lecture d’attention prévue."],
    indices: [2, 3, 4, 5, 6], inspection: 'print(cfg["layers"], cfg["index_topk"])',
    expected: "2 sparse sélection propre\n3 sparse sélection réutilisée\n4 sparse sélection réutilisée\n5 sparse sélection réutilisée\n6 sparse sélection propre\n78 2048",
    why: "Le mot full de l’indexeur décrit ici une sélection propre à l’intérieur d’une architecture d’attention éparse.",
  }),
  "modele-glm-5-3-flash": model("glm-5.3-flash", "46a050bec13002ad29ee795c16e61cf4fa3c4a9c", {
    fields: "text_config.layer_types[43:45], linear_attn_config, mla_use_nope et qk_rope_head_dim.",
    simple: "Deux salles de lecture se suivent. L’une retrouve des positions anciennes dans une liste. L’autre fait avancer une mémoire résumée. Le même token rencontre ces deux opérations à la fin du réseau.",
    application: ["Dernière transition de GLM 5.3 Flash", "L’indice 43 est une attention éparse MLA sans rotation explicite de la branche principale. L’indice 44 est KDA. La liste de 45 blocs compte 11 MLA éparses et 34 KDA."],
    title: "Classer les écritures d’un token dans les deux derniers blocs",
    setup: "On suit un token neuf en décodage. Le dessin compte seulement les opérations structurelles de ces deux blocs. Une occurrence de KDA désigne la mise à jour des états de cette couche.",
    states: [
      state("Sortie du bloc 43", matrix("Opérations cumulées depuis l’entrée du bloc 43", ["MLA indexée", "KDA"], [["Blocs visités", hi("1"), "0"], ["État concerné", "historique", "—"]]), "Le bloc d’indice 43 donne accès aux représentations des positions choisies par l’indexeur. qk_rope_head_dim vaut zéro sur ce chemin principal.", "Une couche de ce segment a alimenté sa voie d’historique."),
      state("Sortie du bloc 44", matrix("Même token, un bloc de plus", ["MLA indexée", "KDA"], [["Blocs visités", "1", hi("1")], ["État concerné", "historique", hi("récurrence")]]), "Le dernier bloc met à jour sa mémoire KDA et son historique local de convolution.", "Le segment finit avec une couche de chaque type. Une seconde entrée d’historique MLA n’a pas été ajoutée au bloc 44."),
    ],
    insight: "Additionner des blocs donne des occurrences, pas des octets. Les états récurrents, indices, caches et fenêtres de convolution ont des formes et des durées de vie différentes.",
    transfer: ["Les quatre derniers indices 41 à 44 contiennent combien de KDA ?", "Trois, aux indices 41, 42 et 44. Seul 43 figure dans la liste MLA de cette tranche."],
    indices: [41, 42, 43, 44], inspection: 'print(cfg["kda_layers"], cfg["sparse_mla_layers"], cfg["qk_rope_head_dim"])',
    expected: "41 kda\n42 kda\n43 sparse NoPE\n44 kda\n34 11 0",
    why: "Compter le dernier bloc à partir du motif seul risque de décaler d’une position la transition.",
  }),
  "modele-deepseek-v4-flash-0731": model("deepseek-v4-flash-0731", "7872f01b1d1fe23eabc4c98b48bffcef5a386062", {
    fields: "compress_ratios[2:4], num_hidden_layers, sliding_window. Cible 0731.",
    simple: "Certaines couches produisent souvent un résumé du passé, d’autres beaucoup moins souvent. Une même séquence peut donc donner deux quantités très différentes d’entrées comprimées.",
    application: ["Alternance des rapports de DeepSeek V4 Flash 0731", "Les blocs d’indices 2 et 3 portent respectivement les rapports 4 et 128. La configuration annonce aussi une fenêtre locale de 128 et distingue les 43 blocs de la cible."],
    title: "Comparer deux cadences pour le même préfixe",
    setup: "Un préfixe aligné de 256 tokens, à partir de la première position. On compte les émissions du compresseur de contenu pour une couche à la fois, en laissant de côté fenêtre, indexeur et état de travail.",
    states: [
      state("Bloc 2 · rapport 4", bars("Entrées comprimées produites après 256 positions", "entrées", 64, [["Bloc 2", 64, "accent"]]), "Chaque frontière multiple de quatre émet une nouvelle représentation. Le nombre d’émissions vaut 256 // 4.", "Ce bloc a produit 64 entrées comprimées."),
      state("Bloc 3 · rapport 128", bars("Même préfixe, cadence propre au bloc 3", "entrées", 64, [["Bloc 2 · rappel", 64, "muted"], ["Bloc 3", 2, "green"]]), "Avancer d’une couche sans allonger le préfixe. Seules les frontières 128 et 256 déclenchent une émission à ce rapport.", "Deux entrées. Le rapport 64/2 = 32 compare les nombres d’émissions pour ces deux couches."),
    ],
    insight: "Un résumé peut regrouper une quantité différente d’information. La cadence ne révèle ni la qualité de rappel ni le nombre total de lectures, qui tiennent aussi à la fenêtre et à la sélection.",
    transfer: ["Si la séquence s’arrête à 255 tokens, combien d’entrées chaque bloc a-t-il émises ?", "63 pour le rapport 4 et une pour le rapport 128. À 256, les deux atteignent une frontière."],
    indices: [1, 2, 3], inspection: 'print([256 // ratio for ratio in cfg["compress_ratios"][2:4]])',
    expected: "1 sliding\n2 compressed rapport 4\n3 compressed rapport 128\n[64, 2]",
    why: "Dans cet artefact, num_hidden_layers délimite la cible. Des champs associés au modèle de proposition ont un autre périmètre.",
  }),
  "modele-deepseek-v4-1-flash-1017": model("deepseek-v4.1-flash-1017", "1bae0e1088993b9b82de08f59de5be5a34e42170", {
    fields: "text_config.kv_source_layer_ids, index_source_layer_ids, candidate_source_layer_id et compress_ratios.",
    simple: "Pour lire une collection, on a besoin des contenus et d’une liste d’adresses. Une couche peut refaire sa liste tout en allant chercher ses contenus au même endroit.",
    realSource: ref("deepseek-v4.1-flash-1017-INFER-SRC", "Classes Attention, Indexer et SharedAttentionRuntime, sources des KV, candidats et indices."),
    application: ["Sources KV et sources d’indices du checkpoint 1017", "Parmi les 40 blocs cibles, les producteurs de KV comprimés sont 2, 8, 14 et 20. D’autres couches, dont 24, sont aussi sources d’indices. Ces deux calendriers sont explicitement séparés."],
    title: "Remonter aux producteurs des blocs 23 et 24",
    setup: "Même préfixe, même position de requête. Dans la partie de la pile étudiée, les KV comprimés du bloc 20 sont partagés. Les numéros du dessin désignent des couches. Les flèches montrent la voie globale. Chacune de ces couches lit aussi sa propre fenêtre locale de 128 tokens.",
    states: [
      state("Lecture au bloc 23", plate("1017-0", "Deux références issues du bloc 20", "Le bloc 23 lit les KV comprimés produits par 20 aux adresses sélectionnées par 20."), "Depuis le bloc 20, aucune nouvelle source KV ou source d’indices n’est intervenue avant 23.", "Le bloc 23 réutilise le contenu et la sélection associés à la source 20."),
      state("Lecture au bloc 24", plate("1017-1", "Nouvelle liste, même source de contenus", "Le bloc 24 produit de nouveaux indices et lit toujours les KV comprimés produits par 20."), "Avancer au prochain bloc source d’indices. Le bloc 20 a aussi transmis une présélection de paquets de huit positions. Le bloc 24 recalcule les scores sur cette base et retient jusqu’à 512 adresses individuelles.", "Les adresses de lecture peuvent changer sans recréer pour 24 un cache comprimé complet."),
    ],
    insight: "L’origine des contenus, celle de la présélection de candidats et celle des indices finaux constituent trois dépendances. Leur partage se lit dans la référence de cette version.",
    transfer: ["Pour le bloc 25, quelle source d’indices et quelle source KV sont les plus récentes ?", "24 pour les indices, 20 pour les KV. Le bloc 25 ne figure dans aucune de ces deux listes de producteurs."],
    indices: [20, 23, 24, 25], inspection: 'print(cfg["kv_source_layer_ids"])\nprint(cfg["index_source_layer_ids"])',
    expected: "20 compressed rapport 1 · sélection propre\n23 compressed rapport 1 · sélection réutilisée · KV du bloc d’indice 20\n24 compressed rapport 1 · sélection propre · KV du bloc d’indice 20\n25 compressed rapport 1 · sélection réutilisée · KV du bloc d’indice 20\n[2, 8, 14, 20]\n[2, 8, 14, 20, 24, 28, 32, 36]",
    why: "La comparaison des listes permet de reconstruire les dépendances sans confondre nombre de consommateurs et nombre de producteurs.",
  }),
  "modele-qwen3-8-27b": model("qwen3.8-27b", "1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0", {
    fields: "text_config.layer_types, full_attention_interval, num_key_value_heads, head_dim.",
    simple: "Certains blocs gardent un résumé qu’ils mettent à jour. D’autres ajoutent des clés et des valeurs pour chaque nouveau morceau de texte. Seule cette seconde composante est comptée ici.",
    application: ["Groupes de quatre blocs de Qwen 3.8 27B", "Sur les 64 blocs texte, 16 emplacements d’attention globale se trouvent aux indices 3, 7, …, 63. Chacun a quatre têtes KV de largeur 256. Les trois blocs précédents de chaque groupe sont Gated DeltaNet."],
    title: "Isoler les octets ajoutés par deux positions",
    setup: "Un seul préfixe sans partage. Cache logique avec K et V séparés, chacun à deux octets par composante. On observe uniquement les 16 couches globales et l’on écarte explicitement l’état GDN de ce compte.",
    states: [
      state("Un token de plus", lanes("Du premier groupe aux seize groupes", [["Blocs 0–2", "GDN", "états récurrents"], ["Bloc 3", hi("4 × 256 × 2 × 2"), "4 096 octets"], ["16 globaux", hi("65 536 octets")]]), "Pour chaque bloc global, compter quatre têtes, 256 coordonnées, deux tenseurs K/V et deux octets par nombre.", "Pour la pile, l’ajout est 64 Kio dans cette seule catégorie."),
      state("Deux tokens de plus", lanes("Doublement de la partie linéaire en longueur", [["Un global", "2 × 4 096", "8 192 octets"], ["16 globaux", hi("131 072 octets"), "128 Kio"]]), "Garder le même format et ajouter une deuxième position. Chacune a ses propres clés et valeurs.", "La partie globale double. Les mises à jour GDN suivent en parallèle une règle de stockage différente."),
    ],
    insight: "La carte dessine une alternance d’opérations d’attention et de récurrence. Le qualificatif dense des FFN renvoie à un autre axe et n’impose aucune formule unique de cache pour les 64 blocs.",
    transfer: ["Avec un octet par composante, quel ajout logique pour les deux positions, sans métadonnées ?", "64 Kio. Les quatre facteurs de géométrie restent identiques et le facteur d’octets est divisé par deux."],
    indices: [2, 3, 6, 7], inspection: 'print(cfg["full_attention_layers"] * 2 * cfg["full_kv_heads"] * cfg["full_head_dim"] * 2)',
    expected: "2 gdn\n3 full\n6 gdn\n7 full\n65536",
    why: "La précision du cache est une hypothèse de calcul indépendante de celle des poids du checkpoint.",
  }),
  "modele-qwen3-8-flash-next": model("qwen3.8-flash-next", "de4b8e4d43b917e7706784d8bb445c9af86a3540", {
    fields: "text_config.layer_types, indexer_budget, indexer_compress_ratio, num_experts_per_tok, ple_layer_ids.",
    simple: "Pour relire un passage, une couche choisit des paquets de quatre positions. Choisir les paquets du texte et choisir les experts qui transforment le token sont deux opérations successives portant sur des objets différents.",
    realSource: ref("TOPQ-SGL-BLOG", "Architecture hybride et Qwen Sparse Attention, blocs classés et tokens du bloc en cours dans le chemin cible."),
    application: ["Premier groupe de Qwen 3.8 Flash Next", "Les indices 0 à 2 sont GDN puis l’indice 3 est QSA. La carte éditeur décrit un budget de 512 microblocs, soit 2 048 tokens. Elle décrit aussi dix experts routés et un partagé par bloc MoE."],
    title: "À quelle étape le budget laisse-t-il un paquet de côté ?",
    setup: "Un préfixe commence à la première position. Au bloc QSA d’indice 3, on suit les blocs complets soumis au classement et les tokens du bloc en cours. Les deux ensembles changent quand un quatrième token complète un paquet.",
    states: [
      state("512 paquets", lanes("2 048 positions en entrée", [["Bloc 2", "GDN", "mettre à jour l’état"], ["Bloc 3", "QSA", hi("512 paquets sur 512 possibles")]]), "Diviser 2 048 positions par quatre donne exactement 512 candidats. La borne de sélection peut tous les contenir.", "Jusqu’à 2 048 positions entrent dans la lecture détaillée."),
      state("512 paquets + 3 tokens", lanes("2 051 positions en entrée", [["Blocs complets", "512 × 4", hi("2 048 positions")], ["Bloc en cours", hi("+ 3 positions")], ["Lecture cible", hi("2 051 positions")]]), "Trois nouveaux tokens n’achèvent aucun microbloc. Le chemin cible décrit par SGLang les ajoute aux positions des 512 blocs complets.", "Les 2 051 positions peuvent être lues à cette étape."),
      state("513 paquets", lanes("2 052 positions en entrée", [["Bloc 2", "GDN", "mettre à jour l’état"], ["Bloc 3", "QSA", hi("au plus 512 sur 513")]]), "Le token 2 052 achève le nouveau microbloc. Le budget de la couche reste fixé à 512 microblocs.", "Au moins un microbloc complet est exclu de la sélection, donc quatre positions de ce chemin."),
    ],
    insight: "Passer de 2 051 à 2 052 tokens peut réduire de trois le nombre de positions relues. La fin de séquence vient de rejoindre le classement des blocs complets. Le nombre d’experts routés reste dix.",
    transfer: ["Un détail est à la dernière position d’un microbloc retenu. Reçoit-il automatiquement tout le poids des quatre positions ?", "Le choix rend ce paquet accessible. Les scores d’attention au niveau des tokens décident ensuite de la répartition des poids."],
    indices: [1, 2, 3, 7], inspection: 'print(cfg["indexer_budget"] // cfg["indexer_compress_ratio"], cfg["experts_per_token"])',
    expected: "1 gdn\n2 gdn\n3 sparse\n7 sparse\n512 10",
    why: "Le champ de budget du catalogue est en tokens. Diviser par quatre le traduit dans l’unité utilisée pour la sélection.",
  }),
  "modele-gemma-4-31b-it": model("gemma-4-31b-it", "842da3794eaa0b77d5f08bae87a17459d91ff475", {
    fields: "text_config.layer_types[4:6], sliding_window, num_key_value_heads et num_global_key_value_heads.",
    simple: "Une information peut se trouver juste au-delà de la fenêtre d’une couche locale. La couche globale suivante peut la consulter directement à la même position de lecture.",
    application: ["Cinquième et sixième blocs de Gemma 4 31B IT", "La pile texte alterne cinq couches locales de fenêtre 1 024 et une globale. Les indices 4 et 5 entourent la première transition. La configuration prévoit des géométries KV distinctes pour ces deux types."],
    title: "Suivre la première position hors fenêtre",
    setup: "Texte construit de 1 030 positions numérotées depuis un. On interroge la dernière et marque la position 6. La convention de fenêtre compte la position courante parmi les 1 024.",
    states: [
      state("Indice 4 · local", lanes("Portée directe de la position 1 030", [["Historique", "1–5", hi("6 exclue", "amber"), "7–1 029", "1 030"], ["Bornes visibles", hi("7 à 1 030")]]), "Calculer le premier indice disponible, 1 030 − 1 024 + 1 = 7.", "La position 6 manque d’une place pour être directement visible."),
      state("Indice 5 · global", lanes("Même requête dans la couche suivante", [["Historique", "1–5", hi("6 admissible", "green"), "7–1 029", "1 030"], ["Bornes visibles", hi("1 à 1 030")]]), "Changer de couche en gardant la longueur. Le bloc causal global peut consulter le début du texte.", "La position 6 devient une source possible. Son coefficient dépend encore des contenus."),
    ],
    insight: "La différence porte sur l’accès direct à une position. Des voisins accessibles au bloc local peuvent déjà porter une influence indirecte de cette position ancienne.",
    transfer: ["Le même détail à la position 7 serait-il directement admissible dans les deux couches ?", "Oui. 7 est exactement le bord gauche inclus de la fenêtre locale dans cette convention."],
    indices: [4, 5, 10, 11], inspection: 'print(cfg["sliding_window"], cfg["local_kv_heads"], cfg["global_kv_heads"])',
    expected: "4 sliding\n5 full\n10 sliding\n11 full\n1024 16 4",
    why: "Lire les types et la fenêtre dans la même variante évite d’emprunter la géométrie d’une autre taille de Gemma.",
  }),
  "modele-mistral-medium-3-5": model("mistral-medium-3.5", "22b2b868a15677cfa6061277ed2f653d1349a9ab", {
    fields: "text_config.num_hidden_layers, num_attention_heads, num_key_value_heads, head_dim et sliding_window.",
    simple: "Un même token laisse une trace distincte à chaque étage du réseau. À l’intérieur d’un étage, plusieurs requêtes peuvent partager les mêmes clés et valeurs. Entre étages, on doit compter les traces de chaque couche.",
    application: ["GQA uniforme dans Mistral Medium 3.5", "La configuration fournit 88 couches, 96 requêtes, 8 têtes KV et une largeur de tête de 128. Avec sliding_window nul, la carte représente les 88 couches par le même type d’attention."],
    title: "Combien de traces pour un tour de conversation ?",
    setup: "Tour construit de 64 nouveaux tokens. Même séquence, sans partage de préfixe. On suppose K et V séparés en deux octets par composante. On compare la somme partielle après un bloc et après toute la pile.",
    states: [
      state("Après le premier bloc", lanes("Décompte pour une couche", [["Groupe KV", "96 Q ÷ 8 KV", "12 Q par KV"], ["Un token", "2 × 8 × 128 × 2", "4 096 octets"], ["64 tokens", hi("256 Kio")]]), "Multiplier clés et valeurs par le nombre de têtes KV, la largeur des têtes et la taille d’un élément.", "La première couche ajoute 256 Kio d’historique logique pour ces 64 tokens."),
      state("Après le dernier bloc", lanes("Même tour dans 88 couches", [["Couche 0", "256 Kio"], ["Couches 1–87", "87 × 256 Kio"], ["Pile", hi("22 528 Kio"), "22 Mio"]]), "Additionner les comptes des 88 couches uniformes. Le partage entre douze requêtes a déjà été pris en compte.", "Le tour ajoute 22 Mio logiques de KV pour cette séquence."),
    ],
    insight: "Aucune mesure de service n’intervient ici. Changer la précision du cache, la réplication ou l’allocation en pages transforme le lien entre ce calcul logique et la mémoire matérielle.",
    transfer: ["Si une seule requête de plus est ajoutée au lot, peut-on annoncer 22 Mio de plus ?", "Seulement si cette autre séquence apporte elle aussi 64 nouveaux tokens dans les mêmes conditions. Une requête et un token sont des unités différentes."],
    indices: [0, 1, 86, 87], inspection: 'size = 64 * cfg["layers"] * 2 * cfg["num_key_value_heads"] * cfg["head_dim"] * 2\nprint(size // 2**20, "Mio")',
    expected: "0 full\n1 full\n86 full\n87 full\n22 Mio",
    why: "Cette carte uniforme est déduite des champs globaux de la configuration. Les 88 couches n’ont pas une liste individuelle explicite dans cet artefact.",
  }),
  "modele-mistral-large-4": model("mistral-large-4", "af26e7869af601441d5cdf75a1272469ddc3d059", {
    fields: "text_config.indexer_types[35:40], kv_source_layers et no_rope_layers.",
    simple: "Deux index établis par des lecteurs différents peuvent pointer dans la même collection. Les blocs 35 et 39 permettent de voir séparément qui a écrit le contenu et qui choisit les entrées à relire.",
    application: ["Partage des KV dans Mistral Large 4", "À l’indice 39, l’entrée kv_source_layers vaut 35 et indexer_types vaut full. Le bloc 39 établit une sélection propre sur des KV dont le producteur est le bloc 35."],
    title: "Comparer deux lecteurs de la même banque",
    setup: "On suit une seule position dans deux blocs NoPE. Les listes d’adresses dessinées sont un exemple construit à deux places pour illustrer l’indépendance des objets. Le vrai budget configuré est 2 048.",
    states: [
      state("Indice 35", lanes("Le bloc fabrique une liste et son contenu KV", [["Contenus", hi("banque KV₃₅")], ["Liste propre L₃₅", "4", "9"], ["Lecture", "KV₃₅[4]", "KV₃₅[9]"]]), "Les positions sélectionnées désignent des entrées dans le contenu du bloc producteur.", "Le bloc 35 peut lire sa propre banque à l’aide de sa sélection."),
      state("Indice 39", lanes("Un autre bloc choisit dans la même banque", [["Contenus", hi("banque KV₃₅")], ["Liste propre L₃₉", "4", hi("12")], ["Lecture", "KV₃₅[4]", hi("KV₃₅[12]")]]), "Changer de lecteur. La nouvelle liste est calculée au bloc 39, dont le pointeur KV revient vers 35.", "Dans le dessin, la seconde adresse change mais le producteur des contenus reste 35."),
    ],
    insight: "La réutilisation d’une banque réduit le nombre de producteurs à prendre en compte. Les sélections propres et les champs positionnels doivent être lus indépendamment de ce partage.",
    transfer: ["Si les deux listes contiennent exactement les mêmes adresses, les sorties des blocs sont-elles nécessairement égales ?", "Les requêtes et les opérations propres aux couches peuvent différer. Des adresses identiques ne fixent pas les poids de lecture ni toute la sortie."],
    indices: [35, 38, 39, 43], inspection: 'print(cfg["layers"], cfg["index_topk"])',
    expected: "35 sparse NoPE · sélection propre\n38 sparse sélection réutilisée\n39 sparse NoPE · sélection propre · KV du bloc d’indice 35\n43 sparse NoPE · sélection propre · KV du bloc d’indice 35\n72 2048",
    why: "Les annotations rendent visibles les deux calendriers que masquerait le seul libellé indexed_attention.",
  }),
  "modele-muse-glimmer-30b": model("muse-glimmer-30b", "cec94fcfd6512f2cfe708138c32533b346ea4f69", {
    fields: "text_config.layer_types, layer_rope_theta, num_attention_heads, num_key_value_heads, head_dim et sliding_window.",
    simple: "Un lecteur proche utilise la distance et un petit voisinage, puis un lecteur global peut examiner un passage plus ancien. Les deux utilisent ici deux collections de clés et valeurs pour 32 requêtes.",
    application: ["Motif local–local–local–global de Muse Glimmer 30B", "Dans le réseau texte épinglé, le bloc d’indice 2 est local avec RoPE et l’indice 3 est global sans RoPE. La fenêtre locale vaut 2 048 positions et le motif se répète treize fois."],
    title: "Lire une annotation située 2 048 positions plus tôt",
    setup: "On marque la position 1 d’un texte de 2 049 positions. La requête se trouve à la dernière position. Convention pédagogique de fenêtre causale incluant la position courante.",
    states: [
      state("Bloc 2 · local", lanes("Portée et traitement de la position", [["Pos. 1", hi("hors fenêtre", "amber")], ["Pos. 2–2 049", "2 048 visibles"], ["Q et K", "rotation RoPE"]]), "Le bord gauche est 2 049 − 2 048 + 1 = 2. La première position sort de la lecture directe.", "Le chemin local lit au plus 2 048 positions avec son encodage rotatif."),
      state("Bloc 3 · global", lanes("Même requête au quatrième bloc", [["Pos. 1", hi("visible", "green")], ["Pos. 1–2 049", "2 049 visibles"], ["Q et K", "sans rotation"]]), "Le type de couche change de local à global. La configuration associe à ce bloc une valeur nulle de layer_rope_theta.", "Le bloc peut accéder à l’annotation ancienne. Il la compare via le contenu des états déjà contextualisés."),
    ],
    insight: "Les deux changements de cette transition sont liés par le checkpoint. Cette comparaison de couches ne permet pas d’attribuer un éventuel écart de qualité à la fenêtre seule ou à RoPE seul.",
    transfer: ["À la position 2 048, l’annotation en position 1 est-elle déjà hors fenêtre locale ?", "Non. L’intervalle inclus va de 1 à 2 048. La sortie de fenêtre se produit au pas suivant."],
    indices: [2, 3, 6, 7], inspection: 'print(cfg["sliding_layer_rope_theta"], cfg["full_layer_rope_theta"], cfg["attention_heads"] // cfg["kv_heads"])',
    expected: "2 sliding\n3 full NoPE\n6 sliding\n7 full NoPE\n500000.0 0 16",
    why: "Les réglages viennent du réseau texte cible. Le ratio 16 indique les requêtes qui partagent chaque tête KV.",
  }),
  "modele-inkling-2-mini": model("inkling-2-mini", "fcd43a4241eb71e9f56f5f4d4bb125438cc613d9", {
    fields: "text_config.num_hidden_layers, local_layer_ids, loop_config, sliding_window_size et mtp_config.",
    simple: "Stocker 24 couches ne signifie pas exécuter 24 couches. Si le cœur de 12 couches tourne trois fois avec des caches distincts, le volume des poids reste petit mais le nombre de visites et de caches KV double pour les couches globales.",
    application: ["Cœur bouclé d’Inkling 2 Mini", "Les 24 couches physiques (prélude 0–5, cœur 6–17, coda 18–23) ne contiennent que 4 couches globales (5, 11, 17, 23). Répéter le cœur trois fois porte la pile logique à 48 visites : 8 globales et 40 fenêtres glissantes de 1 024 tokens."],
    title: "Distinguer couches physiques et caches KV logiques",
    setup: "Séquence de 1 048 576 tokens (1M), caches non partagés entre passes, KV en BF16 (2 octets), 8 têtes KV de dimension 128 (4 Kio par token et par couche). On compare le calcul naïf sur les 24 couches physiques au calcul théorique sur les 48 visites logiques.",
    states: [
      state("Vue physique · 24 couches", lanes("Si l’on oubliait le bouclage 3×", [["Globales", "4 couches (#5, 11, 17, 23)", "16 Kio/tok → 16 Gio"], ["Glissantes", "20 couches (W=1 024)", "80 Mio"], ["Total naïf", hi("16,08 Gio", "amber")]]), "Multiplier 4 globales × 4 Kio × 1M tokens et 20 glissantes × 4 Kio × 1 024.", "Ce calcul pédagogique ignore les trois passes du cœur. Il sert de comparaison avec le dépliage logique."),
      state("Vue logique · 48 visites", lanes("Avec 3 passes séparées du cœur 6–17", [["Globales", "1 + 3×2 + 1 = 8 couches", hi("32 Kio/tok → 32 Gio", "green")], ["Glissantes", "5 + 3×10 + 5 = 40 couches", "160 Mio"], ["Total logique", hi("32,16 Gio")]]), "Chaque passe du cœur alloue son propre cache KV et son état de convolution courte.", "La réutilisation des poids ne supprime aucune des 48 visites. La latence dépend aussi des noyaux et de la charge."),
    ],
    insight: "Le bouclage réduit les poids physiques, tandis que le dépliage logique augmente le nombre de visites et de caches décrits par la configuration. Pour une configuration SGLang multi-GPU, le rapport signale EP = TP comme contrainte à vérifier avec l'image et le moteur réellement installés, car les échelles NVFP4 des experts ne se découpent pas automatiquement en TP.",
    transfer: ["Pourquoi le brouillon DSpark intégré lit-il l’indice logique 48 alors que le modèle n’a que 24 couches physiques ?", "Parce que 6 (prélude) + 3 × 12 (trois passes du cœur) + 6 (coda) = 48 visites logiques ; les indices 5, 23 et 41 marquent des entrées de visite et 48 désigne la sortie normalisée après la dernière visite, d’indice 47."],
    indices: [4, 5, 11, 17, 23], inspection: 'print(cfg["loop_passes"], cfg["logical_layer_visits"], cfg["routed_experts"], cfg["experts_per_token"])',
    expected: "4 sliding\n5 full\n11 full\n17 full\n23 full\n3 48 128 8",
    why: "Vérifier local_layer_ids et loop_config ensemble évite de confondre couches stockées et visites logiques.",
  }),
  "modele-gpt-oss-120b": model("gpt-oss-120b", "b5c939de8f754692c1647ca79fbf85e8c1e70f8a", {
    fields: "layer_types, sliding_window, num_attention_heads, num_key_value_heads, head_dim, num_local_experts et num_experts_per_tok.",
    simple: "GPT-oss alterne des fenêtres de 128 positions et des couches globales. Son routeur MoE et ses têtes KV répondent à deux questions différentes : quelles branches calculent, puis quelles positions sont relues.",
    application: ["Fenêtre et routage de gpt-oss-120b", "Les indices pairs 0 à 34 sont sliding et les indices impairs full. Chaque token active quatre experts parmi 128 ; les 64 requêtes partagent huit têtes KV."],
    title: "Comparer deux positions à la frontière de la fenêtre",
    setup: "On place une requête en position 129. La couche 0 conserve une fenêtre causale de 128 positions ; la couche 1 lit l’historique causal complet.",
    states: [
      state("Bloc 0 · sliding", lanes("Fenêtre de 128 positions", [["Bord gauche", hi("2", "amber")], ["Positions visibles", "2…129"], ["Position 1", "exclue"]]), "Le bord vaut 129 − 128 + 1 = 2. La position 1 n’est plus directement admissible dans la couche locale.", "Le mécanisme local borne la lecture de cette couche."),
      state("Bloc 1 · full", lanes("Même requête dans une couche globale", [["Bord gauche", hi("1", "green")], ["Positions visibles", "1…129"], ["Routeur", "4 experts / 128"]]), "La couche full peut relire la position 1. Le routeur sélectionne ensuite quatre experts du FFN, indépendamment de cette fenêtre.", "La portée d’attention et le routage d’experts sont deux dimensions de la configuration."),
    ],
    insight: "Une couche globale voisine peut relire un passage que la couche sliding vient d’écarter. Ce parcours décrit la configuration, sans mesure de latence.",
    transfer: ["Le top-4 du routeur choisit-il les positions du contexte ?", "Non. Il choisit quatre experts du FFN parmi 128. Les positions sont sélectionnées par l’attention et son masque de fenêtre."],
    indices: [0, 1, 2, 3], inspection: 'print(cfg["sliding_window"], cfg["routed_experts"], cfg["experts_per_token"])',
    expected: "0 sliding\n1 full\n2 sliding\n3 full\n128 128 4",
    why: "Le motif pair–impair et les trois champs de cardinalité rendent visibles les deux sélections distinctes.",
  }),
  "modele-mistral-small-4": model("mistral-small-4", "7ecb947bde3885a67436a956c76681660eb32456", {
    fields: "vision_config.num_hidden_layers, spatial_merge_size, text_config.num_hidden_layers, kv_lora_rank, qk_rope_head_dim, n_routed_experts et num_experts_per_tok.",
    simple: "Mistral Small 4 combine un chemin Pixtral pour les images avec 36 blocs texte MLA-MoE. La taille du cache latent et le routage sont des propriétés distinctes du passage vision.",
    application: ["Passage image puis texte de Mistral Small 4", "Les 24 blocs visuels encodent les patches. Après regroupement 2 × 2 et projection, leurs représentations rejoignent la séquence des 36 couches texte. Chaque bloc active quatre experts routés et un expert partagé."],
    title: "Compter les représentations avant le premier bloc texte",
    setup: "On compare deux images carrées sans redimensionnement. Un patch mesure 14 × 14 pixels. Le regroupement spatial associe quatre patches voisins en un carré de 2 × 2. On exclut les éventuels marqueurs de format.",
    states: [
      state("Image de 224 × 224", lanes("Grille de 16 × 16 patches", [["Patches", "224 ÷ 14 = 16 par côté"], ["Groupes", "16 ÷ 2 = 8 par côté"], ["Représentations", hi("8 × 8 = 64")]]), "Compter les patches sur les deux axes puis grouper les représentations par carrés.", "Les 256 patches donnent 64 représentations à projeter."),
      state("Image de 448 × 448", lanes("Grille de 32 × 32 patches", [["Patches", "448 ÷ 14 = 32 par côté"], ["Groupes", "32 ÷ 2 = 16 par côté"], ["Représentations", hi("16 × 16 = 256")]]), "Doubler la hauteur et la largeur, à taille de patch et facteur de regroupement constants.", "Les 1 024 patches donnent 256 représentations. Le nombre de positions visuelles a quadruplé."),
    ],
    insight: "Le nombre de positions dépend de la résolution traitée. Le nombre de couches du tronc et la largeur de chaque entrée MLA restent inchangés.",
    transfer: ["Quelle charge KV brute représente la grille de 64 positions en BF16 ?", "Pour une entrée comprimée de 256 + 64 éléments par couche, on obtient 64 × 36 × 320 × 2 = 1 474 560 octets, soit 1 440 Kio. Les autres tokens et la pagination s’ajoutent."],
    indices: [0, 1, 2, 35], inspection: 'print(cfg["vision_layers"], cfg["spatial_merge_size"], cfg["latent_cache_elements_per_layer"], cfg["n_routed_experts"], cfg["num_experts_per_tok"])',
    expected: "0 full\n1 full\n2 full\n35 full\n24 2 320 128 4",
    why: "La sortie vérifie séparément les chemins vision, cache latent et routage texte.",
  }),
  "modele-nemotron-3-super-120b-a12b": model("nemotron-3-super-120b-a12b", "2dc98e2afe4face0e4ce40972a915c45368bd34a", {
    fields: "hybrid_override_pattern, mamba_num_heads, mamba_head_dim, ssm_state_size, mamba_ssm_cache_dtype, num_key_value_heads, head_dim et num_experts_per_tok.",
    simple: "Nemotron 3 Super alterne Mamba-2, LatentMoE et huit attentions globales. La taille d’un état récurrent est fixe. Le cache KV augmente avec la longueur du contexte.",
    application: ["Carte hybride de Nemotron 3 Super 120B", "La pile compte 88 blocs, dont 40 Mamba-2, 40 LatentMoE et 8 attentions. Le routeur active 22 experts parmi 512 dans les blocs LatentMoE."],
    title: "Séparer un état fixe d’un cache croissant",
    setup: "On suit un token aux indices 0, 1 et 7, puis compare la géométrie des huit couches attention au type de cache Mamba-2 déclaré.",
    states: [
      state("Extrait de la pile", lanes("Trois blocs choisis dans la pile", [["Bloc 0", hi("Mamba-2", "accent"), "état SSM"], ["Bloc 1", hi("LatentMoE", "amber"), "22 / 512"], ["Bloc 7", hi("Attention", "green"), "2 têtes KV"]]), "Les trois blocs manipulent des mémoires différentes. Un seul token met à jour les trois branches, mais seule l’attention écrit une entrée de KV proportionnelle au contexte.", "Le champ de dtype Mamba-2 s’applique à son état récurrent."),
      state("Cache des attentions", lanes("Calcul BF16 de contrôle", [["Par couche", "2 × 2 × 128 × 2", hi("1 024 octets")], ["Huit couches", "8 × 1 024", hi("8 Kio / token")]]), "Ce calcul de référence porte sur les K et V des huit couches attention. L’indexeur, les pages et l’état Mamba-2 sont exclus.", "Une allocation de moteur demande les formats et buffers réellement utilisés."),
    ],
    insight: "Le nombre total de paramètres ne donne pas directement le nombre de couches qui écrivent du KV.",
    transfer: ["Les blocs Mamba-2 ajoutent-ils 1 024 octets de KV par token ?", "Non. Ils mettent à jour un état récurrent de taille fixe. Le calcul de 1 024 octets concerne une couche attention en BF16."],
    indices: [0, 1, 7, 16], inspection: 'print(cfg["attention_layer_ids"], cfg["routed_experts"], cfg["experts_per_token"])',
    expected: "0 mamba\n1 moe\n7 full\n16 full\n[7, 16, 25, 36, 47, 58, 69, 78] 512 22",
    why: "Les positions publiées et le routage rendent vérifiable le motif hybride sans extrapoler des positions voisines.",
  }),
  "modele-nemotron-3-ultra-550b-a55b": model("nemotron-3-ultra-550b-a55b", "77df655d5e9f8362164ed14dd8b48f8bce657498", {
    fields: "layers_block_type, mamba_num_heads, mamba_head_dim, ssm_state_size, num_key_value_heads, head_dim, mamba_ssm_cache_dtype, n_routed_experts et num_experts_per_tok.",
    simple: "Nemotron 3 Ultra compte 108 blocs, mais douze seulement sont des attentions globales. Les blocs Mamba-2 gardent un état récurrent, tandis que LatentMoE réduit les experts dans un espace latent.",
    application: ["Douze producteurs de KV dans Nemotron 3 Ultra", "Les indices [7, 14, 23, 32, 39, 48, 57, 64, 73, 82, 89, 98] portent l’attention. Les 48 blocs Mamba-2 et les 48 LatentMoE ont d’autres états."],
    title: "Vérifier le cache sans compter les 108 blocs",
    setup: "On utilise les douze indices d’attention et la géométrie de deux têtes KV de dimension 128. La dernière zone de la pile ne contient plus d’attention.",
    states: [
      state("Producteurs de KV", matrix("Géométrie par couche attention", ["Calcul", "Résultat", "Périmètre"], [["K et V", "2 × 2 × 128", "512 éléments", "par couche"], ["BF16", "512 × 2 octets", "1 024 octets", "par couche"], ["12 couches", "12 × 1 024", hi("12 Kio / token"), "attention"]]), "Les 12 couches attention écrivent du KV. Les 96 autres blocs ne doivent pas être ajoutés à ce sous-total.", "Les états Mamba-2 et les structures MoE exigent un compte séparé."),
      state("LatentMoE", lanes("Un token dans un bloc expert", [["Projection", "8 192 → 2 048"], ["Route", hi("22 / 512")], ["Expert partagé", "8 192 → 10 240 → 8 192"]]), "Le chemin latent réduit la largeur des experts routés. La branche partagée conserve la largeur complète.", "Ce chemin décrit des formes de tenseurs, pas un débit mesuré."),
    ],
    insight: "Le cache KV croît dans douze couches globales, alors que le nombre de paramètres inclut les experts qui ne sont pas tous actifs pour chaque token.",
    transfer: ["Les 108 blocs écrivent-ils tous une entrée de KV ?", "Non. Les indices d’attention en listent douze. Les blocs Mamba-2 et LatentMoE utilisent respectivement un état récurrent et des experts."],
    indices: [7, 14, 23, 98], inspection: 'print(cfg["attention_layer_ids"], cfg["num_key_value_heads"], cfg["head_dim"], cfg["routed_experts"], cfg["experts_per_token"])',
    expected: "7 full\n14 full\n23 full\n98 full\n[7, 14, 23, 32, 39, 48, 57, 64, 73, 82, 89, 98] 2 128 512 22",
    why: "L’extrait couvre les premières et dernières attentions afin de vérifier qu’aucune couche globale n’est ajoutée par voisinage.",
  }),
  "modele-qwen4-35b-a3b": model("qwen4-35b-a3b", "c93e56b88723044caa5fb44d752795e41f7a0cc8", {
    fields: "text_config.layer_types, full_attention_interval, num_key_value_heads, head_dim, indexer_budget et ple_layer_ids.",
    simple: "Pour loger un contexte d’un million de tokens sur un seul GPU, Qwen4 35B A3B combine trois leviers indépendants : 30 couches récurrentes à taille fixe, la déportation de la table PLE en RAM hôte et la quantification NVFP4 native du cache KV des 10 couches QSA.",
    application: ["Hybride GDN/QSA et KV NVFP4 de Qwen4 35B A3B", "Sur 40 couches, seuls les 10 indices 3, 7, …, 39 conservent un cache KV croissant (2 têtes KV, dimension 256). Les 30 couches GDN maintiennent un état matriciel fixe (60 Mio en FP32 ou 30 Mio en BF16)."],
    title: "Calculer le volume KV pour 1 048 576 positions",
    setup: "Une séquence complète de 1 048 576 tokens sur les 10 couches QSA (2 têtes KV, dimension 256). On compare le cache KV en BF16 (2 octets) au mode NVFP4 entraîné par QAT (4,5 bits idéaux = 0,5625 octet, hors indexeur FP8 et fragmentation).",
    states: [
      state("Cache KV BF16", lanes("10 couches QSA · 2 octets par scalaire", [["Par token", "10 × 2 × 2 × 256 × 2", "20 Kio/tok"], ["À 1M tokens", hi("20,0 Gio", "amber")], ["GDN (30 couches)", "60 Mio FP32 fixes"]]), "Multiplier 10 couches par 2 (K,V), 2 têtes KV, 256 dimensions et 2 octets.", "Ces 20 Gio correspondent uniquement aux clés et valeurs des dix couches QSA."),
      state("Cache KV NVFP4 (QAT)", lanes("Même géométrie · 4,5 bits idéaux par élément", [["Par token", "10 × 2 × 2 × 256 × 0,5625", hi("5,625 Kio/tok", "green")], ["À 1M tokens", hi("~5,63 Gio", "green"), "+ ~320 Mio indexeur FP8"], ["Rapport", "3,56× plus compact que BF16"]]), "La taille NVFP4 (4 bits E2M1 + 8/16 bits d’échelle E4M3) divise le cache QSA par ~3,56 tout en gardant l’indexeur en FP8.", "Le gain théorique sur le KV est de 20 − 5,625 = 14,375 Gio. La mémoire réellement disponible dépend aussi des poids, des états et du moteur."),
    ],
    insight: "Le GPU n’est plus seul en jeu : huit réplicas TP1 indépendants multiplieraient la table PLE en RAM hôte (8 × 20,5 Go = ~164 Go en FP8 sans partage), sous cette hypothèse de placement. Qwen4MoeForConditionalGeneration reste hors des tags stables vLLM v0.35.0 et SGLang v1.0.0 dans la vérification datée du catalogue.",
    transfer: ["Passer en cache KV NVFP4 réduit-il la taille de l’état récurrent des 30 couches GDN ?", "Non d'après les champs séparés de cette configuration. Le flag --kv-cache-dtype nvfp4 concerne les 10 couches QSA ; l’état GDN dépend de son propre type (mamba_ssm_dtype, FP32 ou BF16)."],
    indices: [1, 2, 3, 7, 39], inspection: 'print(cfg["indexer_budget"] // cfg["indexer_compress_ratio"], cfg["routed_experts"], cfg["experts_per_token"], cfg["max_position_embeddings"])',
    expected: "1 gdn\n2 gdn\n3 sparse sélection propre\n7 sparse sélection propre\n39 sparse sélection propre\n512 256 8 1048576",
    why: "Le rythme 3:1 place QSA aux indices multiples de 4 moins un, et le budget 2 048 correspond bien à 512 microblocs de 4 tokens.",
  }),
}
