import type { Lesson, Purpose } from "../types"
import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"

const moteur = "llama-cpp"
const format = "gguf"

const release = { id: "ACA-EDGE-LLAMA-RELEASE", at: "Version stable v1.1.1 du 4 décembre 2026, commit 1579b02545274244eb159d204218d8dfab37baf0." }
const binaire = { id: "ACA-EDGE-LLAMA-BUILD", at: "Build b12977 du même commit, archive officielle macOS arm64 et identité affichée par --version." }
const interfaceCli = { id: "ACA-EDGE-LLAMA-CLI", at: "Guide de llama-completion, mode de complétion brute et options --device, -ngl, --no-kv-offload, --no-op-offload, --perf et --verbosity." }
const placement = { id: "ACA-EDGE-LLAMA-PLACE", at: "llama_model::load_tensors, calcul de i_gpu_start, affectation de l’entrée, des blocs numérotés et de la sortie, liste de tampons de repli." }
const fusion = { id: "ACA-EDGE-LLAMA-FUSION", at: "llama_context::resolve_fused_ops, réservation d’un graphe d’essai, comparaison des périphériques du bloc et de l’opération, désactivation de la fusion automatique en cas d’écart." }
const boucle = { id: "ACA-EDGE-LLAMA-LOOP", at: "Exemple simple.cpp, préparation du lot du prompt puis boucle de traitement, échantillonnage et réinjection d’un token." }
const memoire = { id: "ACA-EDGE-LLAMA-KV", at: "Constructeur llama_kv_cache, dimensions K et V de chaque couche, sélection du tampon selon offload et allocation du cache." }
const mesure = { id: "ACA-EDGE-LLAMA-BENCH", at: "Guide de llama-bench, tests pp, tg et pg, profondeur initiale -d, répétitions et exclusions du chronométrage." }
const spec = { id: "ACA-EDGE-GGUF-SPEC", at: "Spécification GGUF v3 de ggml v1.2.0, sections File Structure, Standardized Key-Value Pairs et métadonnées du tokenizer." }
const specimen = { id: "ACA-EDGE-GGUF-STORIES", at: "Fichier de test tinyllamas/stories260K.gguf de ggml-org/models-moved, révision 499bc8821c6b12b4e53c5bffcb21ec206f212d81. En-tête, vocabulaire et 48 descripteurs du fichier de 1 185 376 octets." }
const conversion = { id: "ACA-EDGE-GGUF-CONVERT", at: "Guide llama-quantize, sections Prepare the input GGUF file, Quantize the GGUF et conversion des composants multimodaux." }
const quant = { id: "ACA-EDGE-GGUF-QUANT", at: "tensor_allows_quantization, tensor_type_fallback et llama_tensor_get_type_impl, sélection des matrices, largeurs admissibles et choix de types par la recette Q4_K_M." }
const blocQ8 = { id: "ACA-EDGE-GGUF-Q8", at: "Définition de block_q8_0, constante QK8_0 et contrôle statique de la taille du bloc." }
const lecteur = { id: "ACA-EDGE-GGUF-READER", at: "GGUFReader et _build_tensors, position de la zone de données, dimensions, octets encodés et position absolue de chaque tenseur." }
const plateforme = { id: "KS", at: "KServe, rôle de la plateforme de service et intégration des runtimes sur Kubernetes." }

