import { Fragment, useState, type CSSProperties, type ReactNode } from "react"
import type { Lesson } from "./types"
import { extraDemos } from "./extra-demos"
import { hardwareDemos } from "./hardware-demos"
import { Choices, Diagram, Note } from "./lab-controls"
import "./demos.css"

const sequence = (length: number) => Array.from({ length }, (_, i) => i)

function Unit({
  children,
  tone = "neutral",
}: {
  children: ReactNode
  tone?: "neutral" | "active" | "ghost" | "good" | "bad"
}) {
  return <span className={`lab-unit lab-${tone}`}>{children}</span>
}

function Track({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="lab-track">
      <span className="lab-track-label">{label}</span>
      <div className="lab-units">{children}</div>
    </div>
  )
}

function TokenDemo() {
  const [step, setStep] = useState(1)
  const prompt = ["Le", "ciel", "est"]
  const output = ["bleu", "ce", "soir"]
  const inputs = step <= 1 ? prompt : [output[step - 2]]
  const retained = step === 0 ? [] : [...prompt, ...output.slice(0, step - 1)]
  const notes = [
    "Trois identifiants attendent dans le prompt. Aucun état KV n’a encore été calculé.",
    "Le prefill écrit trois positions de KV. Les scores de la dernière position donnent « bleu », premier token de sortie.",
    "Le decode reçoit « bleu » et inscrit sa position dans le cache. Les scores de cette position donnent « ce ».",
    "Le decode reçoit « ce », lit les positions précédentes et produit « soir ». Son KV sera écrit si le moteur traite « soir » au tour suivant.",
  ]
  return (
    <Diagram title="Suivre un token du prompt à la sortie">
      <Choices
        label="État"
        value={step}
        onChange={setStep}
        options={["Entrée", "Prefill", "Decode 1", "Decode 2"].map((label, value) => ({ label, value }))}
      />
      <div className="lab-board">
        <Track label={step === 0 ? "En attente" : "Tokens traités au tour"}>
          {inputs.map((t) => (
            <Unit key={t} tone="active">
              {t}
            </Unit>
          ))}
        </Track>
        <Track label="Positions en cache KV">
          {retained.length ? (
            retained.map((t) => (
              <Unit key={t} tone="good">
                {t}
              </Unit>
            ))
          ) : (
            <Unit tone="ghost">vide</Unit>
          )}
        </Track>
        <Track label="Sortie cumulée">
          {step ? (
            output.slice(0, step).map((t, i) => (
              <Unit key={t} tone={i + 1 === step ? "active" : "neutral"}>
                {t}
              </Unit>
            ))
          ) : (
            <Unit tone="ghost">aucun token</Unit>
          )}
        </Track>
      </div>
      <Note>{notes[step]}</Note>
      <p className="lab-caption">
        Séquence construite, avec un mot par identifiant pour cet exemple. Chaque case KV représente les
        vecteurs associés à une position.
      </p>
    </Diagram>
  )
}

const cached = ["Le", "ciel", "est", "bleu", "ce", "matin"]
const prefixExamples = [
  { label: "Changer la fin", value: "Le ciel est bleu ce soir" },
  { label: "Changer le début", value: "Un ciel est bleu ce matin" },
  { label: "Prolonger", value: "Le ciel est bleu ce matin encore" },
]

function PrefixDemo() {
  const [prompt, setPrompt] = useState(prefixExamples[0].value)
  const [block, setBlock] = useState(2)
  const words = prompt.trim() ? prompt.trim().split(/\s+/u) : []
  const mismatch = words.findIndex((t, i) => t !== cached[i])
  const match = mismatch === -1 ? words.length : mismatch
  const reused = Math.floor(match / block) * block
  return (
    <Diagram title="Où s’arrête le préfixe réutilisable ?">
      <label className="lab-field">
        Nouveau prompt
        <textarea
          className="prefix-prompt"
          rows={3}
          value={prompt}
          maxLength={110}
          onChange={(e) => setPrompt(e.target.value)}
        />
      </label>
      <div className="lab-choices" role="group" aria-label="Exemples de modification">
        {prefixExamples.map((ex) => (
          <button
            type="button"
            key={ex.label}
            aria-pressed={prompt === ex.value}
            onClick={() => setPrompt(ex.value)}
          >
            {ex.label}
          </button>
        ))}
      </div>
      <Choices
        label="Tokens par bloc"
        value={block}
        onChange={setBlock}
        options={[1, 2, 4].map((value) => ({ value, label: String(value) }))}
      />
      <div className="lab-board">
        <Track label="Prompt en cache">
          {cached.map((t, i) => (
            <Unit key={i}>{t}</Unit>
          ))}
        </Track>
        <Track label="Nouveau prompt">
          {words.length ? (
            words.map((t, i) => (
              <Fragment key={i}>
                {i > 0 && i % block === 0 && (
                  <span className="lab-seam" aria-label="frontière de bloc">
                    │
                  </span>
                )}
                <Unit tone={i < reused ? "good" : i < match ? "active" : "neutral"}>{t}</Unit>
              </Fragment>
            ))
          ) : (
            <Unit tone="ghost">vide</Unit>
          )}
        </Track>
      </div>
      <Note>
        <b>{match}</b> tokens consécutifs identiques · <b>{reused}</b> positions couvertes par des blocs
        complets · <b>{words.length - reused}</b> positions hors de ces blocs.
      </Note>
      <p className="lab-caption">
        Les traits délimitent les blocs. Ici, un mot délimité par des espaces vaut un identifiant. Le calcul
        suppose les blocs présents, la même cible et les mêmes entrées auxiliaires. Il compte la couverture du
        cache, avant tout calcul nécessaire aux logits de sortie.
      </p>
    </Diagram>
  )
}

