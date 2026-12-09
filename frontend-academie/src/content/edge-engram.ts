import type { CaseStudy, Visual } from "../ateliers/types"
import type { VisualGuide } from "../parcours-visuels/types"
import type { Lesson, Purpose } from "../types"
import { engramTables, lookupBigram } from "./engram-example"

const id = "table-engram"
const article = {
  id: "ACA-EDGE-ENGRAM-PAPER", page: 4,
  at: "Cheng et al., arXiv:2601.07372v2, 12 juillet 2026. Sections 2.2–2.5, équations 1 à 6 et préchargement. Le tableau 5, p. 33, détaille Engram-27B. Le premier dépôt date du 12 janvier.",
}
const demonstration = {
  id: "ENGRAM-AUTHORS-DEMO",
  at: "Démonstration des auteurs du 14 janvier 2026, révision fb7f84a. CompressedTokenizer, NgramHashMapping, MultiHeadEmbedding, Engram.forward et TransformerBlock.forward.",
}
const configuration = {
  id: "deepseek-v4.1-flash-1017-CFG",
  at: "Configuration native 1017, révision 1bae0e10. Champs text_config.engram_layer_ids, engram_num_embeddings, engram_max_ngram_size, engram_n_heads, engram_head_dim, engram_compressed_vocab_size et hc_mult.",
}
const hachage = {
  id: "deepseek-v4.1-flash-1017-ENGRAM-SRC",
  at: "Référence 1017, inference/engram.py, lignes 17–83 et 103–184. Canonisation, multiplicateurs, tailles premières, décalages et hachage des suffixes jusqu’à la frontière d’une image.",
}
const injection = {
  id: "deepseek-v4.1-flash-1017-INFER-SRC",
  at: "Référence 1017, inference/model.py. ParallelEngramEmbedding.forward relit les lignes et leurs échelles. Engram.forward projette les vecteurs et les ajoute aux flux. Transformer.forward applique le masque des positions visuelles.",
}
const tokeniseur = {
  id: "ACA-EDGE-ENGRAM-1017-TOKENIZER",
  at: "tokenizer.json de 1017, révision 1bae0e10. Segmentation de trois graphies de New York sans jeton spécial, puis calcul de la table canonique avec les règles de build_compressed_token_map.",
}
const poidsNatifs = {
  id: "ACA-EDGE-ENGRAM-1017-ROWS",
  at: "Shard natif 47 sur 48, révision 1bae0e10. Tenseurs layers.1.engram.embed.weight et .scale, lignes 8 580 821 et 24 664 585, quatre premières composantes et première échelle de chaque ligne.",
}
const entetes = {
  id: "deepseek-v4.1-flash-1017-HEADERS",
  at: "En-têtes Safetensors de la révision 1bae0e10. Les shards 47 et 48 donnent les formes des deux tables, avec 256 codes F8_E4M3 et huit échelles F8_E8M0 par ligne.",
}