export const lessons: Lesson[] = [
  {
    id: moteur, chapter: "plateforme", title: "llama.cpp, du fichier au prochain token",
    question: "Que déplace l’option -ngl quand un modèle passe du CPU au GPU ?",
    definition: "llama.cpp est un moteur d’inférence en C et C++. Son chargeur lit les poids et la configuration d’une architecture reconnue dans un fichier GGUF. Pour traiter une entrée, il construit un graphe de calcul. La bibliothèque ggml fournit les implémentations des opérations pour le CPU et pour des accélérateurs, par exemple Metal sur un GPU Apple ou CUDA sur un GPU NVIDIA. Le programme llama-completion permet de suivre une génération locale depuis le terminal.",
    steps: [
      { label: "Identifier le calcul disponible", detail: "Relever la révision du fichier, la version du binaire et les périphériques que --list-devices énumère. Une puce peut contenir un CPU, un GPU et un NPU. Chaque backend doit avoir été construit pour la cible et savoir exécuter les opérations, formes et types demandés. Sur le Mac du cas documenté, MTL0 désigne le GPU Apple.", lesson: format },
      { label: "Placer les poids", detail: "L’option -ngl N fixe combien de couches peuvent recevoir des tampons GPU. Dans le chargeur v1.1.1 étudié, les blocs et la sortie forment une suite, et N sélectionne ses dernières positions. L’entrée garde le CPU comme emplacement préféré. Avec cinq blocs, -ngl 2 vise le bloc d’indice 4 et la sortie. Les options auto et all existent aussi. L’affectation exacte dépend des périphériques et des tampons compatibles." },
      { label: "Allouer le contexte", detail: "Les poids restent disponibles entre deux tokens. Le cache des clés et valeurs conserve l’historique d’attention de la séquence. Sa capacité dépend du contexte réservé, des dimensions des têtes et du type du cache. Les tampons de calcul servent aux résultats intermédiaires. --no-kv-offload permet ici de garder le cache en mémoire CPU même si certains poids vont sur le GPU.", lesson: "cache-kv" },
      { label: "Calculer les scores", detail: "Le tokenizer convertit le texte en identifiants. Le préremplissage traite les positions du prompt, éventuellement par lots, enregistre leur historique et fournit les scores du premier token de sortie. Ensuite, le décodage ordinaire d’une seule séquence réinjecte à chaque pas le dernier token choisi. La dépendance entre deux choix successifs limite leur parallélisation.", lesson: "decode" },
      { label: "Comparer deux charges", detail: "llama-bench propose pp pour le traitement d’un prompt et tg pour des pas de génération. Mesurer chaque phase avec le même fichier, la même profondeur initiale de contexte, les mêmes tailles de lot, threads et répétitions. La tokenisation et l’échantillonnage sont exclus de ces deux débits. Pour un lecteur qui attend une réponse, mesurer aussi le délai du premier token et l’intervalle entre les suivants.", lesson: "prefill" },
    ],
    example: "Avec le fichier stories260K.gguf, « Once upon a time » donne cinq tokens, début de séquence compris. En sélection gloutonne, la virgule vient des scores du préremplissage. Sept évaluations supplémentaires suffisent pour afficher huit tokens de sortie, jusqu’à « girl », dont l’écriture se décompose en trois tokens.",
    caveat: "Sur un GPU dédié, déplacer des poids consomme de la mémoire vidéo et un changement de périphérique peut entraîner des copies. Sur Apple silicon, CPU et GPU partagent la mémoire physique et peuvent utiliser des tampons et des synchronisations distincts. L’essai local décrit un Mac et une requête. Dans le cluster de l’atlas, KServe est obligatoire avec vLLM ou SGLang comme moteur. Le type de ressource et l’intégration installés restent à identifier.",
    aliases: ["llama.cpp", "llama-completion", "llama-bench", "ggml", "CPU", "GPU offload", "-ngl", "Metal", "inférence locale", "prompt processing", "token generation"],
    related: [format, "npu", "prefill", "decode", "cache-kv", "kserve", "vllm", "sglang"],
    sources: [release, binaire, interfaceCli, placement, fusion, boucle, memoire, mesure, specimen, plateforme],
  },
  {
    id: format, chapter: "plateforme", title: "GGUF, lire les poids et leur format",
    question: "Comment retrouver une matrice précise dans le fichier, puis expliquer pourquoi sa taille change ?",
    definition: "GGUF est un format binaire de distribution de modèles. Il associe des métadonnées typées, un descripteur pour chaque tenseur et une zone d’octets qui contient leurs valeurs encodées. Le lecteur peut localiser un tenseur sans décoder tous ceux qui le précèdent. Un fichier GGUF peut contenir des poids flottants, quantifiés ou un mélange. Le moteur doit connaître l’architecture décrite et les types utilisés dans ses opérations.",
    steps: [
      { label: "Convertir la source", detail: "Pour une architecture prise en charge, convert_hf_to_gguf.py lit un répertoire comprenant les poids du checkpoint, sa configuration et son tokenizer. Le convertisseur associe les noms et dispositions de tenseurs attendus par ggml et écrit les métadonnées nécessaires. Par exemple, --outtype f16 choisit une représentation de base en demi-précision qui peut déjà arrondir certaines valeurs. Conserver la révision exacte de la source et du convertisseur.", lesson: "safetensors" },
      { label: "Lire le préambule", detail: "En GGUF v3, les quatre premiers octets valent GGUF. Viennent la version sur quatre octets, puis le nombre de tenseurs et le nombre de paires de métadonnées, chacun sur huit octets. Ces 24 octets fixes précèdent les paires clé-valeur de longueur variable. Le cas étudié est en petit-boutiste, c’est-à-dire que l’octet de poids faible d’un entier vient en premier." },
      { label: "Retrouver les données", detail: "Chaque descripteur donne le nom du tenseur, son nombre de dimensions, leurs tailles, son type ggml et son déplacement en octets depuis le début de la zone des données. Le lecteur arrondit la fin de la table des descripteurs au prochain multiple de l’alignement, 32 octets par défaut. Ajouter le déplacement à cette base donne la position dans le fichier. L’organisation se prête au chargement par projection mémoire, appelé mmap." },
      { label: "Changer l’encodage des poids", detail: "À partir d’un GGUF de haute précision, llama-quantize peut réécrire les matrices dans un format par blocs. En Q8_0, chaque groupe de 32 poids partage une échelle en demi-précision et contient 32 codes entiers signés de huit bits. Un poids reconstruit vaut échelle × code. L’arrondi peut modifier les scores du modèle. La conversion du checkpoint et le choix d’un encodage quantifié sont deux décisions distinctes, même lorsqu’un convertisseur propose les deux.", lesson: "echelle" },
      { label: "Vérifier l’export produit", detail: "Chercher le type réel de chaque tenseur dans son descripteur. general.file_type résume l’encodage dominant et peut être absent. Par exemple, la recette Q4_K_M de ce quantificateur peut attribuer le type Q6_K à certaines matrices. Contrôler aussi le tokenizer, le gabarit de dialogue, les morceaux d’un modèle réparti et l’éventuel projecteur d’image. Puis tester le chargement, la qualité sur la tâche et les ressources au contexte visé.", lesson: moteur },
    ],
    example: "Dans le fichier de test d’origine, les 48 tenseurs sont en F32. Demander Q8_0 à llama-quantize b12977 donne 48 tenseurs dont 32 en Q8_0, cinq en F16 et onze en F32. La matrice de requêtes du premier bloc comporte toujours 64 × 64 poids. Ses données passent de 16 384 à 4 352 octets.",
    caveat: "La taille sur disque inclut métadonnées, descripteurs et remplissage. La mémoire d’exécution dépend aussi du cache, des tampons, des représentations préparées par le backend et des pages effectivement résidentes. Pour un NPU ou pour une image de vLLM ou SGLang sous KServe, vérifier séparément le chargeur, l’architecture et les noyaux disponibles pour cet export.",
    aliases: ["GGUF", "GGUF v3", "ggml", "Q8_0", "Q4_K_M", "llama-quantize", "convert_hf_to_gguf.py", "mmap", "format de modèle", "descripteur de tenseur", "alignement"],
    related: [moteur, "safetensors", "configuration-modele", "revision-modele", "echelle", "int4", "qnn"],
    sources: [spec, specimen, lecteur, conversion, quant, blocQ8, binaire],
  },
]

