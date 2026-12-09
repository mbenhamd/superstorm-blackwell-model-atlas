import { useId, useState } from "react"
import { Choices, Diagram, Note } from "./lab-controls"
import "./hardware-demos.css"

const decimal = new Intl.NumberFormat("fr-FR", { maximumSignificantDigits: 8 })
const scientific = new Intl.NumberFormat("fr-FR", { notation: "scientific", maximumSignificantDigits: 6 })
const format = (n: number) => (n !== 0 && Math.abs(n) < 1e-5 ? scientific : decimal).format(n)
const scoreChoices = [
  { label: "0", value: 0 },
  { label: "ln 2", value: Math.log(2) },
  { label: "ln 4", value: Math.log(4) },
  { label: "ln 8", value: Math.log(8) },
]
const values = [2, 5, 8]

export function mergeSoftmaxTiles(thirdScore: number) {
  const oldMax = Math.log(2)
  const nextMax = Math.max(oldMax, thirdScore)
  const previousScale = Math.exp(oldMax - nextMax)
  const newWeight = Math.exp(thirdScore - nextMax)
  // À la fin de la première tuile, les deux poids relatifs sont 1/2 et 1.
  const denominator = 1.5 * previousScale + newWeight
  const numerator = 6 * previousScale + values[2] * newWeight
  const probabilities = [0.5 * previousScale, previousScale, newWeight].map((w) => w / denominator)

  // Référence dense calculée séparément sur les trois positions.
  const denseWeights = [0, oldMax, thirdScore].map((score) => Math.exp(score - nextMax))
  const denseMass = denseWeights.reduce((sum, w) => sum + w, 0)
  const denseOutput = denseWeights.reduce((sum, w, i) => sum + w * values[i], 0) / denseMass
  return { oldMax, nextMax, previousScale, newWeight, denominator, numerator, probabilities, denseOutput }
}

function SoftmaxTiles() {
  const [thirdScore, setThirdScore] = useState(Math.log(4))
  const row = mergeSoftmaxTiles(thirdScore)
  const maximumLabel = scoreChoices.find(({ value }) => value === row.nextMax)!.label
  return (
    <Diagram title="Que devient la première tuile quand le dernier score change ?">
      <p className="lab-caption">
        Une requête, trois clés. La première tuile contient les scores 0 et ln 2 et les valeurs 2 et 5. La
        seconde apporte une seule valeur, 8.
      </p>
      <Choices
        label="Score de la troisième clé"
        options={scoreChoices}
        value={thirdScore}
        onChange={setThirdScore}
      />
      <div className="lab-board hw-board">
        <dl className="hw-state">
          <div>
            <dt>Ancien maximum m</dt>
            <dd>ln 2 ≈ {format(row.oldMax)}</dd>
          </div>
          <div>
            <dt>Nouveau maximum m′</dt>
            <dd>
              {maximumLabel} ≈ {format(row.nextMax)}
            </dd>
          </div>
          <div>
            <dt>Facteur sur la tuile 1</dt>
            <dd>α = exp(m − m′) = {format(row.previousScale)}</dd>
          </div>
          <div>
            <dt>Poids de la clé 3</dt>
            <dd>β = exp(score₃ − m′) = {format(row.newWeight)}</dd>
          </div>
        </dl>
        <div className="hw-accum">
          <span>
            Numérateur{" "}
            <b>
              u′ = 6 × {format(row.previousScale)} + 8 × {format(row.newWeight)} = {format(row.numerator)}
            </b>
          </span>
          <span>
            Dénominateur{" "}
            <b>
              ℓ′ = 1,5 × {format(row.previousScale)} + {format(row.newWeight)} = {format(row.denominator)}
            </b>
          </span>
        </div>
        <div className="hw-probabilities" role="group" aria-label="Poids normalisés des trois clés">
          <span className="lab-track-label">Part du poids total après fusion</span>
          {row.probabilities.map((p, i) => (
            <div className="hw-weight" key={i}>
              <span>Clé {i + 1}</span>
              <div className="extra-bar" aria-hidden="true">
                <span style={{ width: p * 100 + "%" }} />
              </div>
              <b>{decimal.format(Math.round(p * 1000) / 10)} %</b>
            </div>
          ))}
        </div>
      </div>
      <Note>
        Sortie des deux tuiles{" "}
        <b>
          {format(row.numerator)} / {format(row.denominator)} ≈ {format(row.numerator / row.denominator)}
        </b>
        . Le softmax des trois clés calculé en une passe donne <b>{format(row.denseOutput)}</b>.
      </Note>
      <p className="lab-caption">
        Calcul scalaire illustratif de l’algorithme 1. Les deux expressions coïncident en arithmétique exacte.
        Les décimales affichées sont arrondies.
      </p>
    </Diagram>
  )
}