export const lessons: Lesson[] = [{
  id, chapter: "architecture", title: "La table Engram, du n-gramme au vecteur appris",
  question: "Deux motifs tombent sur la même ligne. Quelles valeurs le modèle peut-il encore distinguer ?",
  definition: "Une table Engram contient des vecteurs de poids appris pendant l’entraînement. Pour un token donné, le module forme les suites courtes qui se terminent à sa position, appelées n-grammes. Un calcul sur leurs identifiants donne les adresses de quelques lignes de la table. Le module en extrait les nombres, les assemble, puis règle leur contribution à la représentation du token en fonction du contexte.",
  steps: [
    { label: "Former le motif", detail: "À la position t, le bigramme réunit les tokens t − 1 et t, le trigramme les tokens t − 2 à t. Leur ordre compte. Dans la démonstration des auteurs et dans 1017, une table de correspondance donne d’abord un identifiant canonique à chaque token. Elle rassemble certaines variantes de casse, d’accents ou d’espaces. Une graphie qui change les frontières entre tokens peut produire un autre n-gramme.", lesson: "embedding" },
    { label: "Calculer les adresses", detail: "À chaque ordre, plusieurs têtes de hachage donnent chacune un numéro de ligne. Dans le code des auteurs, les identifiants sont multipliés selon leur position puis combinés par OU exclusif, une opération sur leurs bits. Chaque tête prend le reste de la division par sa propre taille première. Un décalage place ses lignes dans une plage distincte de la matrice. Une collision se produit lorsque deux motifs différents choisissent la même ligne d’une tête." },
    { label: "Lire les poids", detail: "La lecture indexée, ou gather, prélève le vecteur rangé à chaque adresse. L’adresse est un entier calculé, le contenu est un paramètre appris. Deux motifs en collision utilisent donc les mêmes nombres pour cette tête et peuvent contribuer à l’apprentissage de la même ligne. Les autres têtes peuvent encore renvoyer des vecteurs différents. Concaténer les lignes dans l’ordre des têtes conserve ces différences." },
    { label: "Doser l’injection", detail: "Une projection du vecteur assemblé fournit une valeur à ajouter. Une autre fournit une clé que chaque flux résiduel compare à son état courant. Une sigmoïde transforme le score obtenu en coefficient de porte compris entre 0 et 1. Deux phrases peuvent ainsi consulter exactement les mêmes lignes et donner un poids différent à leur contenu. La porte règle l’apport après la lecture.", lesson: "residuel" },
    { label: "Identifier la variante", detail: "L’article étudie un Engram-27B à bigrammes et trigrammes. Son équation 4 applique la sigmoïde au produit scalaire normalisé et mis à l’échelle. Une courte convolution causale complète la valeur pondérée. La démonstration Python des auteurs conserve cette convolution et applique aussi une racine carrée signée avant la sigmoïde. Le 1017 prend en compte les quadrigrammes. Son Engram.forward applique la racine signée puis la sigmoïde et renvoie directement chaque flux augmenté de sa part d’une valeur commune.", lesson: "engram" },
  ],
  example: "Dans DeepSeek-V4.1-Flash-1017, « New York » et « NEW YORK » donnent le même bigramme canonique. À la couche d’indice 1, sa première tête lit la ligne 8 580 821. Le premier poids stocké y vaut 40 en FP8 et son échelle vaut 1/256. La composante restituée vaut donc 0,15625. Le vecteur complet combine aussi les autres têtes et les autres ordres.",
  caveat: "Les lignes apprises sont partagées entre requêtes et restent fixes pendant l’inférence. Un cache de lignes peut conserver des poids souvent lus. Le cache KV contient, lui, les représentations d’attention déjà calculées pour un préfixe. La référence 1017 maintient aussi un historique d’identifiants canoniques pour former les suffixes entre préremplissage et décodage. Ces trois objets ont des contenus et des durées de vie distincts.",
  aliases: ["table Engram", "mémoire conditionnelle", "n-gramme", "hachage multi-tête", "collision de hachage", "lecture indexée", "gather", "canonicalisation", "poids Engram"],
  related: ["engram", "embedding", "residuel", "mhc", "cache-kv", "modele-deepseek-v4-1-flash-1017"],
  sources: [article, demonstration, configuration, hachage, injection, tokeniseur, poidsNatifs, entetes],
}]

export const purposes: Record<string, Purpose> = {
  [id]: {
    why: "Un même motif local peut revenir dans de nombreux textes. Engram lui donne accès à des poids communs dès que ses identifiants sont connus. La porte contextuelle permet à la couche de moduler ce que ces poids apportent dans chaque phrase.",
    use: "Pour expliquer deux sorties différentes, relever d’abord les lignes lues par chaque tête. Si elles coïncident toutes, comparer ensuite les portes des deux contextes. Pour dimensionner la mémoire, compter séparément toutes les lignes à stocker et les lignes consultées pour un token.",
    source: article.id,
  },
}