export const purposes: Record<string, Purpose> = {
  [moteur]: {
    why: "Un portable peut disposer à la fois de mémoire pour les poids et de plusieurs unités de calcul. llama.cpp permet d’y exécuter un modèle compatible et d’observer quelles parties du modèle son chargeur confie à chaque périphérique.",
    use: "Sur le petit modèle à cinq blocs, demander deux couches GPU puis lire les affectations explique pourquoi le bloc 3 reste sur CPU. Le second emplacement GPU revient à la projection qui produit les scores du vocabulaire.",
    source: placement.id,
  },
  [format]: {
    why: "Deux fichiers portant le même nom de modèle peuvent occuper des volumes différents et demander des noyaux de calcul différents. GGUF permet de retrouver, pour un poids précis, sa forme, son type et les octets qui le représentent.",
    use: "Pour budgéter la matrice blk.0.attn_q.weight du fichier Q8_0 de l’atelier, compter 128 blocs de 34 octets. Cela explique les 4 352 octets de données et permet de les distinguer de l’espace réservé au cache pendant la génération.",
    source: spec.id,
  },
}

function emplacement(metal: boolean): Visual {
  const cible = metal ? "GPU Metal" : "CPU"
  return {
    kind: "graph", title: metal ? "Deux positions reçoivent des poids sur Metal" : "Les poids des cinq blocs et de la sortie sont sur CPU",
    nodes: [
      { id: "entree", label: "Entrée CPU", column: 0, row: 0 },
      { id: "debut", label: "Blocs 0 à 3 CPU", column: 1, row: 0 },
      { id: "fin", label: "Poids bloc 4 · " + cible, column: 2, row: 0, tone: metal ? "green" : "accent" },
      { id: "sortie", label: "Poids sortie · " + cible, column: 3, row: 0, tone: metal ? "green" : "accent" },
    ],
    edges: [{ from: "entree", to: "debut" }, { from: "debut", to: "fin" }, { from: "fin", to: "sortie" }],
  }
}

