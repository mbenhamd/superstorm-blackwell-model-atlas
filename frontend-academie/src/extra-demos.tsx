import { useId, useState, type ReactNode } from "react"
import "./extra-demos.css"

const fr = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 })
function Lab({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className="lab-demo" aria-labelledby={id}>
      <h3 className="lab-title" id={id}>
        {title}
      </h3>
      {children}
    </section>
  )
}
function Selector({
  label,
  items,
  index,
  select,
}: {
  label: string
  items: string[]
  index: number
  select: (n: number) => void
}) {
  return (
    <div className="lab-control" role="group" aria-label={label}>
      <span className="lab-label">{label}</span>
      {items.map((s, i) => (
        <button key={s} type="button" aria-pressed={i === index} onClick={() => select(i)}>
          {s}
        </button>
      ))}
    </div>
  )
}
function Readout({ children }: { children: ReactNode }) {
  return (
    <p className="lab-note" aria-live="polite">
      {children}
    </p>
  )
}
function Chips({ tokens, active }: { tokens: string[]; active: number }) {
  return (
    <div className="lab-units">
      {tokens.map((t, i) => (
        <span className={"lab-unit " + (i === active ? "lab-active" : "lab-neutral")} key={i}>
          {t}
        </span>
      ))}
    </div>
  )
}

