import { useState } from "react"
import { ArrowUpRight, CircleDot } from "lucide-react"

export type JourneyTheme = "vision" | "langage" | "plateforme" | "registre" | "moteurs" | "noyaux" | "apprentissage" | "inference"

export function journeyTheme(id: string, title: string): JourneyTheme {
  if (id === "icr-openshift") return "registre"
  if (id === "moteurs-et-dynamo") return "moteurs"
  if (id === "du-modele-au-kernel") return "noyaux"
  if (id === "preentrainement-visuel") return "apprentissage"
  if (id === "inference-onnx") return "inference"
  const name = (id + " " + title).toLowerCase()
  if (/image|objet|vision|pixel/.test(name)) return "vision"
  if (/commit|service|infra|plateforme/.test(name)) return "plateforme"
  return "langage"
}

const surface = "var(--art-surface)"
const line = "var(--art-line)"
const tone = "var(--art-ink)"
const strong = "var(--art-strong)"
const wash = "var(--art-wash)"

function gridPoint(col: number, row: number) {
  return [202 + 33 * col - 16 * row, 30 + 9 * col + 15 * row]
}

function facet(col: number, row: number) {
  return [gridPoint(col, row), gridPoint(col + 1, row), gridPoint(col + 1, row + 1), gridPoint(col, row + 1)]
    .map((p) => p.join(","))
    .join(" ")
}

const embeddingTokens = [
  { word: "Le", id: 0 },
  { word: "chat", id: 2 },
  { word: "dort", id: 4 },
]
const embeddingTable = [
  [1, 0, 3, 1],
  [2, 1, 0, 2],
  [3, 2, 1, 3],
  [0, 3, 0, 1],
  [1, 0, 3, 0],
]

function EmbeddingPlate({ row, word }: { row: number; word: string }) {
  const values = embeddingTable[row]
  const colors = ["#dcd8f7", "#b2a7ed", "#7467ba", "#584eac"]
  const [leftX, leftY] = gridPoint(0, row + 0.5)
  const [rightX, rightY] = gridPoint(4, row + 0.5)
  const [centerX, centerY] = gridPoint(2, row + 0.5)
  return (
    <svg
      className="embedding-svg"
      viewBox="0 0 458 185"
      role="img"
      aria-labelledby="embedding-plate-title embedding-plate-description"
    >
      <title id="embedding-plate-title">Lecture d’une table d’embeddings</title>
      <desc id="embedding-plate-description">
        Dans cet exemple fictif, le token {word} a pour identifiant {row}. Il sélectionne la ligne d’indice{" "}
        {row} d’une table de cinq lignes et quatre colonnes. Son vecteur est [{values.join(", ")}].
      </desc>
      <g fill="none" stroke={line} strokeWidth="1">
        <path d={`M37 121h60L${leftX} ${leftY}`} stroke={strong} strokeWidth="1.7" strokeDasharray="3 4" />
        <path d="m122 105 0 7 132 36 80-75 0-7" fill={wash} />
        <path d="m122 105 132 36 80-75" />
        <path d="m254 141 0 7" />
      </g>
      {embeddingTable.map((items, r) =>
        items.map((level, c) => (
          <polygon
            key={r + "-" + c}
            points={facet(c, r)}
            fill={
              r === row
                ? colors[level]
                : [surface, "var(--plate-cell-1)", "var(--plate-cell-2)", "var(--plate-cell-3)"][level]
            }
            stroke={r === row ? "var(--plate-seam)" : line}
            strokeWidth={r === row ? 1.4 : 1}
          />
        )),
      )}
      <g fill="none" stroke={strong} strokeWidth="1.5">
        <path d={`M${rightX} ${rightY} L339 109h12`} />
        <circle cx={rightX} cy={rightY} r="2.7" fill={surface} />
        <path d="M198 31l-13-12h-17" stroke={line} />
      </g>
      <g className="svg-caption" fill={tone}>
        <text x="164" y="22" textAnchor="end">
          table [5 × 4]
        </text>
        <rect x="14" y="100" width="70" height="38" rx="5" stroke={line} fill={surface} />
        <text x="49" y="124" textAnchor="middle" className="svg-token">
          « {word} »
        </text>
        <text x="15" y="154">
          ID = {row}
        </text>
        <rect x="347" y="91" width="90" height="37" rx="4" fill={surface} stroke={line} />
        {values.map((value, c) => (
          <g key={c}>
            <rect x={356 + c * 18} y="100" width="17" height="18" rx="1" fill={colors[value]} />
            <text
              x={364.5 + c * 18}
              y="113"
              textAnchor="middle"
              fill={value > 1 ? "#fff" : "#2c234c"}
              fontWeight="bold"
            >
              {value}
            </text>
          </g>
        ))}
        <text x="392" y="145" textAnchor="middle">
          vecteur [4]
        </text>
        <text x="189" y="171" textAnchor="middle">
          ligne d’indice {row}
        </text>
      </g>
      <path
        d={`M189 157v-10L${centerX} 127V${centerY}`}
        fill="none"
        stroke={tone}
        strokeWidth=".9"
        strokeDasharray="2.5 3"
      />
      <circle cx={centerX} cy={centerY} r="2.3" fill={strong} />
    </svg>
  )
}