function octetsParTenseur(quantifie: boolean): Visual {
  return {
    kind: "bars", title: quantifie ? "Une même recette produit trois types de tenseurs" : "Chaque valeur de ces trois tenseurs occupe quatre octets",
    unit: "octets", max: 44032,
    bars: [
      { label: "Requêtes · " + (quantifie ? "Q8_0" : "F32"), value: quantifie ? 4352 : 16384, tone: "accent" },
      { label: "Projection FFN descendante · " + (quantifie ? "F16" : "F32"), value: quantifie ? 22016 : 44032, tone: "amber" },
      { label: "Norme de sortie · F32", value: 256, tone: "green" },
    ],
  }
}

const outilsEtModele = `atelier=$(mktemp -d)
cd "$atelier" || exit 1
archive=llama-b12977-bin-macos-arm64.tar.gz
distribution=https://github.com/ggml-org/llama.cpp/releases/download/b12977
curl -fsSLo "$archive" "$distribution/$archive" &&
  printf '%s  %s\\n' 3eca6041c3a4e1a42c56136c34b88c55f5dc52028b8947f3e688548de1d7b1c9 "$archive" | shasum -a 256 -c - &&
  tar -xzf "$archive" || exit 1
revision=499bc8821c6b12b4e53c5bffcb21ec206f212d81
depot=https://huggingface.co/ggml-org/models-moved
fichier=stories260K.gguf
curl -fsSLo "$fichier" "$depot/resolve/$revision/tinyllamas/$fichier" &&
  printf '%s  %s\\n' 270cba1bd5109f42d03350f60406024560464db173c0e387d91f0426d3bd256d "$fichier" | shasum -a 256 -c - || exit 1
bin=./llama-b12977`

