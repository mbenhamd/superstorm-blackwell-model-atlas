import { useMemo, useState, type CSSProperties } from "react"
import "./mechanism-lab.css"

type LabId =
  | "filtre-convolutif"
  | "convolution"
  | "padding-image"
  | "stride"
  | "softmax"
  | "projection-affine"
  | "residuel"
  | "attention-visuelle"

const matrix = [
  [2, 1, 0, 2, 1],
  [1, 2, 1, 0, 2],
  [0, 1, 2, 1, 0],
  [2, 0, 1, 2, 1],
  [1, 1, 0, 1, 2],
]
const kernel = [
  [1, 0, -1],
  [1, 0, -1],
  [1, 0, -1],
]

const displayNumber = (value: number) =>
  Number.isInteger(value)
    ? String(value).replace("-", "−")
    : value.toFixed(1).replace("-", "−").replace(".", ",")
const displaySigned = (value: number) => (value < 0 ? `(${displayNumber(value)})` : displayNumber(value))

function ConvolutionLab({ id }: { id: LabId }) {
  const [row, setRow] = useState(1)
  const [col, setCol] = useState(1)
  const [pad, setPad] = useState(id === "padding-image")
  const [step, setStep] = useState(id === "stride" ? 2 : 1)
  const data = pad
    ? [[0, 0, 0, 0, 0, 0, 0], ...matrix.map((line) => [0, ...line, 0]), [0, 0, 0, 0, 0, 0, 0]]
    : matrix
  const outputRows = Math.floor((data.length - 3) / step) + 1
  const outputCols = Math.floor((data[0].length - 3) / step) + 1
  const r = Math.min(row, Math.max(0, outputRows - 1)) * step
  const c = Math.min(col, Math.max(0, outputCols - 1)) * step
  const products = kernel.flatMap((kr, y) => kr.map((weight, x) => (data[r + y]?.[c + x] ?? 0) * weight))
  const result = products.reduce((sum, value) => sum + value, 0)
  const output = Array.from({ length: outputRows }, (_, y) =>
    Array.from({ length: outputCols }, (_, x) =>
      kernel
        .flatMap((kr, ky) => kr.map((w, kx) => (data[y * step + ky]?.[x * step + kx] ?? 0) * w))
        .reduce((a, b) => a + b, 0),
    ),
  )
  const title =
    id === "padding-image"
      ? "Ajouter une bordure change la taille de sortie"
      : id === "stride"
        ? `Déplacer la fenêtre par pas de ${step}`
        : "Une fenêtre · neuf produits · une somme"
  return (
    <section className="mechanism-lab" aria-label={title}>
      <div className="mechanism-head">
        <h3>{title}</h3>
        <p>
          La fenêtre encadrée lit neuf valeurs. Le noyau est appliqué par corrélation croisée, la convention
          utilisée par la plupart des bibliothèques de réseaux neuronaux. Le nombre dans la case de sortie est
          la somme des produits correspondants.
        </p>
      </div>
      <div className="conv-toolbar">
        {id === "padding-image" && (
          <label>
            <input type="checkbox" checked={pad} onChange={(e) => setPad(e.target.checked)} /> bordure de
            zéros
          </label>
        )}
        {id === "stride" && (
          <label>
            Pas{" "}
            <select value={step} onChange={(e) => setStep(Number(e.target.value))}>
              <option value="1">1 pixel</option>
              <option value="2">2 pixels</option>
            </select>
          </label>
        )}
        <label>
          Ligne{" "}
          <input
            type="range"
            min="0"
            max={Math.max(0, outputRows - 1)}
            value={Math.min(row, outputRows - 1)}
            onChange={(e) => setRow(Number(e.target.value))}
          />
        </label>
        <label>
          Colonne{" "}
          <input
            type="range"
            min="0"
            max={Math.max(0, outputCols - 1)}
            value={Math.min(col, outputCols - 1)}
            onChange={(e) => setCol(Number(e.target.value))}
          />
        </label>
      </div>
      <div className="conv-layout">
        <div className="conv-board-wrap">
          <span>
            entrée {data[0].length} × {data.length}
          </span>
          <div className="conv-board" style={{ "--conv-cols": data[0].length } as CSSProperties}>
            {data.map((line, y) =>
              line.map((value, x) => {
                const border =
                  pad && (y === 0 || x === 0 || y === data.length - 1 || x === data[0].length - 1)
                const selected = y >= r && y < r + 3 && x >= c && x < c + 3
                return (
                  <span
                    key={`${y}-${x}`}
                    className={`${border ? "is-border" : "is-pixel"} ${selected ? "is-window" : ""}`}
                  >
                    {value}
                  </span>
                )
              }),
            )}
          </div>
          <small>
            fenêtre à ({r},{c}) · contour orange = fenêtre lue
            {pad && " · zéros ombrés = padding"}
          </small>
        </div>
        <div className="conv-equation">
          <div className="conv-products">
            {kernel.flatMap((kr, y) =>
              kr.map((weight, x) => (
                <span key={`${y}-${x}`}>
                  <b>{data[r + y]?.[c + x] ?? 0}</b>
                  <em>× {displayNumber(weight)}</em>
                  <strong>{displayNumber(products[y * 3 + x])}</strong>
                </span>
              )),
            )}
          </div>
          <strong>= {displayNumber(result)}</strong>
          <small>chaque case montre valeur × poids</small>
        </div>
        <div className="conv-board-wrap">
          <span>
            sortie {outputCols} × {outputRows}
          </span>
          <div className="conv-board output" style={{ "--conv-cols": outputCols } as CSSProperties}>
            {output.flatMap((line, y) =>
              line.map((value, x) => (
                <span
                  key={`${y}-${x}`}
                  className={y === Math.floor(r / step) && x === Math.floor(c / step) ? "is-selected" : ""}
                >
                  {displayNumber(value)}
                </span>
              )),
            )}
          </div>
          <small>
            case de sortie ({Math.floor(r / step)},{Math.floor(c / step)}) = {displayNumber(result)} · noyau
            [1, 0, −1] répété sur 3 lignes
          </small>
        </div>
      </div>
      <p className="mechanism-note">
        {pad
          ? `Sans bordure, la sortie serait ${matrix.length - 2} × ${matrix[0].length - 2}. Avec une bordure sur les quatre côtés, elle devient ${outputRows} × ${outputCols}.`
          : id === "stride"
            ? `Avec un pas de ${step}, la fenêtre saute ${step} positions à chaque lecture.`
            : "La même opération est répétée à chaque position valide."}
      </p>
    </section>
  )
}

