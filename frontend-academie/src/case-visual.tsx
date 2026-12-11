import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { ArrowLeftRight, ArrowRight } from "lucide-react"
import type { Cell, Tone, Visual } from "./ateliers/types"

type VisualOf<K extends Visual["kind"]> = Extract<Visual, { kind: K }>
const number = new Intl.NumberFormat("fr-FR", { maximumSignificantDigits: 9 })
const cellText = (cell: Cell) => (typeof cell === "string" ? cell : cell.text)
const cellTone = (cell: Cell) => (typeof cell === "string" ? undefined : cell.tone)
const position = (value: number, min: number, max: number) => ((value - min) * 100) / (max - min)

/** Show a local pan affordance only when tabular content actually overflows. */
function ScrollPlot({ title, children }: { title: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const hintId = useId()
  const [overflow, setOverflow] = useState(false)
  useLayoutEffect(() => {
    const box = ref.current!
    const measure = () => setOverflow(box.scrollWidth > box.clientWidth + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    if (box.firstElementChild) observer.observe(box.firstElementChild)
    return () => observer.disconnect()
  }, [children])
  return (
    <>
      <div className="case-scroll" ref={ref} role="region" aria-label={title}
        tabIndex={overflow ? 0 : undefined} aria-describedby={overflow ? hintId : undefined}>
        {children}
      </div>
      {overflow && <p className="case-scroll-hint" id={hintId}><ArrowLeftRight size={14} /> Défilement horizontal</p>}
    </>
  )
}

function Matrix({ visual, highlight }: { visual: VisualOf<"matrix">; highlight?: Set<string> }) {
  const scale = visual.scale
  return (
    <div className="case-matrix">
      <ScrollPlot title={visual.title}>
        <table>
          <caption className="sr-only">{visual.title}</caption>
          <thead>
            <tr>
              <td />
              {visual.columns.map((column, i) => (
                <th key={i} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visual.rows.map((row, i) => (
              <tr key={i}>
                <th scope="row">{row.label}</th>
                {row.cells.map((cell, j) => {
                  const value = Number(cellText(cell).trim().replace("−", "-").replace(",", "."))
                  const style = scale
                    ? ({ "--cell-strength": 7 + position(value, scale.min, scale.max) * 0.32 + "%" } as CSSProperties)
                    : undefined
                  return (
                    <td
                      key={j}
                      className={[scale ? "heat-cell" : "", highlight?.has(`${row.label} · ${visual.columns[j]}`) ? "case-cell-changed" : ""].filter(Boolean).join(" ") || undefined}
                      data-tone={cellTone(cell)}
                      style={style}
                    >
                      {cellText(cell)}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollPlot>
      {scale && (
        <div className="case-heat-key" aria-label="Échelle des valeurs">
          <span>{scale.label}</span> {number.format(scale.min)} <i aria-hidden="true" /> {number.format(scale.max)}
        </div>
      )}
    </div>
  )
}

function Tokens({ visual, highlight }: { visual: VisualOf<"tokens">; highlight?: Set<string> }) {
  const width = Math.max(...visual.lanes.map((lane) => lane.cells.length))
  return (
    <ScrollPlot title={visual.title}>
      <dl
        className="case-tokens"
        style={{ gridTemplateColumns: `repeat(${width}, minmax(40px, max-content))` }}
      >
        {visual.lanes.map((lane, i) => (
          <div key={i}>
            <dt>{lane.label}</dt>
            <dd>
              <ol aria-label={lane.label}>
                {lane.cells.map((cell, j) => (
                  <li data-tone={cellTone(cell)} className={highlight?.has(`${lane.label} · position ${j + 1}`) ? "case-cell-changed" : undefined} key={j}>
                    {cellText(cell)}
                  </li>
                ))}
              </ol>
            </dd>
          </div>
        ))}
      </dl>
    </ScrollPlot>
  )
}

function Axis({ min, max }: { min: number; max: number }) {
  const ticks = min < 0 && max > 0 ? [min, 0, max] : [min, (min + max) / 2, max]
  return (
    <div className="case-axis" aria-hidden="true">
      {ticks.map((tick, i) => (
        <span
          key={tick}
          style={{ left: position(tick, min, max) + "%", transform: `translateX(-${i * 50}%)` }}
        >
          {number.format(tick)}
        </span>
      ))}
    </div>
  )
}

function Bars({ visual }: { visual: VisualOf<"bars"> }) {
  const values = visual.bars.map((bar) => bar.value)
  const min = Math.min(visual.min ?? 0, 0, ...values)
  const max = Math.max(visual.max, 0, ...values)
  const end = max > min ? max : min + 1
  const zero = position(0, min, end)
  return (
    <div className="case-bars">
      <dl>
        {visual.bars.map((bar, i) => {
          const value = position(bar.value, min, end)
          return (
            <div className="case-bar-row" key={i}>
              <dt>{bar.label}</dt>
              <dd>
                {number.format(bar.value)} <small>{visual.unit}</small>
              </dd>
              <div className="case-bar-track" aria-hidden="true">
                <i className="case-zero" style={{ left: zero + "%" }} />
                <i
                  className={bar.value === 0 ? "case-zero-mark" : "case-bar-fill"}
                  data-tone={bar.tone ?? "accent"}
                  style={{ left: Math.min(zero, value) + "%", width: Math.abs(value - zero) + "%" }}
                />
              </div>
            </div>
          )
        })}
      </dl>
      <Axis min={min} max={end} />
    </div>
  )
}

function Timeline({ visual }: { visual: VisualOf<"timeline"> }) {
  return (
    <div className="case-time">
      <div className="case-axis-title">Axe en {visual.unit}</div>
      <div className="case-time-plot">
        <Axis min={0} max={visual.end} />
        {visual.lanes.map((lane, i) => (
          <div className="case-time-row" key={i}>
            <p>{lane.label}</p>
            <div className="case-time-track" aria-hidden="true">
              {lane.spans.map((span, j) => (
                <div
                  className="case-time-span"
                  key={j}
                  data-tone={span.tone ?? "accent"}
                  style={{
                    left: position(span.start, 0, visual.end) + "%",
                    width: position(span.end - span.start, 0, visual.end) + "%",
                  }}
                >
                  <span>{span.label}</span>
                </div>
              ))}
            </div>
            <ul className="case-time-key">
              {lane.spans.map((span, j) => (
                <li key={j}>
                  <i aria-hidden="true" data-tone={span.tone ?? "accent"} />
                  <span>
                    <b>
                      {number.format(span.start)}–{number.format(span.end)} {visual.unit}
                    </b>{" "}
                    {span.label}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  )
}

function wrapLabel(label: string, width: number) {
  const parts = label.split(/\s+/).flatMap((word) => word.match(new RegExp(`.{1,${width}}`, "gu")) ?? [])
  const lines: string[] = []
  for (const word of parts) {
    const last = lines.length - 1
    if (last >= 0 && lines[last].length + 1 + word.length <= width) lines[last] += " " + word
    else lines.push(word)
  }
  return lines
}

function Graph({ visual }: { visual: VisualOf<"graph"> }) {
  const marker = useId()
  const columns = [...new Set(visual.nodes.map((n) => n.column))].sort((a, b) => a - b)
  const rows = [...new Set(visual.nodes.map((n) => n.row))].sort((a, b) => a - b)
  const nodeWidth = 128
  const gap = 78
  const lines = visual.nodes.map((node) => wrapLabel(node.label, 14))
  const nodeHeight = Math.max(54, ...lines.map((list) => 15 + list.length * 18))
  const columnOf = new Map(visual.nodes.map((n) => [n.id, columns.indexOf(n.column)]))
  const detours = visual.edges.filter((e) => Math.abs(columnOf.get(e.to)! - columnOf.get(e.from)!) > 1)
  const top = 27 + detours.length * 20
  const lateral = visual.edges.some((e) => columnOf.get(e.from) === columnOf.get(e.to))
  const horizontalWidth = 24 + columns.length * nodeWidth + (columns.length - 1) * gap + (lateral ? 58 : 0)
  const frame = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState(Infinity)
  useLayoutEffect(() => {
    const box = frame.current!
    const measure = () => setAvailable(box.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  const levels = columns.map(column => visual.nodes.filter(node => node.column === column).sort((a, b) => a.row - b.row))
  const maxPeers = Math.max(...levels.map(level => level.length))
  const columnGap = 20
  const portraitWidth = 16 + maxPeers * nodeWidth + (maxPeers - 1) * columnGap
  const vertical = available < horizontalWidth * 0.9 && portraitWidth < horizontalWidth &&
    visual.edges.every(edge => columnOf.get(edge.to)! === columnOf.get(edge.from)! + 1)
  const width = vertical ? portraitWidth : horizontalWidth
  const height = vertical ? 20 + columns.length * nodeHeight + (columns.length - 1) * 46
    : top + rows.length * nodeHeight + (rows.length - 1) * 47 + 15
  const coordinates = new Map(visual.nodes.map((node, i) => {
    const depth = columnOf.get(node.id)!
    const level = levels[depth]
    const x = vertical
      ? 8 + ((maxPeers - level.length) / 2 + level.indexOf(node)) * (nodeWidth + columnGap)
      : 12 + depth * (nodeWidth + gap)
    const y = vertical ? 10 + depth * (nodeHeight + 46) : top + rows.indexOf(node.row) * (nodeHeight + 47)
    return [node.id, { x, y, node, lines: lines[i] }]
  }))
  const tones: Tone[] = ["accent", "green", "amber", "red", "muted"]
  return (
    <div className="case-graph" ref={frame}>
      <ScrollPlot title={visual.title}>
        <svg
          role="img"
          aria-label={visual.title}
          viewBox={`0 0 ${width} ${height}`}
          style={{ minWidth: width * (vertical ? 0.82 : 0.9), width, maxWidth: "100%" }}
        >
          <defs>
            {tones.map((tone) => (
              <marker
                key={tone}
                id={marker + tone}
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M1 1L9 5L1 9" className="case-arrowhead" data-tone={tone} />
              </marker>
            ))}
          </defs>
          {visual.edges.map((edge, i) => {
            const from = coordinates.get(edge.from)!
            const to = coordinates.get(edge.to)!
            const forward = to.x > from.x
            const sameColumn = to.x === from.x
            const x1 = from.x + (forward || sameColumn ? nodeWidth : 0)
            const x2 = to.x + (forward ? -3 : nodeWidth + 3)
            const y1 = from.y + nodeHeight / 2
            const y2 = to.y + nodeHeight / 2
            const midX = (x1 + x2) / 2
            let labelX = midX
            let labelY = (y1 + y2) / 2
            let d = `M${x1} ${y1} C${midX} ${y1} ${midX} ${y2} ${x2} ${y2}`
            if (vertical) {
              const startX = from.x + nodeWidth / 2
              const endX = to.x + nodeWidth / 2
              const startY = from.y + nodeHeight
              const endY = to.y - 3
              labelX = (startX + endX) / 2
              labelY = (startY + endY) / 2
              d = `M${startX} ${startY} C${startX} ${labelY} ${endX} ${labelY} ${endX} ${endY}`
            } else if (sameColumn) {
              labelX = Math.max(x1, x2) + 32
              d = `M${x1} ${y1} H${labelX} V${y2} H${x2}`
            } else if (detours.includes(edge)) {
              labelY = 15 + detours.indexOf(edge) * 20
              const offset = forward ? 22 : -22
              d = `M${x1} ${y1} h${offset} V${labelY} H${x2 - offset} V${y2} H${x2}`
            }
            return (
              <g key={i} data-tone={edge.tone ?? "muted"}>
                <path className="case-route" d={d} markerEnd={`url(#${marker}${edge.tone ?? "muted"})`} />
                {edge.label && (
                  !vertical && edge.label.length <= 18 ? (
                    <g transform={`translate(${labelX} ${labelY})`}>
                      <rect
                        className="case-edge-pill"
                        x={-(edge.label.length * 3.5 + 10)}
                        y="-10"
                        width={edge.label.length * 7 + 20}
                        height="20"
                        rx="10"
                      />
                      <text className="case-edge-pill-text" dy="3.5">
                        {edge.label}
                      </text>
                    </g>
                  ) : (
                    <g transform={`translate(${labelX} ${labelY})`}>
                      <circle className="case-edge-key" r="10" />
                      <text className="case-edge-index" dy="4">
                        {i + 1}
                      </text>
                    </g>
                  )
                )}
              </g>
            )
          })}
          {[...coordinates].map(([id, n]) => (
            <g key={id} transform={`translate(${n.x} ${n.y})`} data-tone={n.node.tone ?? "muted"}>
              <rect className="case-node-box" width={nodeWidth} height={nodeHeight} rx="8" />
              {n.node.tone && n.node.tone !== "muted" && (
                <rect className="case-node-accent" x="0" y="0" width="5" height={nodeHeight} rx="2.5" />
              )}
              <text
                className="case-node-text"
                x={nodeWidth / 2}
                y={nodeHeight / 2 - (n.lines.length - 1) * 9 + 5}
              >
                {n.lines.map((line, i) => (
                  <tspan key={i} x={nodeWidth / 2} dy={i ? 18 : 0}>
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          ))}
        </svg>
      </ScrollPlot>
      <ol
        className={visual.edges.some((edge) => edge.label) ? "case-edge-list" : "sr-only"}
        aria-label="Trajets du schéma"
      >
        {visual.edges.map((edge, i) => (
          <li key={i} className={edge.label ? undefined : "sr-only"}>
            <span className="case-edge-number" aria-hidden="true">{i + 1}</span>
            <span>
              {coordinates.get(edge.from)!.node.label} <ArrowRight size={13} aria-hidden="true" /><span className="sr-only"> vers </span>{" "}
              {coordinates.get(edge.to)!.node.label}
              {edge.label && <b> · {edge.label}</b>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

export function CaseVisual({ visual, highlight }: { visual: Visual; highlight?: Set<string> }) {
  switch (visual.kind) {
    case "matrix":
      return <Matrix visual={visual} highlight={highlight} />
    case "tokens":
      return <Tokens visual={visual} highlight={highlight} />
    case "bars":
      return <Bars visual={visual} />
    case "timeline":
      return <Timeline visual={visual} />
    case "graph":
      return <Graph visual={visual} />
    case "image":
      return <img className="case-image" src={visual.file} alt={visual.alt} />
  }
}