function MtpTargets() {
  const seq = ["Le", "chat", "suit", "la", "lune"]
  const [pos, setPos] = useState(1)
  return (
    <Lab title="Aligner trois têtes sur une phrase d’entraînement">
      <Selector label="Dernier token du préfixe" items={seq} index={pos} select={setPos} />
      <div className="lab-board">
        <div className="lab-track">
          <span className="lab-track-label">Préfixe observé</span>
          <Chips tokens={seq.slice(0, pos + 1)} active={pos} />
        </div>
        {[1, 2, 3].map((offset) => (
          <div key={offset} className="lab-track">
            <span className="lab-track-label">Tête +{offset}</span>
            <span className={"lab-unit " + (seq[pos + offset] ? "lab-good" : "lab-ghost")}>
              {seq[pos + offset] ?? "cible absente"}
            </span>
          </div>
        ))}
      </div>
      <Readout>
        À cette position, {Math.min(3, seq.length - 1 - pos)} des trois têtes disposent d’une cible dans
        l’extrait.
      </Readout>
      <p className="lab-caption">
        Variante à têtes indépendantes de Gloeckle et al. Chaque tête lit le même état du préfixe. L’exemple
        masque les cibles au-delà de l’extrait et suppose un token par mot.
      </p>
    </Lab>
  )
}
function KvBudget() {
  const [length, setLength] = useState(2)
  const [heads, setHeads] = useState(1)
  const [bytes, setBytes] = useState(1)
  const lengths = [1024, 4096, 8192, 16384],
    kvHeads = [1, 8, 32]
  const per = 2 * 32 * kvHeads[heads] * 128 * (bytes + 1)
  const mib = (lengths[length] * per) / 2 ** 20
  return (
    <Lab title="Calculer la charge utile du cache KV">
      <Selector
        label="Positions conservées"
        items={lengths.map((n) => fr.format(n))}
        index={length}
        select={setLength}
      />
      <Selector label="Têtes KV" items={kvHeads.map(String)} index={heads} select={setHeads} />
      <Selector
        label="Octets par composante"
        items={["1 octet", "2 octets"]}
        index={bytes}
        select={setBytes}
      />
      <div className="lab-board">
        <div className="lab-track">
          <span className="lab-track-label">Une position</span>
          <strong>
            2 × 32 × {kvHeads[heads]} × 128 × {bytes + 1} = {fr.format(per)} octets
          </strong>
        </div>
        <div
          className="extra-bar"
          role="img"
          aria-label={fr.format(mib) + " Mio de cache, échelle fixe de 8 Gio"}
        >
          <span style={{ width: (100 * mib) / 8192 + "%" }} />
        </div>
        <div className="extra-axis">
          <span>0</span>
          <span>Charge utile · échelle fixe</span>
          <span>8 Gio</span>
        </div>
      </div>
      <Readout>
        {fr.format(lengths[length])} positions occupent <b>{fr.format(mib)} Mio</b>, soit{" "}
        {(mib / 1024).toLocaleString("fr-FR", { maximumFractionDigits: 7 })} Gio.
      </Readout>
      <p className="lab-caption">
        Une séquence, 32 couches d’attention complète, dimensions K et V de 128. Somme logique avant partage,
        répartition entre GPU, échelles et arrondi en blocs.
      </p>
    </Lab>
  )
}
function Experts() {
  const scores = [
    [0.1, 0.5, 0.3, 0.1],
    [0.65, 0.05, 0.1, 0.2],
  ]
  const [token, setToken] = useState(0),
    [two, setTwo] = useState(1)
  const selected = scores[token]
    .map((score, i) => ({ i, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, two + 1)
  const mass = selected.reduce((s, v) => s + v.score, 0)
  return (
    <Lab title="Suivre la décision d’un routeur MoE">
      <Selector label="Vecteur d’entrée" items={["Token A", "Token B"]} index={token} select={setToken} />
      <Selector label="Experts choisis" items={["Top-1", "Top-2"]} index={two} select={setTwo} />
      <div className="lab-board">
        {scores[token].map((s, i) => (
          <div key={i} className="extra-score">
            <span>Expert {i + 1}</span>
            <div className="extra-bar">
              <span style={{ width: 100 * s + "%" }} />
            </div>
            <b>{fr.format(s)}</b>
            <span>{selected.some((v) => v.i === i) ? "retenu" : "écarté"}</span>
          </div>
        ))}
      </div>
      <Readout>
        Après renormalisation des scores retenus :{" "}
        {selected.map((v) => fr.format(v.score / mass) + " × sortie de E" + (v.i + 1)).join(" + ")}.
      </Readout>
      <p className="lab-caption">
        Scores pédagogiques. Quatre experts sont chargés, sans expert partagé. Les règles de score, de
        sélection et de pondération d’un modèle réel se lisent dans son routeur.
      </p>
    </Lab>
  )
}
function Quantization() {
  const [scale, setScale] = useState(0),
    [sample, setSample] = useState(1)
  const scales = [0.25, 0.5, 1],
    values = [-3.1, -0.75, 0.64, 1.9, 5.1]
  const s = scales[scale],
    x = values[sample],
    norm = x / s
  const lower = Math.floor(norm),
    fraction = norm - lower
  const nearest = fraction === 0.5 ? (lower % 2 === 0 ? lower : lower + 1) : Math.round(norm)
  const q = Math.max(-8, Math.min(7, nearest))
  return (
    <Lab title="Placer un poids sur une grille INT4">
      <Selector
        label="Poids réel"
        items={values.map((n) => fr.format(n))}
        index={sample}
        select={setSample}
      />
      <Selector label="Échelle" items={scales.map((n) => fr.format(n))} index={scale} select={setScale} />
      <div className="lab-board">
        <p className="extra-key">Chaque case associe le code entier q à sa reconstruction q × échelle.</p>
        <div className="extra-grid16">
          {Array.from({ length: 16 }, (_, i) => i - 8).map((code) => (
            <span
              key={code}
              aria-label={"code " + code + ", reconstruction " + fr.format(code * s)}
              className={"extra-code " + (code === q ? "lab-active" : "")}
            >
              <b>{code}</b>
              <small>{fr.format(code * s)}</small>
            </span>
          ))}
        </div>
      </div>
      <Readout>
        {fr.format(x)} ÷ {fr.format(s)} = {fr.format(norm)}. L’arrondi donne {nearest}
        {nearest !== q ? " puis la saturation donne " + q : ""}. La reconstruction vaut{" "}
        <b>{fr.format(q * s)}</b>. Écart absolu : {fr.format(Math.abs(q * s - x))}.
      </Readout>
      <p className="lab-caption">
        Schéma linéaire signé, point zéro 0, arrondi au plus proche avec égalités vers l’entier pair. Une
        petite échelle affine les intervalles et rapproche les bornes de saturation.
      </p>
    </Lab>
  )
}
const passages = [
  { text: "A", vec: [1, 0] },
  { text: "B", vec: [0, 1] },
  { text: "C", vec: [1, 1] },
]
function Retrieval() {
  const [direction, setDirection] = useState(0)
  const query = [
    [1, 0],
    [1, 1],
    [0, 1],
  ][direction]
  const ranked = passages
    .map((p) => ({
      ...p,
      score: (p.vec[0] * query[0] + p.vec[1] * query[1]) / (Math.hypot(...p.vec) * Math.hypot(...query)),
    }))
    .sort((a, b) => b.score - a.score)
  return (
    <Lab title="Classer trois passages par similarité cosinus">
      <Selector
        label="Vecteur de la requête"
        items={["[1, 0]", "[1, 1]", "[0, 1]"]}
        index={direction}
        select={setDirection}
      />
      <div className="lab-board">
        {ranked.map((p) => (
          <div key={p.text} className="extra-score">
            <span>Passage {p.text}</span>
            <div className="extra-bar">
              <span style={{ width: p.score * 100 + "%" }} />
            </div>
            <b>{fr.format(p.score)}</b>
            <span>[{p.vec.join(", ")}]</span>
          </div>
        ))}
      </div>
      <Readout>
        Le passage <b>{ranked[0].text}</b> forme ici l’angle le plus petit avec la requête. Une recherche
        top-1 le transmet à l’étape suivante.
      </Readout>
      <p className="lab-caption">
        Vecteurs construits en deux dimensions. Le cosinus est le produit scalaire divisé par le produit des
        normes. Cette règle illustre un choix de score ; certains systèmes, dont le DPR utilisé dans l’article
        RAG, utilisent le produit scalaire.
      </p>
    </Lab>
  )
}
function Paging() {
  const [phase, setPhase] = useState(0)
  const owners: (string | null)[][] = [
    ["A₀", "B₀", "A₁", null],
    ["A₀", null, "A₁", null],
    ["A₀", "C₀", "A₁", null],
  ]
  const states = owners[phase]
  return (
    <Lab title="Relier les positions logiques aux blocs physiques">
      <Selector
        label="Événement"
        items={["A et B en cours", "B se termine", "C arrive"]}
        index={phase}
        select={setPhase}
      />
      <div className="lab-board">
        <div className="extra-pages">
          {states.map((owner, i) => (
            <div key={i} className={"extra-page " + (!owner ? "empty" : "")}>
              <small>Bloc physique {i}</small>
              <strong>{owner ?? "libre"}</strong>
            </div>
          ))}
        </div>
        <div className="lab-track">
          <span className="lab-track-label">Table de A</span>
          <span>Positions 0–3 → bloc 0 · positions 4–5 → bloc 2</span>
        </div>
      </div>
      <Readout>
        {
          [
            "B occupe le bloc 1. Les deux blocs de A sont disjoints en mémoire.",
            "Le bloc 1 peut être réutilisé. La table de A conserve les mêmes entrées.",
            "Le nouveau bloc logique de C utilise le bloc physique 1. Les positions de A gardent leurs adresses.",
          ][phase]
        }
      </Readout>
      <p className="lab-caption">
        Blocs fictifs de quatre positions. Cet exemple suppose une allocation sans partage ni rétention en
        cache de préfixe. L’ordre de réallocation choisi illustre un cas possible.
      </p>
    </Lab>
  )
}
export const extraDemos = {
  "probabilite-spec": ResidualSampling,
  "arbre-draft": DraftTree,
  "blocs-brouillon": DraftBlocks,
  "mtp-cibles": MtpTargets,
  "kv-budget": KvBudget,
  quantification: Quantization,
  experts: Experts,
  retrieval: Retrieval,
  pagination: Paging,
}

function ResidualSampling() {
  const [mix, setMix] = useState(0)
  const q = [
      [80, 20],
      [50, 50],
      [20, 80],
    ][mix],
    p = [50, 50]
  const kept = q.map((v, i) => Math.min(v, p[i])),
    missed = 100 - kept[0] - kept[1]
  return (
    <Lab title="Retrouver la distribution cible sur 100 unités de masse">
      <Selector
        label="Brouillon q(A) / q(B)"
        items={["80 / 20", "50 / 50", "20 / 80"]}
        index={mix}
        select={setMix}
      />
      <div className="lab-board">
        {q.map((v, i) => (
          <div key={i} className="lab-track">
            <strong>Token {i === 0 ? "A" : "B"}</strong>
            <div>
              <span>
                {v} proposés · {kept[i]} acceptés · {p[i] - kept[i]} par correction
              </span>
              <div
                className="extra-bar"
                role="img"
                aria-label={kept[i] + " unités conservées et " + (p[i] - kept[i]) + " de correction sur 100"}
              >
                <span style={{ width: kept[i] + "%", float: "left" }} />
                <span className="extra-residual" style={{ width: p[i] - kept[i] + "%", float: "left" }} />
              </div>
            </div>
          </div>
        ))}
      </div>
      <Readout>
        P(accepter | A) = {fr.format(kept[0] / q[0])}. P(accepter | B) = {fr.format(kept[1] / q[1])}.{" "}
        {missed === 0
          ? "Tout est accepté. Le résidu est nul."
          : missed +
            " unités sont rejetées puis réattribuées au token " +
            (kept[0] < 50 ? "A" : "B") +
            "."}{" "}
        La sortie atteint 50 unités pour A et 50 pour B.
      </Readout>
      <p className="lab-caption">
        Masses théoriques à une position, avec un préfixe fixé. Les hachures représentent le correctif. Un
        échantillon de cent tirages réels peut s’écarter de ces proportions.
      </p>
    </Lab>
  )
}
function DraftTree() {
  const choices = ["A", "A → C", "B", "B → D"]
  const parents = [["A"], ["A", "C"], ["B"], ["B", "D"]]
  const [i, setI] = useState(1)
  return (
    <Lab title="Lire le masque causal d’une branche">
      <Selector label="Position vérifiée" items={choices} index={i} select={setI} />
      <div className="lab-board">
        {[
          ["A", "C"],
          ["B", "D"],
        ].map((path, k) => (
          <div className="lab-track" key={k}>
            <span className="lab-track-label">Branche {k + 1}</span>
            <div className="lab-units">
              <span className="lab-unit lab-good">préfixe</span>
              {path.map((t) => (
                <span className={"lab-unit " + (parents[i].includes(t) ? "lab-good" : "lab-ghost")} key={t}>
                  {t} · {parents[i].includes(t) ? "visible" : "masqué"}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <Readout>
        La représentation du nœud {parents[i].at(-1)} accède au préfixe partagé puis à{" "}
        {parents[i].join(" et ")}. L’autre branche correspond à une continuation différente.
      </Readout>
      <p className="lab-caption">
        Arbre pédagogique de deux branches. Les états d’un nœud servent à prédire la position suivante sur ce
        chemin. Le dessin ne fixe ni la topologie ni la profondeur utilisées par un moteur.
      </p>
    </Lab>
  )
}
function DraftBlocks() {
  const [caseIndex, setCase] = useState(0)
  const count = caseIndex === 0 ? 15 : 7
  return (
    <Lab title="Que compte la taille du bloc de brouillon ?">
      <Selector
        label="Convention étudiée"
        items={["DFlash · article", "DSpark · carte Kimi K3"]}
        index={caseIndex}
        select={setCase}
      />
      <div className="lab-board">
        <div className="lab-track">
          <span className="lab-track-label">Bloc représenté</span>
          <div className="lab-units">
            <span className="lab-unit lab-good">Ancre</span>
            {Array.from({ length: count }, (_, i) => (
              <span className="lab-unit lab-neutral" key={i}>
                {i + 1}
              </span>
            ))}
          </div>
        </div>
      </div>
      <Readout>
        {caseIndex === 0
          ? "Le bloc de taille 16 de l’article DFlash contient une ancre et quinze positions à prédire."
          : "Sur la carte RadixArk/Kimi-K3-DSpark citée, block_size = 7 désigne les sept candidats. L’ancre porte la largeur de vérification à huit positions."}
      </Readout>
      <p className="lab-caption">
        L’ancre appartient déjà à la séquence. Le nombre de candidats fixe un maximum proposé, indépendant de
        la longueur finalement acceptée.
      </p>
    </Lab>
  )
}