type Fp8Format = "E4M3" | "E5M2"
interface Fp8Point {
  value: number
  code: number
}
const formats = {
  E4M3: { fractionBits: 3, bias: 7, maxCode: 0x7e },
  E5M2: { fractionBits: 2, bias: 15, maxCode: 0x7b },
}

// Tableau 1 de Micikevicius et al. Les codes positifs finis sont consécutifs,
// y compris les sous-normaux et les six valeurs E4M3 d’exposant 1111 après 256.
function finiteGrid(format: Fp8Format): Fp8Point[] {
  const { fractionBits, bias, maxCode } = formats[format]
  const unit = 2 ** fractionBits
  const positives = Array.from({ length: maxCode }, (_, i) => {
    const code = i + 1
    const exponent = code >> fractionBits
    const fraction = (code % unit) / unit
    const value = exponent === 0 ? 2 ** (1 - bias) * fraction : 2 ** (exponent - bias) * (1 + fraction)
    return { value, code }
  })
  const negatives = positives.map(({ value, code }) => ({ value: -value, code: code | 0x80 })).reverse()
  return [...negatives, { value: 0, code: 0 }, ...positives]
}
const grids = { E4M3: finiteGrid("E4M3"), E5M2: finiteGrid("E5M2") }

export function quantizeFp8(x: number, scale: number, format: Fp8Format) {
  const target = x / scale
  const grid = grids[format]
  const index = grid.findIndex(({ value }) => value >= target)
  const upper: Fp8Point | undefined = grid[index]
  const lower: Fp8Point | undefined = grid[(index === -1 ? grid.length : index) - 1]
  const exact = upper?.value === target
  const distanceDown = lower ? target - lower.value : Infinity
  const distanceUp = upper ? upper.value - target : Infinity
  const betweenFinitePoints = distanceDown === distanceUp
  const takeLower = distanceDown < distanceUp || (betweenFinitePoints && lower!.code % 2 === 0)
  const chosen = takeLower ? lower! : upper!
  const negativeZero = chosen.value === 0 && (x < 0 || Object.is(x, -0))
  const q = negativeZero ? -0 : chosen.value
  const code = negativeZero ? 0x80 : chosen.code
  const reconstructed = scale * q

  // OFP8 1.1 §5.2.1 et annexe A. Le dépassement se détecte après l’arrondi
  // à la précision cible, avant de remplacer le résultat par la borne finie.
  const maximum = grid[grid.length - 1]
  const lastStep = maximum.value - grid[grid.length - 2].value
  const overflowMidpoint = maximum.value + lastStep / 2
  const magnitude = Math.abs(target)
  const atOverflowMidpoint = magnitude === overflowMidpoint
  const saturated = magnitude > overflowMidpoint || (atOverflowMidpoint && maximum.code % 2 === 1)
  return {
    target,
    q,
    code,
    reconstructed,
    error: Math.abs(x - reconstructed),
    tie: betweenFinitePoints || atOverflowMidpoint,
    atOverflowMidpoint,
    lower: lower?.value,
    upper: (exact ? grid[index + 1] : upper)?.value,
    saturated,
    interiorTick: magnitude > maximum.value ? Math.sign(target) * (maximum.value - lastStep) : undefined,
    subnormal: q !== 0 && (code & 0x7f) >> formats[format].fractionBits === 0,
  }
}