const draftCases = [
  { label: "Rejet au milieu", tokens: ["un", "ciel", "gris", "demain"] },
  { label: "Accord complet", tokens: ["un", "ciel", "bleu", "ici"] },
  { label: "Rejet immédiat", tokens: ["le", "ciel", "bleu", "ici"] },
]
const targetTrace = ["un", "ciel", "bleu", "ici", "."]

function SpecDemo() {
  const [scenario, setScenario] = useState(0)
  const [verified, setVerified] = useState(false)
  const proposed = draftCases[scenario].tokens
  const mismatch = proposed.findIndex((word, i) => word !== targetTrace[i])
  const accepted = mismatch < 0 ? proposed.length : mismatch
  const emitted = targetTrace.slice(0, accepted + 1)
  function changeCase(next: number) {
    setScenario(next)
    setVerified(false)
  }
  return (
    <Diagram title="Vérifier quatre propositions">
      <Choices
        label="Brouillon"
        value={scenario}
        onChange={changeCase}
        options={draftCases.map(({ label }, value) => ({ label, value }))}
      />
      <div className="lab-board">
        <Track label="Tokens proposés">
          {proposed.map((t, i) => (
            <Unit
              key={i}
              tone={!verified ? "neutral" : i < accepted ? "good" : i === accepted ? "bad" : "ghost"}
            >
              {t}
            </Unit>
          ))}
        </Track>
        <Track label="Décision">
          {proposed.map((_, i) => (
            <Unit
              key={i}
              tone={!verified ? "ghost" : i < accepted ? "good" : i === accepted ? "bad" : "ghost"}
            >
              {!verified ? "?" : i < accepted ? "✓ accord" : i === accepted ? "× rejet" : "écarté"}
            </Unit>
          ))}
        </Track>
        <Track label="Sortie validée">
          {verified ? (
            emitted.map((t, i) => (
              <Unit key={i} tone={i === accepted ? "active" : "good"}>
                {t}
              </Unit>
            ))
          ) : (
            <Unit tone="ghost">à vérifier</Unit>
          )}
        </Track>
      </div>
      <button className="lab-action" type="button" onClick={() => setVerified((v) => !v)}>
        {verified ? "Revoir le brouillon" : "Vérifier avec la cible"}
      </button>
      <Note>
        {!verified
          ? "Le brouillon est provisoire. Lancez la vérification pour voir quels tokens rejoignent la séquence."
          : mismatch < 0
            ? "4 accords sur 4. La cible ajoute « . » à partir de la dernière position vérifiée. Cette passe émet cinq tokens."
            : `${accepted} accord(s) sur 4. Au premier désaccord, la cible émet « ${targetTrace[accepted]} ». Les propositions suivantes dépendaient du token rejeté. Cette passe émet ${emitted.length} token(s).`}
      </Note>
      <p className="lab-caption">
        Trace déterministe construite. À chaque position, la règle gloutonne choisit le score maximal de la
        cible. L’échantillonnage probabiliste utilise une autre règle d’acceptation.
      </p>
    </Diagram>
  )
}