export function EmbeddingExplorer({ lessonHref }: { lessonHref?: string }) {
  const [selectedToken, setSelectedToken] = useState(1)
  const { id, word } = embeddingTokens[selectedToken]
  const heading = (
    <>
      <div className="plate-header">
        <span>
          <CircleDot size={13} /> Schéma interactif
        </span>
        {lessonHref && <ArrowUpRight size={17} />}
      </div>
      <div className="plate-heading">Du token au vecteur</div>
    </>
  )
  return (
    <figure className="hero-plate art-langage">
      {lessonHref ? (
        <a
          className="plate-link"
          href={lessonHref}
          aria-label="Du token au vecteur, ouvrir la notion d’embedding"
        >
          {heading}
        </a>
      ) : (
        heading
      )}
      <EmbeddingPlate row={id} word={word} />
      <figcaption className="plate-controls">
        <div role="group" aria-label="Choisir le token d’entrée">
          <span>Token</span>
          {embeddingTokens.map((item, index) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedToken(index)}
              aria-pressed={selectedToken === index}
            >
              {item.word}
            </button>
          ))}
        </div>
        <span>Table fictive · 5 × 4</span>
        <output className="embedding-result" aria-live="polite" aria-atomic="true">
          ID {id} → ligne {id} → <strong>[{embeddingTable[id].join(", ")}]</strong>
        </output>
      </figcaption>
    </figure>
  )
}

function Arrow({ x, y, width = 25 }: { x: number; y: number; width?: number }) {
  return (
    <path
      d={`M${x} ${y}h${width}m-4-4 4 4-4 4`}
      stroke={tone}
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  )
}

function Cat({ x, y, size }: { x: number; y: number; size: number }) {
  // A deliberately tiny binary image for the vision pipeline.
  const bits = [
    "01000010",
    "01100110",
    "01111110",
    "11111111",
    "11011011",
    "11111111",
    "01100110",
    "00111100",
  ]
  return (
    <g transform={`translate(${x} ${y})`}>
      {bits.map((r, row) =>
        r
          .split("")
          .map((bit, col) =>
            bit === "1" ? (
              <rect
                key={row + "-" + col}
                x={col * size}
                y={row * size}
                width={size}
                height={size}
                fill={tone}
              />
            ) : null,
          ),
      )}
    </g>
  )
}

function VisionDiagram() {
  return (
    <>
      <rect x="10" y="18" width="50" height="50" rx="3" fill={surface} stroke={line} />
      <Cat x={19} y={27} size={4} />
      <Arrow x={69} y={44} width={25} />
      {[2, 1, 0].map((n) => (
        <g key={n} transform={`translate(${103 + n * 6} ${24 - n * 4})`}>
          <rect width="40" height="43" rx="2" fill={n === 0 ? wash : surface} stroke={tone} />
          {n === 0 &&
            Array.from({ length: 16 }, (_, k) => (
              <rect
                key={k}
                x={4 + (k % 4) * 8}
                y={6 + Math.floor(k / 4) * 8}
                width="6"
                height="6"
                fill={tone}
                opacity={[0.15, 0.85, 0.25, 0.58, 0.5][k % 5]}
              />
            ))}
        </g>
      ))}
      <Arrow x={166} y={44} />
      <rect x="200" y="18" width="58" height="50" rx="3" fill={surface} stroke={line} />
      <Cat x={213} y={28} size={3.6} />
      <path d="M208 32v-8h8m28 8v-8h-8m8 29v8h-8m-28-8v8h8" stroke={strong} strokeWidth="2" fill="none" />
      <g className="svg-caption" fill={tone} textAnchor="middle">
        <text x="35" y="85">
          pixels
        </text>
        <text x="129" y="85">
          cartes
        </text>
        <text x="229" y="85">
          objet
        </text>
      </g>
    </>
  )
}