export const cases: Record<string, CaseStudy> = {
  [moteur]: {
    simple: "Faire générer la même suite avec deux placements permet de distinguer ce que le chargeur décide pour les poids et ce que le moteur décide ensuite pour les opérations.",
    real: { title: "Le placement du modèle stories260K sur Apple M5 Pro", detail: "Le binaire officiel macOS arm64 b12977 annonce le commit 1579b0254 de la version stable v1.1.1. Le fichier GGUF de test de ggml-org comporte cinq blocs de décodeur et une matrice de sortie distincte. Un essai local du 7 décembre 2026 a chargé le même fichier en mode CPU puis avec deux positions sur Metal. Les figures reprennent les affectations du journal de chargement.", source: binaire },
    title: "Où sont les poids quand le chargeur annonce 2/6 ?", setup: "On garde le fichier F32, le prompt « Once upon a time », un contexte de 256 positions, deux threads CPU et huit tokens de sortie en sélection gloutonne. Dans les deux essais, le cache KV reste sur CPU et le déport optionnel des opérations sur tenseurs hôtes est désactivé. Les flèches représentent l’ordre des transformations.",
    states: [
      { label: "CPU", visual: emplacement(false), operation: "--device none -ngl 0 retire les accélérateurs de la sélection pour les couches. Le journal affecte au CPU les blocs d’indices 0 à 4 et la sortie d’indice 5.", result: "Le chargeur annonce 0/6. Le préremplissage compte cinq tokens et le décodage sept évaluations supplémentaires pour les huit tokens émis." },
      { label: "CPU et Metal", visual: emplacement(true), operation: "--device MTL0 -ngl 2 sélectionne le GPU présent sur ce Mac. Le premier indice éligible vaut 5 + 1 − 2 = 4. Les poids du bloc 4 et ceux de la sortie reçoivent des tampons Metal.", result: "Le chargeur annonce 2/6 et la même suite est émise. Lors de la préparation du graphe, le test de Flash Attention propose le CPU pour l’opération du bloc 4, puis le moteur désactive cette fusion automatique." },
    ],
    insight: "Le journal de placement identifie où le chargeur affecte les poids. Pour attribuer un gain au GPU, relever aussi les opérations retenues, les transferts ou synchronisations, la profondeur du cache et les temps de chaque phase. Le coût d’un changement de périphérique pèse davantage quand il y a peu de calcul à lui confier.",
    challenge: { question: "Le programme a émis huit tokens. Pourquoi le compteur de décodage indique-t-il seulement sept évaluations ?", answer: "Les scores de la dernière position du prompt donnent déjà la virgule. La réinjecter donne les scores du deuxième token. Pour afficher le huitième, il suffit donc d’évaluer le septième. Le programme s’arrête à la longueur demandée avant de réinjecter le huitième." },
    source: placement,
    code: {
      title: "Générer huit tokens sur le CPU d’un Mac Apple silicon", language: "Terminal macOS arm64 · build b12977", source: interfaceCli,
      snippet: outilsEtModele + `
"$bin/llama-completion" --version
"$bin/llama-completion" --list-devices
"$bin/llama-completion" -m "$fichier" --device none -ngl 0 \\
  --no-kv-offload --no-op-offload -c 256 -t 2 -no-cnv \\
  -p 'Once upon a time' -n 8 --temp 0 --perf --verbosity 5 2>cpu.log
awk '/offloaded [0-9]+\\/[0-9]+ layers|prompt eval time| eval time =/' cpu.log`,
      expected: "Identité du build 12977, commit 1579b0254. Texte obtenu sur ce Mac, « Once upon a time, there was a little girl ». Le journal indique offloaded 0/6, cinq tokens pour prompt eval et sept évaluations ensuite. Les durées varient.",
      why: "Le bloc télécharge le binaire et le petit modèle dans un répertoire temporaire, puis vérifie leurs SHA-256. -no-cnv utilise le texte brut et --temp 0 sélectionne le meilleur score. Pour reproduire la variante sur un Mac dont la liste contient MTL0, relancer la dernière commande llama-completion avec --device MTL0 -ngl 2 et écrire dans metal.log. Rechercher ensuite « assigned to device » et « set to disabled » dans ce journal.",
    },
    terminal: {
      navTitle: "Mesurer les deux phases", title: "Lire séparément deux lignes de llama-bench", language: "Terminal · même répertoire que l’exemple précédent", source: mesure,
      snippet: `./llama-b12977/llama-bench -m stories260K.gguf -dev none -ngl 0 \\
  -nkvo 1 -nopo 1 -t 2 -p 32 -n 8 -r 3 -o json > phases.json
python3 - <<'PY'
import json
with open("phases.json") as f:
    for essai in json.load(f):
        pp, tg = essai["n_prompt"], essai["n_gen"]
        print(f"prompt={pp} génération={tg}  {essai['avg_ts']:.1f} tokens/s")
PY`,
      expected: "Une ligne prompt=32 génération=0, puis une ligne prompt=0 génération=8, chacune avec son débit local.",
      why: "Les deux lignes correspondent à deux tests synthétiques distincts. Chaque test est répété trois fois. Pour étudier l’effet d’un historique déjà rempli, fixer la même profondeur avec -d dans les deux variantes. Pour une latence de service, chronométrer la requête depuis le client et inclure chargement à froid ou attente en file selon le scénario.",
    },
  },
  [format]: {
    simple: "On part des mêmes matrices et on compare avant et après quantification trois descripteurs qui conduisent à trois résultats différents.",
    real: { title: "Un véritable fichier GGUF de l’intégration continue de ggml-org", detail: "Le SHA-256 de stories260K.gguf commence par 270cba1b et sa révision Hub par 499bc882. Le lecteur officiel et les compteurs binaires permettent de retrouver les 48 tenseurs F32 de l’original. Son nom historique « 260K » est une étiquette. La somme des éléments déclarés dans ses 48 tenseurs vaut 292 800.", source: specimen },
    title: "Combien d’octets la recette Q8_0 économise-t-elle vraiment ?", setup: "La conversion vers GGUF a déjà eu lieu dans le fichier d’origine. On le donne directement au quantificateur b12977. Les deux graphiques utilisent la même échelle et montrent les données des trois tenseurs, hors descripteur et remplissage.",
    states: [
      { label: "GGUF F32", visual: octetsParTenseur(false), operation: "Les requêtes du bloc 0 comptent 64 × 64 valeurs, la projection descendante de son réseau de neurones en compte 172 × 64, et la norme finale en compte 64. Chaque valeur F32 occupe quatre octets.", result: "Les trois tenseurs occupent respectivement 16 384, 44 032 et 256 octets. Le fichier complet mesure 1 185 376 octets." },
      { label: "GGUF après Q8_0", visual: octetsParTenseur(true), operation: "Les lignes de largeur 64 de la matrice de requêtes se découpent en groupes de 32. La largeur 172 de la projection descendante laisse un reste de 12, et ce quantificateur choisit F16. Le vecteur de normalisation conserve son F32.", result: "Les trois tenseurs occupent 4 352, 22 016 et 256 octets. Le fichier complet mesure 379 168 octets, soit 806 208 de moins (68,0 %). Son cache de décodage sera alloué séparément." },
    ],
    insight: "Sur un appareil limité par la lecture des poids, un encodage compact peut réduire le trafic si le backend dispose d’opérations efficaces pour ses blocs. Une tâche sensible aux arrondis peut perdre en qualité. Ici les deux exports donnent la même continuation gloutonne sur huit tokens. Évaluer un corpus représentatif et distinguer le débit du prompt de celui du décodage pour juger le compromis.",
    challenge: { question: "Pourquoi 4 096 valeurs Q8_0 occupent-elles 4 352 octets alors qu’un entier de huit bits tient dans un octet ?", answer: "4 096 / 32 = 128 groupes. Chacun stocke 32 codes d’un octet et une échelle de deux octets. On obtient 128 × 34 = 4 352 octets. Le coût des échelles est déjà compris dans ces données, avant tout remplissage entre tenseurs." },
    source: quant,
    code: {
      title: "Quantifier le spécimen puis vérifier les compteurs sur disque", language: "Terminal macOS arm64 · llama-quantize et Python 3", source: conversion,
      snippet: outilsEtModele + `
"$bin/llama-quantize" "$fichier" stories-Q8_0.gguf Q8_0 2
python3 - <<'PY'
from pathlib import Path
from struct import unpack
for nom in ("stories260K.gguf", "stories-Q8_0.gguf"):
    chemin = Path(nom)
    with chemin.open("rb") as f:
        magic, version, tenseurs, paires = unpack("<4sIQQ", f.read(24))
    print(nom, magic.decode(), version, tenseurs, paires, chemin.stat().st_size)
PY`,
      expected: "stories260K.gguf GGUF 3 48 19 1185376\nstories-Q8_0.gguf GGUF 3 48 21 379168",
      why: "Dans ces deux fichiers en petit-boutiste, <4sIQQ lit la signature, la version et les deux compteurs. Le nouveau fichier ajoute general.file_type et general.quantization_version. À partir d’un checkpoint pris en charge déjà téléchargé, la commande de conversion est python convert_hf_to_gguf.py /chemin/du/checkpoint --outfile base-f16.gguf --outtype f16 dans le dépôt llama.cpp avec ses dépendances Python. Dans cet atelier, l’entrée fournie est déjà en GGUF F32.",
    },
    terminal: {
      navTitle: "Inspecter les tenseurs", title: "Lire les types et les adresses avec le lecteur officiel", language: "Terminal · Python 3.12 · même répertoire que l’exemple précédent", source: lecteur,
      snippet: `python3.12 -m venv .venv-gguf
revision=1579b02545274244eb159d204218d8dfab37baf0
url="https://codeload.github.com/ggml-org/llama.cpp/tar.gz/$revision"
.venv-gguf/bin/python -m pip install -q "gguf @ $url#subdirectory=gguf-py"
.venv-gguf/bin/python - <<'PY'
from collections import Counter
from gguf import GGUFReader
for nom in ("stories260K.gguf", "stories-Q8_0.gguf"):
    r = GGUFReader(nom)
    types = Counter(t.tensor_type.name for t in r.tensors)
    q = next(t for t in r.tensors if t.name == "blk.0.attn_q.weight")
    relatif = q.data_offset - r.data_offset
    print(nom, sorted(types.items()))
    print(r.data_offset, "+", relatif, "=", q.data_offset, "; octets", q.n_bytes)
PY`,
      expected: "stories260K.gguf [('F32', 48)]\n14176 + 262400 = 276576 ; octets 16384\nstories-Q8_0.gguf [('F16', 5), ('F32', 11), ('Q8_0', 32)]\n14240 + 76672 = 90912 ; octets 4352",
      why: "GGUFReader expose l’adresse absolue dans data_offset du tenseur. Soustraire la base du lecteur restitue le déplacement stocké dans le descripteur. Chercher par nom est important car le quantificateur peut aussi modifier l’ordre des tenseurs dans le fichier de sortie.",
    },
  },
}