const routes = [
  {
    name: "Déploiement",
    nodes: [
      ["Git", "Le dépôt conserve les manifestes décrivant le service souhaité."],
      [
        "Argo CD",
        "Argo CD compare ces manifestes aux ressources du cluster et synchronise la déclaration KServe.",
      ],
      [
        "KServe",
        "Son contrôleur réconcilie la ressource déclarée avec les composants de service nécessaires.",
      ],
      [
        "Pod sur OpenShift",
        "OpenShift planifie les pods selon les ressources et les contraintes disponibles.",
      ],
    ],
  },
  {
    name: "Requête",
    nodes: [
      ["Client", "Le client envoie le prompt au point de terminaison exposé."],
      [
        "Point d’accès",
        "Le routage dirige la requête vers le service d’inférence. Le composant réseau exact dépend de l’installation.",
      ],
      [
        "vLLM / SGLang",
        "Le moteur prépare les entrées, ordonnance les séquences et pilote les opérations sur GPU.",
      ],
      [
        "GPU",
        "Le GPU exécute les noyaux de calcul pour produire les représentations et les scores. Le moteur renvoie ensuite la sortie au client.",
      ],
    ],
  },
]
function PlatformDemo() {
  const [selected, setSelected] = useState<[number, number]>([0, 1])
  const [lane, index] = selected
  return (
    <Diagram title="Suivre un déploiement ou une requête">
      <div className="lab-board lab-routes">
        {routes.map((r, row) => (
          <div key={r.name}>
            <span className="lab-track-label">{r.name}</span>
            <div className="lab-route" role="group" aria-label={r.name}>
              {r.nodes.map(([name], col) => (
                <Fragment key={name}>
                  {col > 0 && (
                    <span className="lab-arrow" aria-hidden="true">
                      →
                    </span>
                  )}
                  <button
                    type="button"
                    aria-pressed={lane === row && col === index}
                    onClick={() => setSelected([row, col])}
                  >
                    {name}
                  </button>
                </Fragment>
              ))}
            </div>
          </div>
        ))}
      </div>
      <Note>
        <b>{routes[lane].nodes[index][0]}.</b> {routes[lane].nodes[index][1]}
      </Note>
      <p className="lab-caption">
        Parcours logique sous KServe. La synchronisation GitOps intervient lorsqu’un état déclaré évolue. Le
        trafic d’inférence atteint directement le service exposé par le cluster.
      </p>
    </Diagram>
  )
}

function TensorDemo() {
  const [batch, setBatch] = useState(0)
  const [[token, channel], setCell] = useState([1, 2])
  const at = (t: number, c: number) => 100 * batch + 10 * t + c
  return (
    <Diagram title="Indexer un tenseur à trois axes">
      <Choices
        label="Élément du lot b"
        value={batch}
        onChange={setBatch}
        options={[
          { value: 0, label: "b = 0" },
          { value: 1, label: "b = 1" },
        ]}
      />
      <div className="lab-board lab-matrix-board">
        <div className="lab-matrix" role="group" aria-label="Choisir une position et un canal">
          <span aria-hidden="true" />
          {sequence(4).map((c) => (
            <span className="lab-axis-label" key={c}>
              c{c}
            </span>
          ))}
          {sequence(3).map((t) => (
            <Fragment key={t}>
              <span className="lab-axis-label">t{t}</span>
              {sequence(4).map((c) => (
                <button
                  type="button"
                  key={c}
                  aria-pressed={t === token && c === channel}
                  aria-label={`Position ${t}, canal ${c}, valeur ${at(t, c)}`}
                  onClick={() => setCell([t, c])}
                >
                  {at(t, c)}
                </button>
              ))}
            </Fragment>
          ))}
        </div>
        <div className="lab-equation">
          <small>Forme de X</small>
          <b>[2, 3, 4]</b>
          <span>lot × positions × canaux</span>
        </div>
      </div>
      <Note>
        La tranche <b>X[{batch}, :, :]</b> contient 3 × 4 scalaires. La case sélectionnée donne{" "}
        <b>
          X[{batch}, {token}, {channel}] = {at(token, channel)}
        </b>
        .
      </Note>
      <p className="lab-caption">
        Valeurs construites selon 100b + 10t + c pour rendre chaque indice lisible. L’ordre des axes est une
        convention de cet exemple.
      </p>
    </Diagram>
  )
}

