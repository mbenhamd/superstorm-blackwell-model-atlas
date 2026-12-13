import { useMemo, useState } from "react"
import "./ssl-lab.css"
import fashionRecords from "../public/figures/ateliers/fashion-test-0-1.json"

type Mode = "mae" | "dinov2" | "dinov3"

const modes: Record<Mode, { title: string; lead: string }> = {
  mae: {
    title: "MAE · reconstruire les patches absents",
    lead: "Le codeur traite les fragments visibles. Le décodeur prédit ensuite chaque position de l’image. Le masque indique quelles prédictions seront évaluées.",
  },
  dinov2: {
    title: "DINOv2 · aligner deux vues",
    lead: "L’enseignant et l’étudiant regardent des recadrages différents d’une même image et comparent leurs distributions de prototypes.",
  },
  dinov3: {
    title: "DINOv3 · conserver les relations locales",
    lead: "L’ancrage Gram compare les similarités entre patches, et permet aux coordonnées des vecteurs de changer ensemble.",
  },
}

type PatchMode = "source" | "visible" | "target"
const pixels = fashionRecords[0].pixels
const patchOrder = [0, 5, 10, 15, 2, 7, 8, 13, 1, 4, 11, 14, 3, 6, 9, 12]

function PatchTile({ index, mode, masked }: { index: number; mode: PatchMode; masked: Set<number> }) {
  const patchRow = Math.floor(index / 4)
  const patchCol = index % 4
  const hidden = mode === "visible" && masked.has(index)
  const targetBlank = mode === "target" && !masked.has(index)
  return (
    <svg
      className={`ssl-patch-tile ${hidden || targetBlank ? "is-hidden" : ""}`}
      viewBox="0 0 7 7"
      shapeRendering="crispEdges"
      role="img"
      aria-label={`patch ${index + 1}, ${hidden ? "masqué" : targetBlank ? "non ciblé" : "pixel Fashion-MNIST"}`}
    >
      {!hidden &&
        !targetBlank &&
        Array.from({ length: 49 }, (_, cell) => {
          const y = patchRow * 7 + Math.floor(cell / 7)
          const x = patchCol * 7 + (cell % 7)
          const value = pixels[y][x]
          return (
            <rect
              key={cell}
              x={cell % 7}
              y={Math.floor(cell / 7)}
              width="1"
              height="1"
              fill={`rgb(${value},${value},${value})`}
            />
          )
        })}
      {(hidden || targetBlank) && <path d="M0 0L7 7M7 0L0 7" stroke="var(--ssl-amber)" strokeWidth=".35" />}
    </svg>
  )
}

function PatchImage({ masked, mode = "source" }: { masked: Set<number>; mode?: PatchMode }) {
  return (
    <div
      className="ssl-patch-image"
      role="img"
      aria-label={mode === "target"
        ? `Cible de reconstruction. Nombre de patches évalués : ${masked.size}.`
        : `Échantillon Fashion-MNIST. Nombre de patches visibles : ${16 - masked.size} sur 16.`}
    >
      {Array.from({ length: 16 }, (_, index) => (
        <PatchTile key={index} index={index} mode={mode} masked={masked} />
      ))}
    </div>
  )
}

function MaeAccounting({ visible, masked }: { visible: number; masked: number }) {
  const encoderTokens = visible + 1
  const patchPairs = visible * visible
  const attentionPairs = encoderTokens * encoderTokens
  return (
    <div className="ssl-accounting" aria-label="Comptage des tokens et des paires d’attention">
      <div className="ssl-accounting-flow">
        <div><span>{visible === 1 ? "patch visible" : "patches visibles"}</span><strong>{visible}</strong></div>
        <b>+</b>
        <div><span>jeton de classe</span><strong>1</strong></div>
        <b>=</b>
        <div className="is-accent"><span>tokens du codeur</span><strong>{encoderTokens}</strong></div>
      </div>
      <div className="ssl-accounting-line">
        <span>paires patch–patch (hors classe)</span>
        <strong>{visible} × {visible} = {patchPairs}</strong>
      </div>
      <div className="ssl-accounting-line">
        <span>total des paires, classe incluse</span>
        <strong>{encoderTokens} × {encoderTokens} = {attentionPairs}</strong>
      </div>
      <div className="ssl-accounting-line is-target">
        <span>cibles du décodeur</span>
        <strong>{masked === 1 ? "1 position évaluée" : `${masked} positions évaluées`}</strong>
      </div>
    </div>
  )
}