export const guides: Record<string, VisualGuide> = {
  [moteur]: {
    title: "Suivre une génération de huit tokens sur le Mac", source: boucle,
    steps: [
      { label: "Identifier le prompt", visual: {
        kind: "tokens", title: "Le tokenizer du spécimen prépare cinq positions", lanes: [
          { label: "Position", cells: ["0", "1", "2", "3", "4"] },
          { label: "Texte rendu", cells: ["<s>", " Once", " upon", " a", " time"] },
          { label: "Identifiant", cells: ["1", "403", "407", "261", "378"] },
        ] },
        explanation: "Le token spécial <s> marque le début de la séquence. Avec la même copie du fichier, llama-tokenize -m stories260K.gguf -p 'Once upon a time' --ids donne ces cinq identifiants. Un modèle de dialogue peut ajouter d’autres tokens via son gabarit de messages. Le mode de complétion utilisé ici reçoit le texte brut.",
      },
      { label: "Amorcer la boucle", visual: {
        kind: "matrix", title: "Le premier token de sortie précède le premier pas unitaire", columns: ["Entrée du calcul", "Positions en cache après calcul", "Token choisi"], rows: [
          { label: "Préremplissage", cells: ["1, 403, 407, 261, 378", "5", { text: "432 · virgule", tone: "green" }] },
          { label: "Pas unitaire 1", cells: ["432 · virgule", "6", "383 · there"] },
          { label: "Pas unitaire 2", cells: ["383 · there", "7", "286 · was"] },
        ] },
        explanation: "Le calcul des cinq premières positions met les clés et valeurs en cache. Les scores de la dernière position suffisent pour choisir la virgule. Au deuxième choix, le moteur évalue seulement cette nouvelle entrée et consulte l’historique. Dans cet exemple, les trois derniers tokens de sortie représentent les fragments « g », « ir » et « l ».",
      },
      { label: "Budgéter le cache", visual: {
        kind: "bars", title: "Volume brut des clés et valeurs pour une séquence", unit: "Kio", max: 640, bars: [
          { label: "256 positions, paramètres de l’essai", value: 160, tone: "accent" },
          { label: "1 024 positions, calcul à dimensions fixes", value: 640, tone: "amber" },
        ] },
        explanation: "Chacun des cinq blocs a quatre têtes KV de dimension huit. K et V en F16 coûtent 2 × 5 × 4 × 8 × 2 = 640 octets par position. À 256 positions, le cache brut vaut 163 840 octets, soit 160 Kio. Les cinq positions déjà lues occupent une partie de cette capacité réservée. Les poids et les tampons de travail ont d’autres dimensions.",
      },
      { label: "Lire le test de fusion", visual: {
        kind: "graph", title: "Le moteur teste une implémentation de l’attention pendant la préparation", nodes: [
          { id: "couche", label: "Bloc 4 sur Metal", column: 0, row: 0, tone: "green" },
          { id: "sonde", label: "Flash Attention proposée sur CPU", column: 0, row: 1, tone: "amber" },
          { id: "test", label: "Comparer les périphériques", column: 1, row: 0 },
          { id: "choix", label: "Fusion désactivée", column: 2, row: 0, tone: "amber" },
        ], edges: [{ from: "couche", to: "test" }, { from: "sonde", to: "test" }, { from: "test", to: "choix" }] },
        explanation: "Pour le placement à deux couches GPU, resolve_fused_ops observe deux périphériques différents dans son graphe d’essai. La ligne suivante du journal annonce « set to disabled ». Pour identifier les noyaux d’attention qui s’exécutent ensuite, il faudrait profiler le graphe finalement retenu.",
      },
      { label: "Choisir le chronomètre", visual: {
        kind: "matrix", title: "Trois questions de performance, trois périmètres", columns: ["Charge", "Observation"], rows: [
          { label: "Lecture du prompt", cells: ["32 positions, pp32", "Débit de traitement par lots"] },
          { label: "Suite générée", cells: ["8 pas, tg8", "Débit des pas successifs"] },
          { label: "Utilisateur du service", cells: ["Requête réelle, file et réseau compris", "Premier token et intervalles suivants"] },
        ] },
        explanation: "Pendant le prompt, plusieurs positions peuvent réutiliser les mêmes poids dans un produit matriciel. En décodage unitaire, la lecture des poids pour un seul nouveau token peut limiter le débit. Augmenter -d teste un historique plus long et davantage de cache à consulter. Pour une requête sous KServe, inclure aussi la file, la concurrence et le démarrage éventuel du moteur.",
      },
    ],
  },
  [format]: {
    title: "Retrouver les octets d’une matrice à partir de son nom", source: spec,
    steps: [
      { label: "Décoder les compteurs", visual: {
        kind: "matrix", title: "Les 24 premiers octets du spécimen F32", columns: ["Position en octets", "Valeur décodée"], rows: [
          { label: "Signature", cells: ["0 à 3", "47 47 55 46 en hexadécimal · GGUF"] },
          { label: "Version", cells: ["4 à 7", "3 · entier 32 bits"] },
          { label: "Nombre de tenseurs", cells: ["8 à 15", "48 · entier 64 bits"] },
          { label: "Nombre de métadonnées", cells: ["16 à 23", "19 · entier 64 bits"] },
        ] },
        explanation: "L’octet 8 vaut 0x30, soit 48 en décimal. Les sept octets suivants valent zéro. Le lecteur connaît maintenant le nombre de paires à parcourir avant d’atteindre les 48 descripteurs. En v3, l’ordre des octets peut aussi être grand-boutiste. Les valeurs illustrées viennent de l’exemplaire petit-boutiste épinglé.",
      },
      { label: "Interpréter les clés", visual: {
        kind: "matrix", title: "Une clé décrit comment lire le modèle ou le texte", columns: ["Type GGUF", "Valeur de l’original"], rows: [
          { label: "general.architecture", cells: ["chaîne", "llama"] },
          { label: "llama.block_count", cells: ["entier non signé 32 bits", "5"] },
          { label: "llama.embedding_length", cells: ["entier non signé 32 bits", "64"] },
          { label: "tokenizer.ggml.tokens", cells: ["tableau de chaînes", "512 entrées"] },
        ] },
        explanation: "La longueur d’une chaîne précède ses octets UTF-8. Un tableau annonce le type de ses éléments et leur nombre. Le lecteur peut ainsi franchir un vocabulaire de taille variable. Les métadonnées indiquent au chargeur où chercher une architecture connue et comment reconstituer le tokenizer. L’implémentation du calcul réside dans le moteur.",
      },
      { label: "Additionner base et déplacement", visual: {
        kind: "matrix", title: "Adresser blk.0.attn_q.weight dans le fichier F32", columns: ["Lecture ou calcul", "Octets"], rows: [
          { label: "Fin des descripteurs", cells: ["première position disponible", "14 152"] },
          { label: "Début des données", cells: ["14 152 + 24 de remplissage", "14 176"] },
          { label: "Déplacement du tenseur", cells: ["depuis le début des données", "262 400"] },
          { label: "Adresse absolue", cells: ["14 176 + 262 400", { text: "276 576", tone: "green" }] },
        ] },
        explanation: "Le descripteur nomme la matrice, donne deux dimensions de 64, le type F32 et le déplacement 262 400. L’alignement par défaut vaut 32 octets. La lecture des données va de 276 576 inclus à 292 960 exclu, car 64 × 64 × 4 = 16 384. Un seek directement à 262 400 lirait ailleurs dans le fichier.",
      },
      { label: "Compter les blocs Q8_0", visual: {
        kind: "graph", title: "Une matrice de 4 096 poids occupe 128 blocs", nodes: [
          { id: "mat", label: "64 × 64 poids", column: 0, row: 0 },
          { id: "codes", label: "32 codes int8 par bloc", column: 1, row: 0 },
          { id: "echelle", label: "1 échelle F16 par bloc", column: 1, row: 1 },
          { id: "taille", label: "128 × 34 octets", column: 2, row: 0, tone: "green" },
        ], edges: [{ from: "mat", to: "codes" }, { from: "mat", to: "echelle" }, { from: "codes", to: "taille" }, { from: "echelle", to: "taille" }] },
        explanation: "Pour cette matrice seulement, le coût des données passe de 32 à 8,5 bits par poids. Le descripteur du nouveau fichier pointe sur 90 912 en position absolue. D’autres tenseurs ont gardé leur type ou sont passés en F16, ce qui explique pourquoi appliquer ce ratio à tout le fichier donnerait une taille erronée.",
      },
      { label: "Relier format et usage", visual: {
        kind: "matrix", title: "Ce qu’il faut observer pour choisir entre les deux fichiers", columns: ["Grandeur", "Moyen de contrôle"], rows: [
          { label: "Distribution", cells: ["octets sur disque", "taille et SHA-256 du fichier complet"] },
          { label: "Chargement", cells: ["poids, contexte, intermédiaires", "tampons par périphérique au contexte visé"] },
          { label: "Exécution", cells: ["durée par phase", "mêmes entrées, threads, backend et profondeur"] },
          { label: "Fidélité", cells: ["erreurs de sortie sur la tâche", "mêmes prompts, tokenizer et évaluation"] },
        ] },
        explanation: "Un modèle peut devenir assez petit pour tenir sur l’appareil tout en demandant un décodage de blocs coûteux sur son backend. Une réponse gloutonne identique sur un seul prompt laisse ouverte la perte de qualité sur d’autres entrées. Pour une tâche de langage, on peut comparer les scores ou la perplexité sur un texte tenu à l’écart, puis vérifier la réussite sur la tâche finale.",
      },
    ],
  },
}
