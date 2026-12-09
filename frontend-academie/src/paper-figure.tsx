import { useId, useRef, useState } from "react"
import { ExternalLink, Maximize2, Minus, Plus, Scan } from "lucide-react"
import { CloseButton, Modal } from "./navigation"
import { Formatted } from "./reader-layout"
import type { PaperStudy } from "./readings/types"

type Diagram = PaperStudy["diagram"]
const fullBox = [0, 0, 100, 100] as const

function RegionChoices({
  diagram,
  selected,
  onSelect,
}: {
  diagram: Diagram
  selected: number
  onSelect: (index: number) => void
}) {
  const name = useId()
  const labels = ["Vue entière", ...diagram.regions.map((region) => region.label)]
  return (
    <fieldset className="region-choices">
      <legend>Repères de lecture</legend>
      <div>
        {labels.map((label, index) => (
          <label key={index} className={index === selected + 1 ? "is-selected" : undefined}>
            <input
              type="radio"
              name={name}
              checked={index === selected + 1}
              onChange={() => onSelect(index - 1)}
            />
            {index ? (
              <span className="region-index" aria-hidden="true">
                {index}
              </span>
            ) : (
              <Scan size={14} />
            )}
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function FigureInspector({
  diagram,
  selected,
  onSelect,
  ratio,
  close,
}: {
  diagram: Diagram
  selected: number
  onSelect: (index: number) => void
  ratio: number
  close: () => void
}) {
  const [zoom, setZoom] = useState(1)
  const stage = useRef<HTMLDivElement>(null)
  const region = diagram.regions[selected]
  const [x, y, width, height] = region?.box ?? fullBox
  const aspect = (ratio * width) / height
  function chooseRegion(index: number) {
    onSelect(index)
    setZoom(1)
    stage.current?.scrollTo(0, 0)
  }

  return (
    <Modal
      label={"Explorer la figure. " + diagram.title}
      className="figure-dialog study-inspector"
      onClose={close}
    >
      <div className="inspector-head">
        <h2>{diagram.title}</h2>
        <CloseButton onClick={close} />
      </div>
      <RegionChoices
        diagram={diagram}
        selected={selected}
        onSelect={chooseRegion}
      />
      <label className="inspector-region-picker">
        Repère de lecture
        <select value={selected} onChange={(event) => chooseRegion(Number(event.target.value))}>
          <option value={-1}>Vue entière</option>
          {diagram.regions.map((item, index) => (
            <option key={item.label} value={index}>{index + 1} · {item.label}</option>
          ))}
        </select>
      </label>
      <div className="inspector-toolbar">
        <div className="inspector-zoom" role="group" aria-label="Grossissement">
          <button
            type="button"
            onClick={() => setZoom(zoom - 0.5)}
            disabled={zoom === 1}
            aria-label="Réduire le grossissement"
          >
            <Minus size={16} />
          </button>
          <output aria-live="polite">{zoom * 100} %</output>
          <button
            type="button"
            onClick={() => setZoom(zoom + 0.5)}
            disabled={zoom === 3}
            aria-label="Augmenter le grossissement"
          >
            <Plus size={16} />
          </button>
        </div>
        <a href={diagram.file} target="_blank" rel="noreferrer">
          Ouvrir le SVG <ExternalLink size={13} />
        </a>
      </div>
      <div
        className="inspector-stage"
        ref={stage}
        role="region"
        aria-label="Figure agrandie, défilement au clavier ou au toucher"
        tabIndex={0}
      >
        <div
          className="inspector-crop"
          style={{
            aspectRatio: aspect,
            width: `min(${zoom * 100}%, calc(var(--inspector-fit-height, 54dvh) * ${aspect * zoom}))`,
          }}
        >
          <img
            src={diagram.file}
            alt={region ? "Détail de la figure. " + region.label : diagram.alt}
            style={{
              width: 10000 / width + "%",
              left: (-100 * x) / width + "%",
              top: (-100 * y) / height + "%",
            }}
          />
        </div>
      </div>
      <p className="inspector-caption" aria-live="polite">
        <Formatted text={region?.explanation ?? diagram.caption} />
      </p>
    </Modal>
  )
}

export function GuidedFigure({ diagram }: { diagram: Diagram }) {
  const [selected, setSelected] = useState(-1)
  const [open, setOpen] = useState(false)
  const [ratio, setRatio] = useState(720 / 390)
  const region = diagram.regions[selected]
  const labelId = useId()
  const imageId = useId()
  return (
    <figure className="guided-figure">
      <button
        type="button"
        className="figure-open"
        aria-haspopup="dialog"
        aria-labelledby={labelId}
        aria-describedby={imageId}
        onClick={(event) => {
          if (diagram.clickablePanels && event.detail > 0 && event.target instanceof HTMLImageElement) {
            const rect = event.target.getBoundingClientRect()
            const x = 100 * (event.clientX - rect.left) / rect.width
            const y = 100 * (event.clientY - rect.top) / rect.height
            const panel = diagram.regions.findIndex(({ box: [left, top, width, height] }) =>
              x >= left && x <= left + width && y >= top && y <= top + height)
            if (panel >= 0) setSelected(panel)
          }
          event.currentTarget.focus({ preventScroll: true })
          setOpen(true)
        }}
      >
        <span className="figure-open-bar">
          <span className="inspect-button" id={labelId}>
            <Maximize2 size={14} />
            {region ? "Agrandir le détail" : "Agrandir la figure"}
          </span>
        </span>
        <span className="study-plate">
          <img
            id={imageId}
            src={diagram.file}
            alt={diagram.alt}
            onLoad={(event) => {
              const image = event.currentTarget
              if (image.naturalHeight) setRatio(image.naturalWidth / image.naturalHeight)
            }}
          />
          {region && (
            <>
            <span
              aria-hidden="true"
              className="selected-region"
              style={{
                left: region.box[0] + "%",
                top: region.box[1] + "%",
                width: region.box[2] + "%",
                height: region.box[3] + "%",
              }}
            />
            <b aria-hidden="true" className="region-pin" style={{
              left: region.box[0] + "%",
              top: `max(0px, calc(${region.box[1]}% - 1.55em))`,
            }}>{selected + 1}</b>
            </>
          )}
        </span>
      </button>
      <div className="figure-reading-controls">
        <RegionChoices diagram={diagram} selected={selected} onSelect={setSelected} />
      </div>
      <figcaption className="study-figure-caption" aria-live="polite" aria-atomic="true">
        {region && (
          <strong>
            <span className="region-index">{selected + 1}</span> {region.label}
          </strong>
        )}
        <Formatted text={region?.explanation ?? diagram.caption} />
      </figcaption>
      {open && (
        <FigureInspector
          diagram={diagram}
          selected={selected}
          onSelect={setSelected}
          ratio={ratio}
          close={() => setOpen(false)}
        />
      )}
    </figure>
  )
}