function vecteur(valeurs: readonly number[]): string {
  return "[" + valeurs.join(", ").replace(/-/g, "−") + "]"
}

function tableDuBigramme(a: number, b: number): Visual {
  const { addresses } = lookupBigram(a, b)
  return {
    kind: "matrix", title: `Lignes consultées pour le bigramme (${a}, ${b})`,
    columns: ["Table de la tête 1", "Table de la tête 2"],
    rows: engramTables[0].map((_, ligne) => ({
      label: `Ligne ${ligne}`,
      cells: engramTables.map((table, tete) => {
        const valeur = vecteur(table[ligne])
        return addresses[tete] === ligne ? { text: valeur + " · lue", tone: "green" as const } : valeur
      }),
    })),
  }
}

const tablesPython = engramTables.map(table =>
  "[" + table.map(ligne => "[" + ligne.join(", ") + "]").join(", ") + "]",
)

export const cases: Record<string, CaseStudy> = {
  [id]: {
    simple: "Une adresse commune impose des poids communs à une tête. Comparer les vecteurs ligne par ligne permet de voir ce qui est partagé et ce que la seconde tête apporte encore.",
    real: {
      title: "Lire une ligne du checkpoint DeepSeek-V4.1-Flash-1017",
      detail: "Pour « New York », sans jeton spécial, les identifiants 5 840 et 4 404 deviennent 844 et 3 699 après canonisation. À la couche d’indice 1, les deux premières têtes du bigramme donnent les adresses 8 580 821 et 24 664 585 dans le shard 47. Après application des échelles, la première composante vaut respectivement 0,15625 et 0,625. Ce sont deux poids du modèle publié. Le tableau de l’atelier emploie des poids inventés pour rendre visibles toutes les lignes.",
      source: poidsNatifs,
    },
    title: "Une collision sur la première tête efface-t-elle la différence ?",
    setup: "Les tables T₁ et T₂ ont chacune cinq lignes de deux nombres. Pour les identifiants canoniques (a, b), on impose H₁ = (3a + b) mod 5 et H₂ = (a + b) mod 5. Ici « mod 5 » donne le reste entier, de 0 à 4. La projection additionne les deux vecteurs coordonnée par coordonnée. On fixe la porte à ½ dans les deux conditions pour isoler l’effet du changement d’adresses. Ces fonctions et ces poids sont propres à l’exercice.",
    states: [
      {
        label: "Bigramme (1, 2)", visual: tableDuBigramme(1, 2),
        operation: "H₁ donne le reste de 5 divisé par 5, soit 0. H₂ donne le reste de 3, soit 3. La première tête fournit [2, −1] et la seconde [0, 3]. Dans cet ordre, les quatre composantes de la concaténation sont [2, −1, 0, 3].",
        result: "La valeur projetée est [2 + 0, −1 + 3] = [2, 2]. La couche ajoute la moitié de cette valeur, soit [1, 1], à son état d’entrée.",
      },
      {
        label: "Bigramme (2, 4)", visual: tableDuBigramme(2, 4),
        operation: "H₁ donne le reste de 10 divisé par 5, encore 0. H₂ donne le reste de 6, soit 1. Les deux premières composantes demeurent [2, −1]. La seconde tête fournit [−2, 5], ce qui donne [2, −1, −2, 5] après concaténation.",
        result: "La valeur projetée devient [2 − 2, −1 + 5] = [0, 4]. Avec la même porte, la couche ajoute [0, 2]. La différence provient entièrement de la ligne lue par la seconde tête.",
      },
    ],
    insight: "En BF16, chaque ligne de l’exercice occupe 2 × 2 = 4 octets. Les dix lignes occupent 40 octets et chaque bigramme en demande deux, soit 8 octets de poids. Les deux bigrammes demandent ensemble quatre lectures logiques, soit 16 octets, pour trois lignes distinctes, soit 12 octets. Garder la ligne commune en cache permettrait au second accès de récupérer ses quatre octets sur place.",
    challenge: {
      question: "Si l’alphabet du jouet contient aussi l’identifiant 6, que se passe-t-il pour (6, 2) et (1, 2) ?",
      answer: "Les deux bigrammes obtiennent les adresses 0 et 3. Remplacer 1 par 6 ajoute 15 au calcul de H₁ et 5 à celui de H₂. Les deux restes sont donc conservés. Les lignes sélectionnées et la valeur projetée [2, 2] sont identiques. À ce stade, une différence d’état contextuel peut encore modifier la porte de la couche.",
    },
    source: article,
    code: {
      title: "Reproduire les deux lectures et compter les octets distincts", language: "Python 3 · bibliothèque standard", source: demonstration,
      snippet: `tete_1 = ${tablesPython[0]}
tete_2 = ${tablesPython[1]}

def consulter(a, b):
    i = (3 * a + b) % 5
    j = (a + b) % 5
    e = tete_1[i] + tete_2[j]
    valeur = [e[0] + e[2], e[1] + e[3]]
    return (i, j), e, valeur

lignes_lues = set()
for motif in [(1, 2), (2, 4)]:
    adresses, e, valeur = consulter(*motif)
    ajout = [0.5 * x for x in valeur]
    print(motif, adresses, e, ajout)
    lignes_lues.update(enumerate(adresses))

octets_par_ligne = 2 * 2  # Deux composantes BF16
print("octets stockés", (len(tete_1) + len(tete_2)) * octets_par_ligne)
print("octets distincts lus", len(lignes_lues) * octets_par_ligne)
assert consulter(6, 2) == consulter(1, 2)`,
      expected: "(1, 2) (0, 3) [2, -1, 0, 3] [1.0, 1.0]\n(2, 4) (0, 1) [2, -1, -2, 5] [0.0, 2.0]\noctets stockés 40\noctets distincts lus 12",
      why: "Chaque ligne de sortie donne le motif, les deux adresses, le vecteur assemblé et l’ajout au flux. Le décompte identifie une ligne par le couple (tête, indice), car deux têtes possèdent des poids distincts. Les listes Python servent au calcul. Le budget de 40 octets décrit leur contenu numérique si on le sérialise en BF16.",
    },
    terminal: {
      navTitle: "Relire les poids 1017", title: "Vérifier quatre poids de « New York » directement dans le fichier publié",
      language: "Python 3 · bibliothèque standard · accès HTTPS", source: poidsNatifs,
      snippet: `import json
import struct
from urllib.request import Request, urlopen

revision = "1bae0e1088993b9b82de08f59de5be5a34e42170"
depot = "https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1017"
url = f"{depot}/resolve/{revision}/model-00047-of-00048.safetensors"

def lire(debut, taille):
    fin = debut + taille - 1
    plage = f"{debut}-{fin}"
    requete = Request(f"{url}?lecture={plage}", headers={"Range": f"bytes={plage}"})
    with urlopen(requete, timeout=30) as reponse:
        recu = reponse.headers.get("Content-Range", "")
        if reponse.status != 206 or not recu.startswith(f"bytes {plage}/"):
            raise RuntimeError("Le serveur doit renvoyer la plage demandée.")
        contenu = reponse.read(taille)
    assert len(contenu) == taille
    return contenu

def lire_e4m3_normal(octet):
    exposant, fraction = divmod(octet & 127, 8)
    assert 0 < exposant < 15  # Cas des quatre composantes inspectées
    signe = -1 if octet >= 128 else 1
    return signe * (1 + fraction / 8) * 2.0 ** (exposant - 7)

# Ligne de la première tête du bigramme canonique « New York »
precedent, courant = 844, 3699
melange = (courant * 76632096046245) ^ (precedent * 4839876093313)
ligne = melange % 16000057
taille_entete, = struct.unpack("<Q", lire(0, 8))
entete = json.loads(lire(8, taille_entete))
payload = 8 + taille_entete
poids = entete["layers.1.engram.embed.weight"]
echelles = entete["layers.1.engram.embed.scale"]
assert poids["dtype"] == "F8_E4M3" and echelles["dtype"] == "F8_E8M0"
codes = lire(payload + poids["data_offsets"][0] + ligne * poids["shape"][1], 4)
code_echelle = lire(payload + echelles["data_offsets"][0] + ligne * echelles["shape"][1], 1)[0]
echelle = 2.0 ** (code_echelle - 127)
print(ligne, codes.hex(), format(code_echelle, "02x"))
print([lire_e4m3_normal(c) * echelle for c in codes])`,
      expected: "8580821 62ef77f2 77\n[0.15625, -0.46875, 0.9375, -0.625]",
      why: "La couche 1 et l’ordre 2 fixent les multiplicateurs et le diviseur de cette première tête. Le signe ^ calcule le OU exclusif. L’en-tête Safetensors donne la largeur en colonnes et le début du tenseur. Les deux dernières lectures demandent quatre codes de poids et leur échelle avec HTTP Range. L’octet hexadécimal 77 représente l’exposant 119 − 127 = −8 pour l’échelle. Ces quatre poids d’une ligne attestent le contenu du fichier à cette révision. La porte dépendrait en plus de l’état du modèle.",
    },
  },
}