function SoftmaxLab() {
  const [temperature, setTemperature] = useState(1)
  const logits = [2, 1, 0, -1]
  const probs = useMemo(() => {
    const ex = logits.map((x) => Math.exp(x / temperature))
    const z = ex.reduce((a, b) => a + b, 0)
    return ex.map((x) => x / z)
  }, [temperature])
  return (
    <section className="mechanism-lab" aria-label="Expérience softmax et température">
      <div className="mechanism-head">
        <h3>La température réorganise la confiance</h3>
        <p>Les logits restent les mêmes. Diviser par T avant softmax concentre ou étale la distribution.</p>
      </div>
      <div className="softmax-control">
        <label>
          Température T <output>{temperature.toFixed(1).replace(".", ",")}</output>
          <input
            type="range"
            min="0.5"
            max="2"
            step="0.1"
            value={temperature}
            onChange={(e) => setTemperature(Number(e.target.value))}
          />
        </label>
        <code>softmax([2, 1, 0, −1] / T)</code>
      </div>
      <div className="prob-bars">
        {probs.map((p, i) => (
          <div key={i}>
            <span>classe {i + 1}</span>
            <i style={{ width: `${p * 100}%` }} />
            <b>{(p * 100).toFixed(1).replace(".", ",")} %</b>
          </div>
        ))}
      </div>
      <p className="mechanism-note">
        À T = {temperature.toFixed(1).replace(".", ",")}, la première classe vaut{" "}
        {(probs[0] * 100).toFixed(1).replace(".", ",")} %. Une température plus basse rend l’écart entre les
        classes plus abrupt.
      </p>
    </section>
  )
}

function ProjectionLab() {
  const [x, setX] = useState(2)
  const y1 = 2 * x + 1
  const y2 = -x + 3
  return (
    <section className="mechanism-lab" aria-label="Expérience couche linéaire">
      <div className="mechanism-head">
        <h3>Une entrée devient deux sorties</h3>
        <p>Chaque ligne de W lit le même scalaire x. Le biais décale ensuite chaque sortie.</p>
      </div>
      <div className="projection-flow">
        <span className="tensor-chip">x = {displayNumber(x)}</span>
        <span className="flow-arrow">→</span>
        <div className="weight-matrix">
          <b>W · scalaire</b>
          <span>[ 2 ]</span>
          <span>[ −1 ]</span>
        </div>
        <span className="flow-arrow">+</span>
        <span className="tensor-chip">b = [1, 3]</span>
        <span className="flow-arrow">→</span>
        <div className="projection-result">
          <b>y</b>
          <span>
            2 × {displaySigned(x)} + 1 = {displayNumber(y1)}
          </span>
          <span>
            −1 × {displaySigned(x)} + 3 = {displayNumber(y2)}
          </span>
        </div>
      </div>
      <label className="range-wide">
        Entrée x <output>{displayNumber(x)}</output>
        <input type="range" min="-2" max="5" value={x} onChange={(e) => setX(Number(e.target.value))} />
      </label>
      <p className="mechanism-note">
        La première ligne amplifie x par 2. La seconde inverse son signe. Les poids forment ici une matrice 2
        × 1, adaptée à une entrée scalaire.
      </p>
    </section>
  )
}