function Fp8Grid() {
  const [input, setInput] = useState("1,14")
  const [scale, setScale] = useState(1)
  const [encoding, setEncoding] = useState<Fp8Format>("E4M3")
  const hint = useId()
  const entered = input.trim().replace(",", ".")
  const x = Number(entered)
  const belowInputPrecision = x === 0 && /[1-9]/.test(entered.split(/e/i)[0])
  const valid =
    !belowInputPrecision &&
    /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(entered) &&
    Math.abs(x) <= 131072
  return (
    <Diagram title="Quel octet représente cette valeur ?">
      <Choices
        label="Format"
        options={[
          { value: "E4M3", label: "E4M3" },
          { value: "E5M2", label: "E5M2" },
        ]}
        value={encoding}
        onChange={setEncoding}
      />
      <div className="hw-inputs">
        <label className="lab-field">
          Valeur d’entrée x
          <input
            type="text"
            inputMode="decimal"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-invalid={!valid}
            aria-describedby={valid ? undefined : hint}
          />
        </label>
        <Choices
          label="Valeurs à essayer"
          options={[1.14, 480, 0.001, -1.0625].map((n) => ({ value: n, label: format(n) }))}
          value={valid ? x : NaN}
          onChange={(n) => setInput(String(n).replace(".", ","))}
        />
      </div>
      <Choices
        label="Échelle de reconstruction s"
        options={[0.5, 1, 2].map((n) => ({ label: format(n), value: n }))}
        value={scale}
        onChange={setScale}
      />
      {valid ? (
        <Fp8Result x={x} scale={scale} encoding={encoding} />
      ) : (
        <p id={hint} className="lab-note" role="status">
          {belowInputPrecision
            ? "Cette valeur est trop proche de zéro pour être lue en double précision dans ce calcul."
            : "Saisissez un nombre compris entre −131 072 et 131 072."}
        </p>
      )}
      <p className="lab-caption">
        Conversion scalaire illustrative selon le tableau 1. On code x/s et on reconstruit s × q. L’expérience
        arrondit au plus proche pair puis sature si la magnitude arrondie dépasse la borne finie.
      </p>
    </Diagram>
  )
}

function Fp8Result({ x, scale, encoding }: { x: number; scale: number; encoding: Fp8Format }) {
  const r = quantizeFp8(x, scale, encoding)
  const bits = r.code.toString(2).padStart(8, "0")
  const split = 8 - formats[encoding].fractionBits
  const fields = [
    ["Signe", bits.slice(0, 1)],
    ["Exposant", bits.slice(1, split)],
    ["Fraction", bits.slice(split)],
  ]
  const ticks = [
    ...new Set([r.interiorTick, r.lower, r.q, r.upper].filter((n): n is number => n !== undefined)),
  ]
  const start = Math.min(r.target, ...ticks)
  const end = Math.max(r.target, ...ticks)
  const position = (n: number) => ((n - start) / (end - start)) * 100 + "%"
  const status = r.saturated
    ? "Saturation à la borne finie"
    : r.subnormal
      ? "Code sous-normal"
      : r.q === 0
        ? x === 0
          ? "Zéro exact"
          : "Arrondi à zéro"
        : r.error === 0
          ? "Valeur normale exacte"
          : "Arrondi vers une valeur normale"
  return (
    <>
      <div className="lab-board hw-board">
        <div
          className="hw-octet"
          role="img"
          aria-label={`Code ${encoding} ${bits}. ${fields.map(([name, value]) => name + " " + value).join(", ")}`}
        >
          {fields.map(([name, group]) => (
            <div key={name} aria-hidden="true">
              <span className="lab-track-label">{name}</span>
              <div className="hw-bits">
                {Array.from(group, (bit, i) => (
                  <b key={i}>{bit}</b>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="hw-grid">
          <div className="hw-axis-title">
            <span>
              <i className="hw-target-key" /> x/s = {format(r.target)}
            </span>
            <span>
              <i className="hw-stored-key" /> q = {format(r.q)}
            </span>
          </div>
          <div className="hw-axis" aria-hidden="true">
            {ticks.map((v) => (
              <i className="hw-tick" key={v} style={{ left: position(v) }} />
            ))}
            <i className="hw-target" style={{ left: position(r.target) }} />
            <i className="hw-stored" style={{ left: position(r.q) }} />
          </div>
          <div className="hw-axis-limits">
            <span>{format(start)}</span>
            <span>{format(end)}</span>
          </div>
          <div className="hw-neighbors">
            Valeurs FP8 voisines de x/s · inférieure {r.lower === undefined ? "absente" : format(r.lower)} ·
            supérieure {r.upper === undefined ? "absente" : format(r.upper)}
          </div>
        </div>
      </div>
      <Note>
        <b>{status}.</b>{" "}
        {r.tie &&
          !r.atOverflowMidpoint &&
          "Les deux voisins sont à égale distance. Le dernier bit du code retenu vaut 0. "}
        {r.atOverflowMidpoint &&
          (r.saturated
            ? "À mi-distance à la limite du format, l’arrondi pair dépasse la borne finie. La saturation restitue cette borne. "
            : "À mi-distance à la limite du format, l’arrondi pair conserve la borne finie. ")}
        Valeur reconstruite{" "}
        <b>
          {format(scale)} × {format(r.q)} = {format(r.reconstructed)}
        </b>
        . Erreur absolue |x − s × q| = <b>{format(r.error)}</b>.
      </Note>
    </>
  )
}
export const hardwareDemos = { "tuiles-softmax": SoftmaxTiles, "grille-fp8": Fp8Grid }