function MaeView() {
  const [visible, setVisible] = useState(4)
  const mask = useMemo(() => new Set(patchOrder.slice(visible)), [visible])
  const percent = ((mask.size / 16) * 100).toLocaleString("fr-FR")
  return (
    <div className="ssl-view">
      <div className="ssl-flow">
        <div>
          <b>Image originale</b>
          <PatchImage masked={new Set()} />
        </div>
        <span className="ssl-arrow">→</span>
        <div>
          <b>Entrée du codeur</b>
          <PatchImage masked={mask} mode="visible" />
        </div>
        <span className="ssl-arrow">→</span>
        <div>
          <b>Pixels évalués</b>
          <PatchImage masked={mask} mode="target" />
        </div>
      </div>
      <label className="ssl-range">
        Patches visibles{" "}
        <output>
          {visible}/16 · {percent} % masqués
        </output>
        <input
          type="range"
          min="1"
          max="15"
          step="1"
          value={visible}
          onChange={(event) => setVisible(Number(event.target.value))}
        />
      </label>
      <MaeAccounting visible={visible} masked={mask.size} />
      <p className="ssl-reading">
        <strong>
          Le codeur reçoit {visible} fragment{visible > 1 ? "s" : ""} sur 16. La perte porte sur {mask.size === 1 ? "le fragment masqué" : `les ${mask.size} fragments masqués`}.
        </strong>{" "}
        Les croix marquent les positions écartées à chaque étape. La dernière grille montre les pixels d’origine à retrouver. Chaque tuile contient 7 × 7 pixels. Déplacer le curseur révèle les mêmes tuiles dans un ordre fixe pour faciliter la comparaison. Dans l’article, les positions sont tirées au hasard. Image de test nº 0 de Fashion-MNIST (Zalando).
      </p>
    </div>
  )
}

function softmax(logits: number[], temperature: number) {
  const scaled = logits.map((value) => value / temperature)
  const max = Math.max(...scaled)
  const exps = scaled.map((value) => Math.exp(value - max))
  const total = exps.reduce((sum, value) => sum + value, 0)
  return exps.map((value) => value / total)
}