function LanguageDiagram() {
  return (
    <>
      <g fill={surface} stroke={line}>
        <rect x="9" y="28" width="42" height="30" rx="4" />
        <rect x="54" y="28" width="52" height="30" rx="4" />
      </g>
      <g fill={tone} className="svg-token" textAnchor="middle">
        <text x="30" y="48">
          Le
        </text>
        <text x="80" y="48">
          chat
        </text>
      </g>
      <Arrow x={114} y={43} width={19} />
      {[0, 1, 2].map((n) => (
        <g key={n}>
          <rect
            x={140 + n * 6}
            y={25 - n * 3}
            width="31"
            height="43"
            rx="2"
            fill={n === 2 ? wash : surface}
            stroke={tone}
          />
          {n === 2 &&
            [0, 1, 2, 3].map((k) => (
              <path key={k} d={`M${158} ${29 + k * 8}h${[14, 17, 10, 14][k]}`} stroke={tone} />
            ))}
        </g>
      ))}
      <Arrow x={191} y={43} width={16} />
      <rect x="215" y="28" width="50" height="30" rx="4" fill={wash} stroke={tone} strokeDasharray="3 2" />
      <text x="240" y="48" textAnchor="middle" fill={tone} className="svg-token">
        dort
      </text>
      <g className="svg-caption" fill={tone} textAnchor="middle">
        <text x="58" y="85">
          contexte
        </text>
        <text x="162" y="85">
          modèle
        </text>
        <text x="240" y="85">
          suite
        </text>
      </g>
    </>
  )
}

function PlatformDiagram() {
  return (
    <>
      <g fill={surface} stroke={tone} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
        <path d="M25 20h24l10 10v35H25z" />
        <path d="M49 20v11h10" fill={wash} />
        <path d="M34 38v17m1-7c9 0 11-2 11-9" fill="none" />
        <circle cx="34" cy="37" r="2.8" fill={wash} />
        <circle cx="34" cy="56" r="2.8" fill={wash} />
        <circle cx="46" cy="39" r="2.8" fill={wash} />
      </g>
      <Arrow x={72} y={44} width={30} />
      <g stroke={tone} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <rect x="113" y="21" width="47" height="44" rx="8" fill={surface} stroke={line} />
        <path d="M124 42c0-7 6-12 13-12 5 0 10 3 12 8m-1-6 1 7-7-1" />
        <path d="M149 46c0 7-6 12-13 12-6 0-10-3-12-8m1 6-1-7 7 1" />
        <circle cx="136.5" cy="44" r="3" fill={wash} />
      </g>
      <Arrow x={171} y={44} width={26} />
      <g stroke={tone} strokeWidth="1.4" strokeLinejoin="round" fill={surface}>
        <rect x="209" y="21" width="44" height="44" rx="4" />
        <path d="M209 33h44" stroke={line} />
        <circle cx="215" cy="27" r="1" fill={tone} />
        <circle cx="220" cy="27" r="1" fill={tone} />
        <path d="M218 44l-4 5 4 5m26-10 4 5-4 5" fill="none" />
      </g>
      <text x="231" y="52" textAnchor="middle" fill={tone} className="svg-caption">
        spec
      </text>
      <g className="svg-caption" fill={tone} textAnchor="middle">
        <text x="43" y="85">
          manifeste Git
        </text>
        <text x="136" y="85">
          Argo CD
        </text>
        <text x="226" y="85">
          ressource KServe
        </text>
      </g>
    </>
  )
}