export const guides: Record<string, VisualGuide> = {
  [id]: {
    title: "Des lettres de « New York » aux octets de la table", source: hachage,
    steps: [
      {
        label: "Former les suffixes",
        visual: { kind: "matrix", title: "Trois graphies dans le tokeniseur natif 1017", columns: ["Identifiants bruts", "Identifiants canoniques", "Dernier bigramme"], rows: [
          { label: "New York", cells: ["5 840 · 4 404", "844 · 3 699", { text: "(844, 3 699)", tone: "green" }] },
          { label: "NEW YORK", cells: ["46 977 · 96 182", "844 · 3 699", { text: "(844, 3 699)", tone: "green" }] },
          { label: "new york", cells: ["2 839 · 383 · 1 448", "844 · 59 · 1 218", { text: "(59, 1 218)", tone: "amber" }] },
        ] },
        explanation: "Le tokeniseur découpe d’abord le texte. Ensuite Engram associe un ID canonique à chaque ID déjà produit. Dans les deux premières graphies, le bigramme final coïncide. Tout en minuscules, le tokeniseur découpe « york » différemment et il y a trois positions. Dans 1017, au début d’une séquence le hacheur remplit le passé manquant avec l’ID canonique de remplissage. Une plage d’image interrompt aussi le suffixe textuel.",
      },
      {
        label: "Repérer la collision",
        visual: { kind: "graph", title: "Une ligne commune à la tête 1, deux lignes distinctes à la tête 2", nodes: [
          { id: "a", label: "Motif (1, 2)", column: 0, row: 0 },
          { id: "b", label: "Motif (2, 4)", column: 0, row: 2 },
          { id: "seconde-a", label: "Tête 2 · ligne 3", column: 1, row: 0, tone: "green" },
          { id: "commune", label: "Tête 1 · ligne 0 partagée", column: 1, row: 1, tone: "amber" },
          { id: "seconde-b", label: "Tête 2 · ligne 1", column: 1, row: 2, tone: "accent" },
        ], edges: [
          { from: "a", to: "seconde-a", tone: "green" }, { from: "a", to: "commune", tone: "amber" },
          { from: "b", to: "commune", tone: "amber" }, { from: "b", to: "seconde-b", tone: "accent" },
        ] },
        explanation: "On passe ici à deux petites tables inventées. La première tête prend le reste de 3a + b modulo 5. Les deux motifs donnent 5 et 10, donc la ligne 0 est commune. La seconde tête utilise a + b et obtient les restes 3 et 1. La canonisation regroupe des variantes selon une règle de normalisation. La collision de hachage survient ensuite, lorsque deux clés distinctes aboutissent par calcul à une même adresse.",
      },
      {
        label: "Extraire deux lignes", visual: tableDuBigramme(1, 2),
        explanation: "Chaque cellule contient les deux poids d’une ligne entière. Pour (1, 2), suivre les deux cellules marquées « lue ». Les adresses [0, 3] renvoient [2, −1] et [0, 3]. Leur concaténation garde les quatre composantes. La projection pédagogique additionne les premières coordonnées entre elles, puis les secondes. La valeur obtenue est [2, 2]. Dans le modèle publié, cette projection possède ses propres poids appris.",
      },
      {
        label: "Faire varier le contexte",
        visual: { kind: "matrix", title: "Même motif (1, 2), deux scores à l’entrée de la sigmoïde", columns: ["Score s", "Porte α", "Valeur v", "Ajout α × v"], rows: [
          { label: "Contexte A", cells: ["−ln 3", "¼", "[2, 2]", { text: "[½, ½]", tone: "accent" }] },
          { label: "Contexte B", cells: ["+ln 3", "¾", "[2, 2]", { text: "[3/2, 3/2]", tone: "green" }] },
        ] },
        explanation: "On garde cette fois les deux adresses fixes. On choisit deux valeurs pour le score final s, que la sigmoïde transforme selon α = 1 / (1 + exp(−s)). Une valeur positive renforce ici l’ajout. Dans 1017, la projection produit une clé pour chacun des quatre flux résiduels et une valeur commune. Chaque flux compare sa clé à son propre état avant d’appliquer sa porte à cette valeur.",
      },
      {
        label: "Relire le poids natif",
        visual: { kind: "matrix", title: "Couche 1 de 1017 · quatre composantes de la ligne 8 580 821", columns: ["Colonne 0", "Colonne 1", "Colonne 2", "Colonne 3"], rows: [
          { label: "Octet FP8 en hexadécimal", cells: ["62", "ef", "77", "f2"] },
          { label: "Valeur FP8", cells: ["40", "−120", "240", "−160"] },
          { label: "Échelle du groupe", cells: ["1/256", "1/256", "1/256", "1/256"] },
          { label: "Valeur restituée", cells: ["0,15625", "−0,46875", "0,9375", "−0,625"] },
        ] },
        explanation: "Revenons au bigramme canonique de « New York ». Pour la première tête du bigramme dans la couche 1, le hacheur de 1017 multiplie chaque ID par le coefficient de sa position, combine les produits par OU exclusif et prend le reste modulo 16 000 057. Il obtient 8 580 821. Le shard 47 contient les quatre octets affichés à cette ligne. Les 32 premières composantes y partagent la même échelle E8M0. Le script « Relire les poids 1017 » permet de retrouver ces octets.",
      },
      {
        label: "Compter les octets",
        visual: { kind: "matrix", title: "Deux tables 1017, un token de texte · formats FP8 et E8M0", columns: ["Calcul", "Octets de poids et d’échelles"], rows: [
          { label: "Une ligne", cells: ["256 codes + 8 échelles", "264"] },
          { label: "Une couche Engram", cells: ["3 ordres × 8 têtes × 264", "6 336 par token"] },
          { label: "Les deux couches", cells: ["2 × 6 336", "12 672 par token"] },
          { label: "Les tables entières", cells: ["(384 006 168 + 384 016 682) × 264", "202 758 032 400"] },
        ] },
        explanation: "La configuration place les tables aux indices de couche 1 et 14. Chacune consulte les ordres 2, 3 et 4, soit 24 lignes et 6 144 composantes par position textuelle. À nombres de têtes, d’ordres et de colonnes constants, agrandir les tables peut réduire les collisions tout en gardant le même nombre de lignes à lire. C’est le sens du coût O(1) annoncé pour l’accès. Si les tables résident en mémoire hôte, un moteur peut anticiper les lectures dès que les identifiants sont connus, pendant le calcul des couches précédentes. Dans un service KServe, les octets réellement transférés et le temps d’attente dépendent du placement retenu par vLLM ou SGLang, du lien, des caches et de la charge.",
      },
    ],
  },
}