function DinoView() {
  const [temperature, setTemperature] = useState(0.1)
  const teacherLogits = [0.42, 0.34, 0.16, 0.08]
  const studentLogits = [0.38, 0.29, 0.18, 0.05]
  const teacher = softmax(teacherLogits, temperature)
  const student = softmax(studentLogits, 0.1)
  const crossEntropy = -teacher.reduce((sum, value, index) => sum + value * Math.log(student[index]), 0)
  const contributions = teacher.map((value, index) => -value * Math.log(student[index]))
  const contributionScale = 1.5
  return (
    <div className="ssl-view">
      <div className="ssl-dino-flow">
        <div>
          <b>Vue large · enseignant</b>
          <PatchImage masked={new Set()} />
          <small>logits [0,42 · 0,34 · 0,16 · 0,08]</small>
        </div>
        <div>
          <b>Vue locale · étudiant</b>
          <div className="ssl-patch-image ssl-crop" role="img" aria-label="Recadrage sur quatre patches de la bottine">
            {[9, 10, 13, 14].map(index => <PatchTile key={index} index={index} mode="source" masked={new Set()} />)}
          </div>
          <small>logits [0,38 · 0,29 · 0,18 · 0,05]</small>
        </div>
      </div>
      <label className="ssl-range">
        Température de l’enseignant <output>{temperature.toFixed(2).replace(".", ",")}</output>
        <input
          type="range"
          min="0.05"
          max="0.5"
          step="0.01"
          value={temperature}
          onChange={(event) => setTemperature(Number(event.target.value))}
        />
      </label>
      <div className="ssl-distribution">
        <div className="ssl-probability-head">
          <span>Prototype</span>
          <b>Cible p<sub>t</sub></b>
          <b>Étudiant p<sub>s</sub></b>
        </div>
        {teacher.map((value, index) => (
          <div key={index}>
            <span>nº {index + 1}</span>
            {[value, student[index]].map((probability, role) => (
              <span className="ssl-probability" key={role}>
                <span><i style={{ width: `${probability * 100}%` }} /></span>
                <em>{(probability * 100).toFixed(1).replace(".", ",")} %</em>
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="ssl-metric">
        <strong>
          −Σ p<sub>t</sub> log p<sub>s</sub> = {crossEntropy.toFixed(3).replace(".", ",")}
        </strong>
        <span>
          Avec une température fixe de 0,10, l’étudiant prédit p<sub>s</sub> = [{student.map(v => v.toLocaleString("fr-FR", { maximumFractionDigits: 3 })).join(" · ")}].
        </span>
      </div>
      <div className="ssl-contribution" aria-label="Contributions des quatre prototypes à la cross-entropy">
        <div className="ssl-contribution-head"><span>p<sub>t</sub> × −log(p<sub>s</sub>)</span><b>échelle fixe · 0 → 1,50</b></div>
        {contributions.map((value, index) => (
          <div className="ssl-contribution-row" key={index}>
            <span>prototype {index + 1}</span>
            <i style={{ width: `${Math.min(100, value / contributionScale * 100)}%` }} />
            <strong>{value.toFixed(3).replace(".", ",")}</strong>
          </div>
        ))}
      </div>
      <p className="ssl-reading">
        L’exercice isole une seule paire de vues et quatre prototypes. Les scores sont choisis à la main. Le curseur modifie la cible pendant que la prédiction de l’étudiant reste fixe. Une température plus basse concentre la cible sur le prototype préféré de l’enseignant. Ici, un softmax transforme les scores en probabilités. Dans DINOv2, l’option Sinkhorn-Knopp équilibre les cibles de l’enseignant sur un lot, pour les jetons de classe (DINO) comme pour les patches masqués (iBOT).
      </p>
    </div>
  )
}

type Vector = [number, number]
const reference: Vector[] = [
  [1, 0],
  [1, 0],
  [0, 1],
]
const normalize = ([x, y]: Vector): Vector => {
  const length = Math.hypot(x, y)
  return [x / length, y / length]
}
const rotate = ([x, y]: Vector, angle: number): Vector => [
  x * Math.cos(angle) - y * Math.sin(angle),
  x * Math.sin(angle) + y * Math.cos(angle),
]
const gram = (vectors: Vector[]) => vectors.map((a) => vectors.map((b) => a[0] * b[0] + a[1] * b[1]))
const frobenius = (a: number[][], b: number[][]) =>
  a.reduce((sum, row, i) => sum + row.reduce((inside, value, j) => inside + (value - b[i][j]) ** 2, 0), 0)

function GramTable({ label, matrix }: { label: string; matrix: number[][] }) {
  return (
    <table className="ssl-gram-table">
      <caption>{label}</caption>
      <thead>
        <tr>
          <th scope="col">·</th>
          {matrix.map((_, i) => (
            <th key={i} scope="col">
              p{i + 1}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {matrix.map((row, i) => (
          <tr key={i}>
            <th scope="row">p{i + 1}</th>
            {row.map((value, j) => (
              <td key={j} className={i === 0 && j === 1 ? "ssl-gram-focus" : undefined} style={{backgroundColor: `color-mix(in srgb, var(--ssl-teal) ${Math.round(Math.abs(value) * 26)}%, var(--panel))`}} aria-label={`${label}, p${i + 1}, p${j + 1}: ${value.toFixed(2).replace(".", ",")}`}>
                {value.toFixed(2).replace(".", ",")}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function VectorPlot({ vectors, mode, angle }: { vectors: Vector[]; mode: "together" | "local"; angle: number }) {
  const size = 220
  const origin = 110
  const scale = 70
  const colors = ["var(--ssl-teal)", "var(--ssl-amber)", "var(--accent)"]
  const point = ([x, y]: Vector) => [origin + x * scale, origin - y * scale]
  return (
    <div className="ssl-vector-plot">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Vecteurs de patches dans un plan de représentation">
        <line x1="20" y1={origin} x2="200" y2={origin} className="ssl-axis" />
        <line x1={origin} y1="20" x2={origin} y2="200" className="ssl-axis" />
        <text x="194" y="129">x₁</text><text x="83" y="18">x₂</text>
        {vectors.map((vector, index) => {
          const [x, y] = point(vector)
          const coincident = mode === "together" || angle === 0
          if (coincident && index === 1) return null
          const label = coincident && index === 0 ? "p1 = p2" : `p${index + 1}`
          const labelY = index === 0 && !coincident ? y + 18 : y - 10
          return <g key={index}>
            <line x1={origin} y1={origin} x2={x} y2={y} stroke={colors[index]} strokeWidth="3" markerEnd={`url(#ssl-arrow-${index})`} />
            <circle cx={x} cy={y} r="5" fill={colors[index]} />
            <text x={x} y={labelY} textAnchor="middle" className="ssl-vector-label">{label}</text>
            <defs><marker id={`ssl-arrow-${index}`} markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill={colors[index]} /></marker></defs>
          </g>
        })}
        {mode === "local" && <path d={`M${origin + 42} ${origin} A42 42 0 0 0 ${origin + Math.cos(angle) * 42} ${origin - Math.sin(angle) * 42}`} className="ssl-rotation-arc" />}
      </svg>
      <p><b>{mode === "together" ? "rotation commune" : "rotation de p2"}</b><br />θ = {Math.round(angle * 180 / Math.PI)}° · normes = 1</p>
    </div>
  )
}

function Dino3View() {
  const [mode, setMode] = useState<"together" | "local">("together")
  const [degrees, setDegrees] = useState(25)
  const angle = (degrees * Math.PI) / 180
  const student = reference.map((vector, index) =>
    normalize(rotate(vector, mode === "together" || index === 1 ? angle : 0)),
  )
  const targetGram = gram(reference)
  const studentGram = gram(student)
  const delta = frobenius(studentGram, targetGram)
  return (
    <div className="ssl-view">
      <div className="ssl-gram-wrap">
        <div>
          <b>
            Enseignant · G<sub>G</sub> = X<sub>G</sub>X<sub>G</sub>ᵀ
          </b>
          <GramTable label="Matrice de référence" matrix={targetGram} />
        </div>
        <div className="ssl-gram-controls">
          <label>
            <input type="radio" name="rotation-gram" checked={mode === "together"} onChange={() => setMode("together")} /> Tourner
            les 3 vecteurs
          </label>
          <label>
            <input type="radio" name="rotation-gram" checked={mode === "local"} onChange={() => setMode("local")} /> Tourner
            seulement p2
          </label>
          <label className="ssl-range">
            Angle <output>{degrees}°</output>
            <input
              type="range"
              min="0"
              max="60"
              step="5"
              value={degrees}
              onChange={(event) => setDegrees(Number(event.target.value))}
            />
          </label>
        </div>
        <div>
          <b>
            Étudiant · G<sub>S</sub> = X<sub>S</sub>X<sub>S</sub>ᵀ
          </b>
          <GramTable label="Matrice calculée" matrix={studentGram} />
        </div>
      </div>
      <div className="ssl-metric">
        <strong>
          ‖G<sub>S</sub> − G<sub>G</sub>‖²<sub>F</sub> = {delta.toFixed(3).replace(".", ",")}
        </strong>
        <span>
          Moyenne sur les 9 cases = {(delta / 9).toFixed(3).replace(".", ",")}. Une rotation commune conserve tous les produits scalaires. Pour un angle non nul, tourner p2 seul modifie quatre cases.
        </span>
      </div>
      <div className="ssl-gram-inspect">
        <VectorPlot vectors={student} mode={mode} angle={angle} />
        <div><b>Lire la cellule encadrée</b><p>p1 · p2 = <strong>{studentGram[0][1].toFixed(2).replace(".", ",")}</strong></p><p>La case symétrique p2 · p1 reçoit la même valeur. Quand seul p2 tourne, ce couple change avec l’angle.</p></div>
      </div>
      <p className="ssl-reading">
        <strong>Chaque case compare deux patches.</strong> Ici, les vecteurs de départ sont (1, 0), (1, 0) et (0, 1). L’équation 2 de l’article somme les écarts carrés. Le code publié calcule leur moyenne et peut aussi ramener les similarités négatives à zéro. Dans cet exercice, toutes les similarités sont positives ou nulles.
      </p>
    </div>
  )
}

export function SslLab({ lessonId = "mae" }: { lessonId?: string }) {
  const selected: Mode = lessonId === "dinov2" ? "dinov2" : lessonId === "dinov3" ? "dinov3" : "mae"
  return (
    <section className="ssl-lab" aria-label="Laboratoire de pré-entraînement auto-supervisé">
      <nav className="ssl-tabs" aria-label="Méthodes comparées">
        {(["mae", "dinov2", "dinov3"] as Mode[]).map((id) => (
          <a
            key={id}
            href={`#/notion/${id}?section=laboratoire`}
            aria-current={selected === id ? "page" : undefined}
            className={selected === id ? "is-active" : ""}
          >
            {id === "mae" ? "MAE" : id === "dinov2" ? "DINOv2" : "DINOv3"}
          </a>
        ))}
      </nav>
      <h3>{modes[selected].title}</h3>
      <p className="ssl-lead">{modes[selected].lead}</p>
      {selected === "mae" ? <MaeView /> : selected === "dinov2" ? <DinoView /> : <Dino3View />}
    </section>
  )
}