export function JourneyArt({ theme }: { theme: JourneyTheme }) {
  if (theme === "registre")
    return <div className="journey-art art-plateforme"><img className="registry-journey-art" src="figures/ateliers/pas-icr-cycle.svg" alt="La CI publie dans ICR. Git fournit la référence de l’image et le worker en télécharge les couches." /></div>
  if (theme === "moteurs" || theme === "noyaux")
    return <div className="journey-art art-plateforme">
      {theme === "moteurs" ? (
        <svg viewBox="0 0 275 98" role="img" aria-label="Le préremplissage sur A réutilise huit positions et en calcule cinq pour un prompt de treize.">
          <g className="svg-caption" fill={tone}>
            <text x="12" y="23">Prompt de 13 positions</text>
            <text x="12" y="79">8 en cache sur A</text><text x="169" y="79">5 à calculer</text>
          </g>
          {Array.from({ length: 13 }, (_, i) => <rect key={i} x={12 + i * 19.5} y="35" width="17" height="22" rx="2" fill={i < 8 ? wash : surface} stroke={i < 8 ? strong : line} />)}
          <path d="M12 60v5h153v-5m3 0v5h95v-5" stroke={tone} fill="none" />
        </svg>
      ) : (
        <svg viewBox="0 0 275 98" role="img" aria-label="Sur un stream CUDA, la projection du tenseur QKV précède l’attention qui en lit les résultats.">
          <g className="svg-caption" fill={tone}>
            <text x="12" y="22">GPU · un stream</text>
            <text x="258" y="84" textAnchor="end">temps</text>
          </g>
          <rect x="14" y="34" width="99" height="29" rx="3" fill={surface} stroke={tone}/>
          <rect x="119" y="34" width="137" height="29" rx="3" fill={wash} stroke={strong}/>
          <g className="svg-caption" fill={tone} textAnchor="middle">
            <text x="63" y="53">projection QKV</text><text x="187" y="53">attention</text>
          </g>
          <Arrow x={14} y={80} width={207}/>
        </svg>
      )}
    </div>
  if (theme === "apprentissage") return <div className="journey-art art-vision">
    <svg viewBox="0 0 275 98" role="img" aria-label="Trois vues d’un même apprentissage visuel, avec patches masqués et grille de similarité.">
      <g className="svg-caption" fill={tone}><text x="12" y="20">préentraînement</text><text x="195" y="88">Gram</text></g>
      {Array.from({ length: 16 }, (_, i) => <rect key={i} x={12 + (i % 4) * 23} y={31 + Math.floor(i / 4) * 12} width="19" height="9" rx="1" fill={i % 5 === 0 ? wash : surface} stroke={i % 5 === 0 ? strong : line} />)}
      <path d="M111 54h35m-6-5 6 5-6 5" fill="none" stroke={strong} />
      {Array.from({ length: 9 }, (_, i) => <rect key={i} x={158 + (i % 3) * 15} y={36 + Math.floor(i / 3) * 15} width="12" height="12" fill={i % 2 ? wash : surface} stroke={line} />)}
    </svg>
  </div>
  if (theme === "inference") return <div className="journey-art art-plateforme">
    <svg viewBox="0 0 275 98" role="img" aria-label="Un graphe ONNX se partitionne vers CUDA, TensorRT ou OpenVINO selon le fournisseur.">
      <g className="svg-caption" fill={tone}><text x="12" y="19">graphe ONNX</text><text x="191" y="19">fournisseurs</text></g>
      <rect x="14" y="34" width="64" height="24" rx="3" fill={surface} stroke={tone}/><text x="46" y="50" textAnchor="middle" className="svg-caption">MatMul → Add</text>
      <path d="M78 46h32m-6-5 6 5-6 5M110 46v-19h56M110 46v19h56" fill="none" stroke={strong}/>
      <rect x="166" y="24" width="93" height="20" rx="3" fill={wash} stroke={strong}/><text x="212" y="38" textAnchor="middle" className="svg-caption">CUDA / TRT</text>
      <rect x="166" y="54" width="93" height="20" rx="3" fill={surface} stroke={line}/><text x="212" y="68" textAnchor="middle" className="svg-caption">OpenVINO Intel</text>
    </svg>
  </div>
  return (
    <div className={"journey-art art-" + theme}>
      <svg
        viewBox="0 0 275 98"
        role="img"
        aria-label={
          {
            vision: "Des pixels aux cartes de caractéristiques puis à l’objet localisé.",
            langage: "Le modèle reçoit un contexte et produit une suite.",
            plateforme: "Argo CD lit le manifeste Git et synchronise la ressource KServe dans le cluster.",
          }[theme]
        }
        focusable="false"
      >
        {theme === "vision" ? (
          <VisionDiagram />
        ) : theme === "plateforme" ? (
          <PlatformDiagram />
        ) : (
          <LanguageDiagram />
        )}
      </svg>
    </div>
  )
}