function ResidualLab() {
  const [alpha, setAlpha] = useState(1)
  const input = 3
  const branch = -1
  const result = Number((input + alpha * branch).toFixed(1))
  return (
    <section className="mechanism-lab" aria-label="Expérience connexion résiduelle">
      <div className="mechanism-head">
        <h3>Le raccourci conserve une partie de l’entrée</h3>
        <p>La sortie additionne le signal direct et la branche transformée.</p>
      </div>
      <div className="residual-flow">
        <span className="residual-node">x = {input}</span>
        <div className="residual-branches">
          <span>
            raccourci <b>{input}</b>
          </span>
          <span>
            bloc F(x) <b>{branch}</b> × α
          </span>
        </div>
        <span className="flow-arrow">→</span>
        <strong>
          y = {input} + {alpha.toFixed(1)} × ({branch}) = {displayNumber(result)}
        </strong>
      </div>
      <label className="range-wide">
        Poids de la branche α <output>{alpha.toFixed(1).replace(".", ",")}</output>
        <input
          type="range"
          min="0"
          max="2"
          step="0.1"
          value={alpha}
          onChange={(e) => setAlpha(Number(e.target.value))}
        />
      </label>
      <p className="mechanism-note">
        À α = 0, le bloc est contourné et y = x. À α = 1, la transformation complète est ajoutée.
      </p>
    </section>
  )
}

function AttentionLab() {
  const [focus, setFocus] = useState(0)
  const weights = [
    [0.55, 0.25, 0.15, 0.05],
    [0.1, 0.6, 0.2, 0.1],
    [0.05, 0.15, 0.7, 0.1],
    [0.2, 0.1, 0.2, 0.5],
  ][focus]
  const values = [2, 4, 1, 3]
  const weighted = weights.map((weight, i) => Number((weight * values[i]).toFixed(2)))
  const sum = Number(weighted.reduce((a, b) => a + b, 0).toFixed(2))
  return (
    <section className="mechanism-lab" aria-label="Expérience attention visuelle">
      <div className="mechanism-head">
        <h3>Une position pondère les autres patches</h3>
        <p>
          Choisissez une requête. Chaque poids multiplie la valeur simple du patch, puis les contributions
          sont additionnées.
        </p>
      </div>
      <div className="attention-layout">
        <div className="attention-grid">
          {weights.map((w, i) => (
            <button
              key={i}
              type="button"
              className={i === focus ? "focus" : ""}
              onClick={() => setFocus(i)}
              style={{ opacity: 0.35 + w }}
            >
              {i + 1}
              <small>{values[i]}</small>
            </button>
          ))}
        </div>
        <div className="attention-bars">
          {weights.map((w, i) => (
            <div key={i}>
              <span>
                p{i + 1}: {w.toFixed(2)}
              </span>
              <i style={{ width: `${w * 100}%` }} />
              <b>
                {w.toFixed(2)} × {values[i]} = {weighted[i].toFixed(2)}
              </b>
            </div>
          ))}
          <strong className="attention-sum">
            sortie = {weighted.map(displayNumber).join(" + ")} = {displayNumber(sum)}
          </strong>
        </div>
      </div>
      <p className="mechanism-note">
        Les poids totalisent {weights.reduce((a, b) => a + b, 0).toFixed(2)}. La sortie est une combinaison
        pondérée des valeurs, pas une copie du patch le plus lourd.
      </p>
    </section>
  )
}

export function MechanismLab({ lessonId }: { lessonId: string }) {
  if (["filtre-convolutif", "convolution", "padding-image", "stride"].includes(lessonId))
    return <ConvolutionLab id={lessonId as LabId} />
  if (lessonId === "softmax") return <SoftmaxLab />
  if (lessonId === "projection-affine") return <ProjectionLab />
  if (lessonId === "residuel") return <ResidualLab />
  return <AttentionLab />
}