const traces = [
  { label: "Exemple de la fiche", queue: 30, times: [120, 150, 210, 240] },
  { label: "Régulier", queue: 30, times: [90, 115, 140, 165] },
  { label: "Attente initiale", queue: 90, times: [150, 175, 200, 225] },
  { label: "Pause en sortie", queue: 30, times: [90, 115, 190, 215] },
]
function TimelineDemo() {
  const [selected, setSelected] = useState(0)
  const { times, queue } = traces[selected]
  const last = times[times.length - 1]
  const gaps = times.slice(1).map((t, i) => t - times[i])
  const mean = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(
    (last - times[0]) / gaps.length,
  )
  return (
    <Diagram title="Lire les temps d’arrivée d’un flux">
      <Choices
        label="Trace"
        value={selected}
        onChange={setSelected}
        options={traces.map(({ label }, value) => ({ label, value }))}
      />
      <div className="lab-board lab-timeboard">
        <div className="lab-ruler" aria-label="Axe temporel de 0 à 250 millisecondes">
          {[0, 50, 100, 150, 200, 250].map((t) => (
            <span key={t} style={{ left: `${t / 2.5}%` }}>
              {t}
            </span>
          ))}
        </div>
        <div className="lab-time-axis" aria-hidden="true">
          <span className="lab-time-queue" style={{ width: `${queue / 2.5}%` }} />
          <span
            className="lab-time-first"
            style={{ left: `${queue / 2.5}%`, width: `${(times[0] - queue) / 2.5}%` }}
          />
          <span
            className="lab-time-rest"
            style={{ left: `${times[0] / 2.5}%`, width: `${(last - times[0]) / 2.5}%` }}
          />
          {times.map((t, i) => (
            <i key={i} style={{ left: `${t / 2.5}%` }}>
              <b>y{i + 1}</b>
            </i>
          ))}
        </div>
        <div className="lab-time-legend">
          Envoi à 0 ms · Fin d’attente à {queue} ms · Réceptions à {times.join(" / ")} ms
        </div>
      </div>
      <Note>
        <b>TTFT = {times[0]} ms.</b> Les trois ITL valent {gaps.join(" / ")} ms. Temps moyen par token après
        le premier = ({last} − {times[0]}) / 3 = <b>{mean} ms</b>.
      </Note>
      <p className="lab-caption">
        Trace fictive à horloge unique. Chaque événement reçu contient exactement un token. Un transport qui
        regroupe plusieurs tokens change l’interprétation des intervalles observés.
      </p>
    </Diagram>
  )
}

function GqaDemo() {
  const [heads, setHeads] = useState(2)
  const [selected, setSelected] = useState(2)
  const q = 8,
    group = q / heads
  const x = (n: number, size: number) => 32 + ((n + 0.5) * 368) / size
  const kv = Math.floor(selected / group)
  return (
    <Diagram title="Relier les têtes de requête aux têtes KV">
      <Choices
        label="Géométrie"
        value={heads}
        onChange={setHeads}
        options={[
          { value: 8, label: "MHA · 8 KV" },
          { value: 2, label: "GQA · 2 KV" },
          { value: 1, label: "MQA · 1 KV" },
        ]}
      />
      <div className="lab-board">
        <svg
          className="lab-wires"
          viewBox="0 0 412 124"
          role="img"
          aria-label={`Huit têtes Q et ${heads} têtes KV. Q${selected} utilise KV${kv}.`}
        >
          <text x="0" y="23">
            Q
          </text>
          <text x="0" y="107">
            KV
          </text>
          {sequence(q).map((i) => (
            <line
              key={i}
              className={i === selected ? "picked" : ""}
              x1={x(i, q)}
              y1="34"
              x2={x(Math.floor(i / group), heads)}
              y2="84"
            />
          ))}
          {sequence(q).map((i) => (
            <g key={i} className={i === selected ? "picked" : ""}>
              <rect x={x(i, q) - 15} y="6" width="30" height="28" rx="4" />
              <text x={x(i, q)} y="25" textAnchor="middle">
                {i}
              </text>
            </g>
          ))}
          {sequence(heads).map((i) => (
            <g key={i} className={i === kv ? "picked" : ""}>
              <rect x={x(i, heads) - 16} y="84" width="32" height="28" rx="4" />
              <text x={x(i, heads)} y="103" textAnchor="middle">
                {i}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <label className="lab-slider">
        <span>Suivre Q{selected}</span>
        <input
          type="range"
          min="0"
          max="7"
          step="1"
          value={selected}
          onChange={(e) => setSelected(Number(e.target.value))}
        />
      </label>
      <Note>
        <b>
          Q{selected} → KV{kv}.
        </b>{" "}
        {group} tête(s) Q par paire K/V. À dimension de tête et précision constantes, les octets KV bruts par
        position valent <b>{heads}/8</b> du cas MHA représenté.
      </Note>
      <p className="lab-caption">
        Chaque tête Q calcule ses propres scores. Les traits indiquent le partage de K et V dans une couche,
        avant tout partitionnement entre GPU.
      </p>
    </Diagram>
  )
}

function VisionDemo() {
  const [stride, setStride] = useState(2)
  const [depth, setDepth] = useState(1)
  const [cursor, setCursor] = useState<[number, number]>([1, 1])
  const input = 11
  const field = 3 + (depth - 1) * 2 * stride
  const out = Math.floor((input - field) / stride) + 1
  const y = Math.min(cursor[0], out - 1),
    x = Math.min(cursor[1], out - 1)
  return (
    <Diagram title="Projeter un pixel de sortie sur son entrée">
      <Choices
        label="Pas de la première couche"
        value={stride}
        onChange={setStride}
        options={[1, 2, 3].map((value) => ({ value, label: String(value) }))}
      />
      <Choices
        label="Profondeur"
        value={depth}
        onChange={setDepth}
        options={[
          { value: 1, label: "Un noyau 3 × 3" },
          { value: 2, label: "Deux noyaux 3 × 3" },
        ]}
      />
      <div className="lab-board lab-vision">
        <div>
          <span className="lab-track-label">
            Entrée · {input} × {input}
          </span>
          <div
            className="lab-pixelgrid"
            style={{ "--cells": input } as CSSProperties}
            aria-label={`Champ réceptif de ${field} par ${field} pixels`}
          >
            {sequence(input * input).map((i) => {
              const row = Math.floor(i / input),
                col = i % input
              const hit =
                row >= y * stride && row < y * stride + field && col >= x * stride && col < x * stride + field
              return <span key={i} className={hit ? "hit" : ""} />
            })}
          </div>
        </div>
        <div className="lab-vision-output" style={{ "--cells": out } as CSSProperties}>
          <span className="lab-track-label">
            Sortie · {out} × {out}
          </span>
          <div
            className="lab-outputgrid"
            role="group"
            aria-label="Choisir un pixel de sortie avec les flèches"
            onKeyDown={(event) => {
              const offsets: Record<string, [number, number]> = {
                ArrowUp: [-1, 0],
                ArrowDown: [1, 0],
                ArrowLeft: [0, -1],
                ArrowRight: [0, 1],
              }
              const delta = offsets[event.key]
              if (!delta) return
              event.preventDefault()
              const row = Math.max(0, Math.min(out - 1, y + delta[0]))
              const col = Math.max(0, Math.min(out - 1, x + delta[1]))
              setCursor([row, col])
              ;(event.currentTarget.children[row * out + col] as HTMLButtonElement).focus()
            }}
          >
            {sequence(out * out).map((i) => {
              const row = Math.floor(i / out),
                col = i % out
              return (
                <button
                  type="button"
                  key={i}
                  tabIndex={row === y && col === x ? 0 : -1}
                  aria-label={`Sortie ligne ${row}, colonne ${col}`}
                  aria-pressed={row === y && col === x}
                  onClick={() => setCursor([row, col])}
                >
                  {row === y && col === x ? "●" : ""}
                </button>
              )
            })}
          </div>
        </div>
      </div>
      {out > 1 && <div className="lab-pixel-picker" role="group" aria-label="Coordonnées du pixel de sortie">
        <label>Ligne
          <select value={y} onChange={(event) => setCursor([Number(event.target.value), x])}>
            {sequence(out).map(index => <option key={index}>{index}</option>)}
          </select>
        </label>
        <label>Colonne
          <select value={x} onChange={(event) => setCursor([y, Number(event.target.value)])}>
            {sequence(out).map(index => <option key={index}>{index}</option>)}
          </select>
        </label>
      </div>}
      <Note>
        La sortie{" "}
        <b>
          [{y}, {x}]
        </b>{" "}
        dépend d’une région de{" "}
        <b>
          {field} × {field}
        </b>{" "}
        pixels, depuis l’entrée [{y * stride}, {x * stride}]. Se déplacer d’une case de sortie décale cette
        région de {stride} pixel(s).
      </Note>
      <p className="lab-caption">
        Convolutions sans remplissage, dilatation 1. Sélectionnez une sortie dans la grille, ou utilisez les
        flèches du clavier. La seconde couche éventuelle a un pas de 1. Le champ réceptif théorique indique
        les pixels susceptibles de contribuer.
      </p>
    </Diagram>
  )
}

const demos = {
  ...extraDemos,
  ...hardwareDemos,
  tokens: TokenDemo,
  prefix: PrefixDemo,
  speculation: SpecDemo,
  platform: PlatformDemo,
  tensor: TensorDemo,
  timeline: TimelineDemo,
  gqa: GqaDemo,
  vision: VisionDemo,
}
export function Demo({ kind }: { kind: NonNullable<Lesson["demo"]> }) {
  const Component = demos[kind]
  return <Component />
}
