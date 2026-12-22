import { useMemo, useState } from "react"
import "./kernel-lab.css"

const BANK_LESSONS = new Set(["memoire-partagee-lds", "warp-vs-wavefront", "architecture-sm-cu"])
const TMA_LESSONS = new Set(["transferts-asynchrones-tma"])
const MOE_TBO_LESSONS = new Set(["noyaux-moe-groupes", "noyaux-collectifs-chevauchement"])
const NSA_LESSONS = new Set(["attention-eparse-materielle"])
const VATTN_LESSONS = new Set(["vattention-memoire-virtuelle"])

function fmt(value: number, digits = 2): string {
  return new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
}

function fmtInt(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value)
}

function BankSwizzleLab({ initialArch }: { initialArch: "cuda" | "rocm" }) {
  const [arch, setArch] = useState<"cuda" | "rocm">(initialArch)
  const [layout, setLayout] = useState<"naive" | "xor">("naive")
  const [access, setAccess] = useState<"col" | "row">("col")
  const [selectedIdx, setSelectedIdx] = useState(0)

  const waveWidth = arch === "cuda" ? 32 : 64
  const shuffleSteps = arch === "cuda" ? 5 : 6
  const sramLabel =
    arch === "cuda"
      ? "228 Kio SMEM (32 banques · 128 o/cycle) + 256 Kio TMEM / SM"
      : "160 Kio LDS / CU · CDNA4 64 banques (256 o/cycle ; CDNA3 : 32 banques)"
  const unitLabel = arch === "cuda" ? "Warp NVIDIA · 32 fils" : "Wavefront AMD CDNA4 · 64 fils"

  const rows = [0, 1, 2, 3, 4, 5, 6, 7]
  const cols = [0, 1, 2, 3, 4, 5, 6, 7]

  const activeCells = useMemo(() => {
    const map = new Map<string, number>()
    if (access === "row") {
      const r = selectedIdx
      for (const c of cols) {
        const phys = layout === "xor" ? c ^ r : c
        map.set(`${r}-${phys}`, phys)
      }
    } else {
      const c = selectedIdx
      for (const r of rows) {
        const phys = layout === "xor" ? c ^ r : c
        map.set(`${r}-${phys}`, phys)
      }
    }
    return map
  }, [layout, access, selectedIdx])

  const bankCounts = useMemo(() => {
    const counts = Array(8).fill(0)
    for (const bg of activeCells.values()) counts[bg] += 1
    return counts
  }, [activeCells])

  const maxConflict = Math.max(...bankCounts, 1)
  const coalescedBytes = waveWidth * 4
  const stridedWaste =
    arch === "cuda"
      ? "16× (64 o utiles / 1 024 o lus par secteurs L2 de 32 o)"
      : "64× (128 o utiles / 8 192 o lus sur lignes L1D CDNA de 128 o)"

  return (
    <section className="kernel-lab" aria-label="Simulateur de banques SMEM/LDS et largeur Warp vs Wavefront">
      <p className="kernel-lab-intro">
        Tester séparément la <strong>disposition mémoire</strong> (naïve <code>phys = c</code> ou swizzle XOR{" "}
        <code>phys = c ^ r</code>) et le <strong>motif d’accès</strong> (colonne logique <code>c</code> ou ligne logique{" "}
        <code>r</code>) sur une tranche de 8 groupes de banques (4 banques × 4 o = 16 o/groupe, modèle 32 banques
        SMEM / CDNA3 ; CDNA4 double à 64 banques / 256 o).
      </p>

      <div className="kernel-lab-controls">
        <div className="kernel-btn-group" role="group" aria-label="Architecture GPU">
          <button
            type="button"
            className={arch === "cuda" ? "active" : ""}
            aria-pressed={arch === "cuda"}
            onClick={() => setArch("cuda")}
          >
            NVIDIA Blackwell (Warp-32)
          </button>
          <button
            type="button"
            className={arch === "rocm" ? "active" : ""}
            aria-pressed={arch === "rocm"}
            onClick={() => setArch("rocm")}
          >
            AMD CDNA4 MI355X (Wave-64)
          </button>
        </div>

        <div className="kernel-btn-group" role="group" aria-label="Disposition physique des tuiles">
          <button
            type="button"
            className={layout === "naive" ? "active" : ""}
            aria-pressed={layout === "naive"}
            onClick={() => setLayout("naive")}
          >
            Disposition naïve (phys = c)
          </button>
          <button
            type="button"
            className={layout === "xor" ? "active" : ""}
            aria-pressed={layout === "xor"}
            onClick={() => setLayout("xor")}
          >
            Swizzle XOR (phys = c ^ r)
          </button>
        </div>

        <div className="kernel-btn-group" role="group" aria-label="Direction de lecture">
          <button
            type="button"
            className={access === "col" ? "active" : ""}
            aria-pressed={access === "col"}
            onClick={() => setAccess("col")}
          >
            Lecture colonne c
          </button>
          <button
            type="button"
            className={access === "row" ? "active" : ""}
            aria-pressed={access === "row"}
            onClick={() => setAccess("row")}
          >
            Lecture ligne r
          </button>
        </div>
      </div>

      <div className="kernel-sliders-row">
        <label className="kernel-slider">
          {access === "col" ? (
            <>
              Colonne logique sélectionnée : <strong>c = {selectedIdx}</strong>
            </>
          ) : (
            <>
              Ligne logique sélectionnée : <strong>r = {selectedIdx}</strong>
            </>
          )}
          <input
            type="range"
            min={0}
            max={7}
            value={selectedIdx}
            onChange={(e) => setSelectedIdx(Number(e.target.value))}
          />
        </label>
      </div>

      <div className="kernel-metrics-row" aria-live="polite">
        <div className={`kernel-stat ${maxConflict > 1 ? "bad" : "good"}`}>
          <span>Sérialisation des banques</span>
          <strong>{maxConflict === 1 ? "1 cycle (0 conflit)" : `${maxConflict} cycles (conflit ${maxConflict}×)`}</strong>
        </div>
        <div className="kernel-stat">
          <span>Unité SIMT · Réduction</span>
          <strong>
            {unitLabel} · {shuffleSteps} étapes shfl_xor
          </strong>
        </div>
        <div className="kernel-stat">
          <span>Mémoire locale sur puce</span>
          <strong>{sramLabel}</strong>
        </div>
        <div className="kernel-stat">
          <span>Transaction FP32 contiguë</span>
          <strong>
            {coalescedBytes} octets / {arch === "cuda" ? "warp" : "wave"}
          </strong>
        </div>
      </div>

      <div className="bank-grid-wrap">
        <table className="bank-grid" aria-label="Carte physique des groupes de banques">
          <thead>
            <tr>
              <th scope="col">Ligne</th>
              {cols.map((bg) => (
                <th
                  key={bg}
                  scope="col"
                  className={bankCounts[bg] > 1 ? "bank-hot" : bankCounts[bg] === 1 ? "bank-ok" : ""}
                >
                  BG {bg}
                  <small>{bankCounts[bg]} accès</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r}>
                <th scope="row">r = {r}</th>
                {cols.map((bg) => {
                  const logicalC = layout === "xor" ? bg ^ r : bg
                  const hit = activeCells.has(`${r}-${bg}`)
                  const tone = hit ? (maxConflict > 1 ? "cell-conflict" : "cell-clean") : ""
                  return (
                    <td key={bg} className={tone}>
                      c{logicalC}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="kernel-lab-note" aria-live="polite">
        <strong>Conséquence pratique :</strong>{" "}
        {layout === "naive" && access === "col"
          ? `Les 8 fils lisant la colonne logique c${selectedIdx} frappent tous le groupe BG ${selectedIdx} : la bande passante SMEM/LDS chute d’un facteur 8. Côté HBM, une lecture stridée en BF16 gaspille ${stridedWaste}.`
          : layout === "xor" && access === "col"
            ? `Avec phys = c ^ r, la colonne logique c${selectedIdx} se répartit sur les 8 groupes BG 0..7 (1 accès/groupe = 0 conflit), sans octet de padding et en gardant l’alignement 128 bits pour TMA / buffer_load_lds.${arch === "rocm" ? " Sur CDNA4 (gfx950, 64 banques = 256 o/cycle), le motif de swizzle s’élargit à 256 octets." : ""}`
            : layout === "xor" && access === "row"
              ? `La ligne logique r = ${selectedIdx} en disposition XOR reste une bijection exacte sur BG 0..7 : 1 cycle sans conflit, en lecture comme en écriture TMA / direct-to-LDS !`
              : `Une lecture contiguë de la ligne r = ${selectedIdx} touche BG 0..7 en parallèle (1 cycle). Sur ${unitLabel}, la garde de bordure et le masque __ballot portent sur ${waveWidth} bits (${arch === "cuda" ? "uint32_t" : "uint64_t, masque ~0ULL"}).`}
      </p>
    </section>
  )
}

function RooflineSvg({
  gpu,
  prec,
  intensity,
  attainablePF,
  ridgeI,
  peakPflops,
  batchM,
}: {
  gpu: "b300" | "mi355x"
  prec: "bf16" | "fp8" | "fp4"
  intensity: number
  attainablePF: number
  ridgeI: number
  peakPflops: number
  batchM: number
}) {
  // Log-log mapping: I in [1, 10000] -> x in [62, 650]; Perf in [0.008, 20] PF/s -> y in [212, 32]
  const xMin = 62
  const xMax = 650
  const yMin = 32
  const yMax = 212
  const logI0 = 0 // 1
  const logI1 = 4 // 10 000
  const logP0 = Math.log10(0.008) // 8 TF/s
  const logP1 = Math.log10(20) // 20 PF/s

  const mapX = (iVal: number) => {
    const clamped = Math.max(1, Math.min(10000, iVal))
    return xMin + ((Math.log10(clamped) - logI0) / (logI1 - logI0)) * (xMax - xMin)
  }
  const mapY = (pfVal: number) => {
    const clamped = Math.max(0.008, Math.min(20, pfVal))
    return yMax - ((Math.log10(clamped) - logP0) / (logP1 - logP0)) * (yMax - yMin)
  }

  const ceilings =
    gpu === "b300"
      ? [
          { id: "bf16" as const, label: "BF16 (2,25 PF)", pf: 2.25, color: "#3b82f6" },
          { id: "fp8" as const, label: "FP8 (4,50 PF)", pf: 4.5, color: "#d97706" },
          { id: "fp4" as const, label: "NVFP4 (13,5 PF)", pf: 13.5, color: "#16a34a" },
        ]
      : [
          { id: "bf16" as const, label: "BF16 (2,50 PF)", pf: 2.5, color: "#3b82f6" },
          { id: "fp8" as const, label: "FP8 (5,00 PF)", pf: 5.0, color: "#d97706" },
          { id: "fp4" as const, label: "MXFP4 (10,1 PF)", pf: 10.1, color: "#dc2626" },
        ]

  const opX = mapX(intensity)
  const opY = mapY(attainablePF)
  const ridgeX = mapX(ridgeI)
  const isCompute = intensity >= ridgeI

  return (
    <div className="kernel-svg-wrap">
      <svg
        className="kernel-svg"
        viewBox="0 0 680 250"
        role="img"
        aria-label={`Courbe Roofline interactive ${gpu === "b300" ? "B300" : "MI355X"} : point courant I=${fmt(intensity, 1)} FLOP/o, ${fmt(attainablePF, 2)} PF/s`}
      >
        <text x="12" y="18" className="ksvg-title">
          Courbe Roofline interactive (log–log) · {gpu === "b300" ? "NVIDIA B300 HGX (SM103)" : "AMD MI355X (gfx950)"} · 8 To/s HBM3e
        </text>

        {/* Plot box */}
        <rect x={xMin} y={yMin} width={xMax - xMin} height={yMax - yMin} rx="4" className="ksvg-plot-bg" />

        {/* Regime shade */}
        <rect x={xMin} y={yMin} width={Math.max(0, ridgeX - xMin)} height={yMax - yMin} fill="#0ea5e9" opacity="0.06" />
        <rect x={ridgeX} y={yMin} width={Math.max(0, xMax - ridgeX)} height={yMax - yMin} fill="#16a34a" opacity="0.06" />

        {/* Vertical grid lines (1, 10, 100, 1000, 10000) */}
        {[1, 10, 100, 1000, 10000].map((tick) => {
          const x = mapX(tick)
          return (
            <g key={tick}>
              <line x1={x} y1={yMin} x2={x} y2={yMax} className="ksvg-grid" />
              <text x={x} y={yMax + 15} textAnchor="middle" className="ksvg-sub">
                {tick >= 1000 ? fmtInt(tick) : tick}
              </text>
            </g>
          )
        })}
        <text x={(xMin + xMax) / 2} y="244" textAnchor="middle" className="ksvg-axis-strong">
          Intensité arithmétique I (FLOP / octet HBM · échelle log)
        </text>

        {/* Horizontal grid lines (0.01, 0.1, 1, 10 PF/s) */}
        {[
          { pf: 0.01, label: "10 TF" },
          { pf: 0.1, label: "100 TF" },
          { pf: 1, label: "1 PF" },
          { pf: 10, label: "10 PF" },
        ].map(({ pf, label }) => {
          const y = mapY(pf)
          return (
            <g key={pf}>
              <line x1={xMin} y1={y} x2={xMax} y2={y} className="ksvg-grid" />
              <text x={xMin - 6} y={y + 4} textAnchor="end" className="ksvg-sub">
                {label}
              </text>
            </g>
          )
        })}

        {/* Ceilings */}
        {ceilings.map((c) => {
          const rI = (c.pf * 1e15) / 8e12
          const rx = mapX(rI)
          const cy = mapY(c.pf)
          const active = c.id === prec
          return (
            <g key={c.id}>
              <polyline
                points={`${mapX(1)},${mapY(0.008)} ${rx},${cy} ${xMax},${cy}`}
                fill="none"
                stroke={c.color}
                strokeWidth={active ? 3 : 1.5}
                opacity={active ? 1 : 0.4}
              />
              <text
                x={xMax - 6}
                y={cy - 4}
                textAnchor="end"
                fill={c.color}
                fontSize={active ? 10.5 : 9.5}
                fontWeight={active ? 700 : 500}
                opacity={active ? 1 : 0.72}
              >
                {c.label}
              </text>
            </g>
          )
        })}

        {/* Ridge line for active precision */}
        <line x1={ridgeX} y1={yMin} x2={ridgeX} y2={yMax} className="ksvg-line-good" strokeDasharray="4 3" opacity="0.7" />
        <text x={Math.min(ridgeX + 4, xMax - 72)} y={yMin + 13} className="ksvg-sub">
          Crête I* = {fmtInt(Math.round(ridgeI))}
        </text>

        {/* Operating point crosshair + marker */}
        <line x1={opX} y1={opY} x2={opX} y2={yMax} stroke={isCompute ? "#16a34a" : "#0ea5e9"} strokeWidth="1.2" strokeDasharray="3 2" />
        <line x1={xMin} y1={opY} x2={opX} y2={opY} stroke={isCompute ? "#16a34a" : "#0ea5e9"} strokeWidth="1.2" strokeDasharray="3 2" />
        <circle cx={opX} cy={opY} r="6.5" fill={isCompute ? "#16a34a" : "#0ea5e9"} stroke="#ffffff" strokeWidth="2" />

        {/* Callout label next to operating point */}
        <rect
          x={opX > 460 ? opX - 156 : opX + 10}
          y={Math.max(yMin + 16, Math.min(yMax - 38, opY - 18))}
          width="146"
          height="32"
          rx="5"
          className="ksvg-callout"
        />
        <text
          x={(opX > 460 ? opX - 156 : opX + 10) + 73}
          y={Math.max(yMin + 16, Math.min(yMax - 38, opY - 18)) + 13}
          textAnchor="middle"
          className="ksvg-axis-strong"
        >
          M = {batchM} · I = {fmt(intensity, 1)}
        </text>
        <text
          x={(opX > 460 ? opX - 156 : opX + 10) + 73}
          y={Math.max(yMin + 16, Math.min(yMax - 38, opY - 18)) + 26}
          textAnchor="middle"
          className="ksvg-sub"
        >
          {fmt(attainablePF, 2)} / {fmt(peakPflops, 2)} PF/s
        </text>
      </svg>
    </div>
  )
}

function RooflineKvLab({ lessonId }: { lessonId: string }) {
  const [gpu, setGpu] = useState<"b300" | "mi355x">("b300")
  const [prec, setPrec] = useState<"bf16" | "fp8" | "fp4">("fp8")
  const [batchM, setBatchM] = useState(32)
  const [kvKind, setKvKind] = useState<"mha" | "gqa8" | "mla">(
    lessonId === "attention-decode-splitkv-mla" ? "mla" : "gqa8",
  )
  const [ctxK, setCtxK] = useState(lessonId === "llm-d" ? 64 : 32)

  const bwTBs = 8.0
  const peakPflops =
    gpu === "b300"
      ? prec === "bf16"
        ? 2.25
        : prec === "fp8"
          ? 4.5
          : 13.5
      : prec === "bf16"
        ? 2.5
        : prec === "fp8"
          ? 5.0
          : 10.1
  const weightBytes = prec === "bf16" ? 2.0 : prec === "fp8" ? 1.0 : gpu === "b300" ? 0.5625 : 0.53125
  const shortPrecLabel = prec === "bf16" ? "BF16" : prec === "fp8" ? "FP8" : gpu === "b300" ? "NVFP4" : "MXFP4"
  const formatName =
    prec === "bf16"
      ? "BF16 (2,0 o)"
      : prec === "fp8"
        ? "OCP FP8 (1,0 o)"
        : gpu === "b300"
          ? "NVFP4 [1,16] (0,5625 o · HGX)"
          : "MXFP4 [1,32] (0,531 o)"
  const kvLabel = kvKind === "mha" ? "MHA-64" : kvKind === "gqa8" ? "GQA-8" : "MLA-576"

  const ridgeI = (peakPflops * 1e15) / (bwTBs * 1e12)
  const intensity = (2 * batchM) / weightBytes
  const ridgeM = Math.round((ridgeI * weightBytes) / 2)
  const attainablePF = Math.min(peakPflops, (bwTBs * intensity) / 1000)
  const utilPct = Math.min(100, (attainablePF / peakPflops) * 100)
  const regime =
    batchM <= 4
      ? "Sensible aux lancements + limité HBM3e (graphes / Split-K requis)"
      : intensity < ridgeI
        ? "Limité bande passante HBM3e (8 To/s)"
        : "Limité calcul (Tensor / Matrix Cores saturés)"

  const layers = 60
  const elemsPerLayerTok = kvKind === "mha" ? 2 * 64 * 128 : kvKind === "gqa8" ? 2 * 8 * 128 : 576
  const kvBytes = ctxK * 1024 * layers * elemsPerLayerTok * 1
  const kvGiB = kvBytes / 1024 ** 3
  const kvGB = kvBytes / 1e9
  const kvReadMs = (kvBytes / 8e12) * 1000
  const nixlXferMs = (kvBytes / 45e9) * 1000

  const kvBars = [
    { id: "mha" as const, label: "MHA-64 FP8", gib: (ctxK * 1024 * layers * 2 * 64 * 128) / 1024 ** 3, color: "#dc2626" },
    { id: "gqa8" as const, label: "GQA-8 FP8", gib: (ctxK * 1024 * layers * 2 * 8 * 128) / 1024 ** 3, color: "#d97706" },
    { id: "mla" as const, label: "MLA-576 FP8", gib: (ctxK * 1024 * layers * 576) / 1024 ** 3, color: "#16a34a" },
  ]
  const maxKvGiB = Math.max(kvBars[0].gib, 1)

  const params = 70e9
  const bf16ReadMs = ((params * 2.0) / 8e12) * 1000
  const wReadMs = ((params * weightBytes) / 8e12) * 1000
  const compMs = ((2 * batchM * params) / (peakPflops * 1e15)) * 1000

  return (
    <section className="kernel-lab" aria-label="Simulateur Roofline, précision et cache KV B300 vs MI355X">
      <p className="kernel-lab-intro">
        Faire varier la taille de lot <strong>M</strong>, la précision et l’architecture de cache KV (modèle illustratif
        60 couches, 70 G paramètres, HBM3e 8 To/s, lien RDMA 400 Gbit/s ≈ 45 Go/s utiles ; approximation poids seuls{" "}
        <code>M ≪ K, N</code>) pour situer le basculement entre régime mémoire, régime calcul et transfert P/D.
      </p>

      <div className="kernel-lab-controls">
        <div className="kernel-btn-group" role="group" aria-label="Accélérateur">
          <button
            type="button"
            className={gpu === "b300" ? "active" : ""}
            aria-pressed={gpu === "b300"}
            onClick={() => setGpu("b300")}
          >
            NVIDIA B300 (SM103 · HGX)
          </button>
          <button
            type="button"
            className={gpu === "mi355x" ? "active" : ""}
            aria-pressed={gpu === "mi355x"}
            onClick={() => setGpu("mi355x")}
          >
            AMD MI355X (gfx950)
          </button>
        </div>

        <div className="kernel-btn-group" role="group" aria-label="Précision des poids">
          <button
            type="button"
            className={prec === "bf16" ? "active" : ""}
            aria-pressed={prec === "bf16"}
            onClick={() => setPrec("bf16")}
          >
            BF16
          </button>
          <button
            type="button"
            className={prec === "fp8" ? "active" : ""}
            aria-pressed={prec === "fp8"}
            onClick={() => setPrec("fp8")}
          >
            FP8
          </button>
          <button
            type="button"
            className={prec === "fp4" ? "active" : ""}
            aria-pressed={prec === "fp4"}
            onClick={() => setPrec("fp4")}
          >
            {gpu === "b300" ? "NVFP4" : "MXFP4"}
          </button>
        </div>

        <div className="kernel-btn-group" role="group" aria-label="Architecture KV">
          <button
            type="button"
            className={kvKind === "mha" ? "active" : ""}
            aria-pressed={kvKind === "mha"}
            onClick={() => setKvKind("mha")}
          >
            MHA-64
          </button>
          <button
            type="button"
            className={kvKind === "gqa8" ? "active" : ""}
            aria-pressed={kvKind === "gqa8"}
            onClick={() => setKvKind("gqa8")}
          >
            GQA-8
          </button>
          <button
            type="button"
            className={kvKind === "mla" ? "active" : ""}
            aria-pressed={kvKind === "mla"}
            onClick={() => setKvKind("mla")}
          >
            MLA-576
          </button>
        </div>
      </div>

      <div className="kernel-sliders-row">
        <label className="kernel-slider">
          Lot <strong>M = {batchM} tokens</strong> (seuil calcul asymptotique M* ≈ {ridgeM})
          <input
            type="range"
            min={1}
            max={1024}
            step={1}
            value={batchM}
            onChange={(e) => setBatchM(Number(e.target.value))}
          />
        </label>
        <label className="kernel-slider">
          Contexte <strong>{ctxK}k tokens</strong> (cache KV FP8 · 1 requête)
          <input
            type="range"
            min={4}
            max={128}
            step={4}
            value={ctxK}
            onChange={(e) => setCtxK(Number(e.target.value))}
          />
        </label>
      </div>

      <RooflineSvg
        gpu={gpu}
        prec={prec}
        intensity={intensity}
        attainablePF={attainablePF}
        ridgeI={ridgeI}
        peakPflops={peakPflops}
        batchM={batchM}
      />

      <div className="kernel-metrics-row" aria-live="polite">
        <div className={`kernel-stat ${intensity >= ridgeI ? "good" : "warn"}`}>
          <span>Intensité I vs crête I*</span>
          <strong>
            {fmt(intensity, 1)} / {fmt(ridgeI, 0)} FLOP/o
          </strong>
        </div>
        <div className="kernel-stat">
          <span>Plafond dense ({formatName})</span>
          <strong>
            {fmt(attainablePF, 2)} / {fmt(peakPflops, 2)} PF/s ({fmt(utilPct, 1)} %)
          </strong>
        </div>
        <div className="kernel-stat">
          <span>Plancher 70 G : poids vs calcul</span>
          <strong>
            {fmt(wReadMs, 2)} ms HBM · {fmt(compMs, 2)} ms MMA
          </strong>
        </div>
        <div className="kernel-stat">
          <span>
            KV ({ctxK}k · {kvLabel} · FP8 / requête)
          </span>
          <strong>
            {fmt(kvGiB, 2)} Gio ({fmt(kvGB, 2)} Go) · {fmt(kvReadMs, 2)} ms HBM · {fmt(nixlXferMs, 1)} ms RDMA
          </strong>
        </div>
      </div>

      <div className="kv-compare-bars" aria-label={`Comparaison des volumes KV à ${ctxK}k tokens`}>
        {kvBars.map((item) => {
          const pct = Math.max(2, (item.gib / maxKvGiB) * 100)
          const selected = item.id === kvKind
          return (
            <div key={item.id} className={`kv-compare-row ${selected ? "selected" : ""}`}>
              <span>{item.label}</span>
              <div className="kv-compare-track" aria-hidden="true">
                <div className="kv-compare-fill" style={{ width: `${pct}%`, background: item.color }} />
              </div>
              <strong>{fmt(item.gib, 2)} Gio</strong>
            </div>
          )
        })}
      </div>

      <div className="roofline-bar-box">
        <div className="roofline-bar-label">
          <span>
            Régime courant : <strong>{regime}</strong>
          </span>
          <span>{fmt(utilPct, 1)} % du plafond dense</span>
        </div>
        <div
          className="roofline-track"
          role="progressbar"
          aria-label="Saturation estimée du plafond de calcul dense"
          aria-valuenow={Math.round(utilPct)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={`roofline-fill ${intensity >= ridgeI ? "compute" : "memory"}`}
            style={{ width: `${Math.max(2, utilPct)}%` }}
          />
        </div>
      </div>

      <p className="kernel-lab-note" aria-live="polite">
        <strong>Lecture :</strong>{" "}
        {prec === "bf16" ? (
          <>
            En <strong>BF16</strong> (plafond {fmt(peakPflops, 2)} PF/s), la lecture des 70 G poids demande{" "}
            <strong>{fmt(wReadMs, 2)} ms</strong> de bande passante HBM3e ; passer en FP8 ou{" "}
            {gpu === "b300" ? "NVFP4" : "MXFP4"} divise ce plancher mémoire par 2× à{" "}
            {gpu === "b300" ? "~3,6×" : "~3,8×"} (seuil calcul courant <strong>M* ≈ {ridgeM} tokens</strong>).
          </>
        ) : (
          <>
            En <strong>{shortPrecLabel}</strong> (plafond dense {fmt(peakPflops, 2)} PF/s
            {gpu === "b300" && prec === "fp4" ? ", ou 15,00 PF/s puce" : ""}), la lecture des 70 G poids passe de{" "}
            {fmt(bf16ReadMs, 2)} ms (BF16) à <strong>{fmt(wReadMs, 2)} ms</strong>, avec un lot seuil asymptotique{" "}
            <strong>M* ≈ {ridgeM} tokens</strong>.
          </>
        )}{" "}
        À {ctxK}k tokens (1 requête, KV FP8), <strong>{kvLabel}</strong> occupe {fmt(kvGiB, 2)} Gio ({fmt(kvGB, 2)} Go),
        soit {fmt(nixlXferMs, 1)} ms sur un lien RDMA 400 Gbit/s (~45 Go/s) pour un transfert P/D <code>llm-d</code> /
        NIXL sans recouvrement couche par couche.
      </p>
    </section>
  )
}

function TmaPipelineLab() {
  const [stages, setStages] = useState<1 | 2 | 3>(2)
  const [target, setTarget] = useState<"b300" | "mi355x" | "mi300x">("b300")
  const [loadCyc, setLoadCyc] = useState(400)
  const [mmaCyc, setMmaCyc] = useState(400)

  const capKiB = target === "b300" ? 228 : target === "mi355x" ? 160 : 64
  const stageKiB = 32 // A (128x64) + B (64x128) in BF16 = 32 KiB per pipeline stage
  const usedKiB = stages * stageKiB
  const fits = usedKiB <= capKiB

  const kTiles = 4
  const seqTotal = kTiles * (loadCyc + mmaCyc)
  const stepCyc = stages === 1 ? loadCyc + mmaCyc : Math.max(loadCyc / (stages - 1), mmaCyc)
  const pipeTotal = stages === 1 ? seqTotal : loadCyc + (kTiles - 1) * stepCyc + mmaCyc
  const speedup = seqTotal / pipeTotal
  const scaleEnd = Math.max(seqTotal, 3200)

  return (
    <section className="kernel-lab" aria-label="Simulateur de pipeline asynchrone TMA / buffer_load_lds">
      <p className="kernel-lab-intro">
        Comparer un tampon unique (séquentiel) à un tampon circulaire asynchrone à 2 ou 3 étages (<strong>TMA</strong>{" "}
        sur Blackwell ou <strong><code>buffer_load_lds</code></strong> sur CDNA4) pour 4 tuiles K (32 Kio par étage A+B
        en BF16) et vérifier la capacité SMEM/LDS disponible.
      </p>

      <div className="kernel-lab-controls">
        <div className="kernel-btn-group" role="group" aria-label="Nombre d’étages du pipeline">
          {([1, 2, 3] as const).map((s) => (
            <button key={s} type="button" className={stages === s ? "active" : ""} aria-pressed={stages === s} onClick={() => setStages(s)}>
              {s === 1 ? "1 étage (séquentiel)" : s === 2 ? "2 étages (double tampon)" : "3 étages (multi-stage)"}
            </button>
          ))}
        </div>

        <div className="kernel-btn-group" role="group" aria-label="Mémoire locale cible">
          <button type="button" className={target === "b300" ? "active" : ""} aria-pressed={target === "b300"} onClick={() => setTarget("b300")}>
            B300 (228 Kio SMEM)
          </button>
          <button type="button" className={target === "mi355x" ? "active" : ""} aria-pressed={target === "mi355x"} onClick={() => setTarget("mi355x")}>
            MI355X (160 Kio LDS)
          </button>
          <button type="button" className={target === "mi300x" ? "active" : ""} aria-pressed={target === "mi300x"} onClick={() => setTarget("mi300x")}>
            MI300X (64 Kio LDS)
          </button>
        </div>
      </div>

      <div className="kernel-sliders-row">
        <label className="kernel-slider">
          Latence copie HBM → local : <strong>{loadCyc} cycles</strong>
          <input type="range" min={200} max={600} step={50} value={loadCyc} onChange={(e) => setLoadCyc(Number(e.target.value))} />
        </label>
        <label className="kernel-slider">
          Calcul matriciel MMA : <strong>{mmaCyc} cycles</strong>
          <input type="range" min={200} max={600} step={50} value={mmaCyc} onChange={(e) => setMmaCyc(Number(e.target.value))} />
        </label>
      </div>

      <div className="kernel-metrics-row" aria-live="polite">
        <div className={`kernel-stat ${stages > 1 ? "good" : "warn"}`}>
          <span>Durée sur 4 tuiles K</span>
          <strong>{fmtInt(Math.round(pipeTotal))} cycles ({fmt(speedup, 2)}× vs séq.)</strong>
        </div>
        <div className={`kernel-stat ${fits ? "good" : "bad"}`}>
          <span>Budget SMEM / LDS ({stages} × 32 Kio)</span>
          <strong>
            {usedKiB} / {capKiB} Kio ({fits ? "valide" : "débordement !"})
          </strong>
        </div>
        <div className="kernel-stat">
          <span>Primitive matérielle</span>
          <strong>{target === "b300" ? "TMA + mbarrier → TMEM" : "buffer_load_lds + s_waitcnt"}</strong>
        </div>
      </div>

      <div className="kernel-svg-wrap">
        <svg className="kernel-svg" viewBox="0 0 680 158" role="img" aria-label={`Chronologie du pipeline asynchrone à ${stages} étage(s)`}>
          <text x="12" y="18" className="ksvg-title">
            Recouvrement Copie HBM ↔ Calcul MMA (4 tuiles K · échelle {fmtInt(scaleEnd)} cycles)
          </text>

          <text x="12" y="58" className="ksvg-axis-strong">
            {target === "b300" ? "TMA HBM" : "buf→LDS"}
          </text>
          <rect x="86" y="38" width="576" height="30" rx="5" className="ksvg-track" />

          <text x="12" y="106" className="ksvg-axis-strong">
            {target === "b300" ? "tcgen05" : "MFMA"}
          </text>
          <rect x="86" y="86" width="576" height="30" rx="5" className="ksvg-track" />

          {Array.from({ length: kTiles }, (_, k) => {
            const loadStart = stages === 1 ? k * (loadCyc + mmaCyc) : k * stepCyc
            const mmaStart = stages === 1 ? loadStart + loadCyc : loadCyc + k * stepCyc
            const lx = 86 + (loadStart / scaleEnd) * 576
            const lw = Math.max(12, (loadCyc / scaleEnd) * 576)
            const mx = 86 + (mmaStart / scaleEnd) * 576
            const mw = Math.max(12, (mmaCyc / scaleEnd) * 576)
            const splitCopyLane = stages === 3 && loadCyc > stepCyc
            const ly = splitCopyLane ? (k % 2 === 0 ? 40 : 54) : 41
            const lh = splitCopyLane ? 12 : 24
            return (
              <g key={k}>
                <rect x={lx} y={ly} width={Math.min(lw, 662 - lx)} height={lh} rx="3" fill={k % 2 === 0 ? "#d97706" : "#ea580c"} opacity="0.88" />
                <text x={lx + Math.min(lw, 662 - lx) / 2} y={ly + lh / 2 + 3.5} textAnchor="middle" className="ksvg-bar-label" fontSize={splitCopyLane ? 8.5 : undefined}>
                  T{k}
                </text>
                <rect x={mx} y="89" width={Math.min(mw, 662 - mx)} height="24" rx="4" fill="#16a34a" opacity="0.9" />
                <text x={mx + Math.min(mw, 662 - mx) / 2} y="105" textAnchor="middle" className="ksvg-bar-label">
                  M{k}
                </text>
              </g>
            )
          })}

          <text x="12" y="142" className="ksvg-sub">
            {!fits
              ? `Attention : ${usedKiB} Kio dépassent les ${capKiB} Kio de cette puce ! Réduire num_stages ou la taille de tuile.`
              : stages === 1
                ? "En mode 1 étage, les unités matricielles attendent chaque chargement HBM avant de démarrer."
                : stages === 2
                  ? `Avec 2 étages, le chargement de la tuile k+1 se déroule en parallèle du calcul de la tuile k (gain ${fmt(speedup, 2)}× sur 4 tuiles).`
                  : `Avec 3 étages, jusqu’à 2 copies asynchrones (k+1 et k+2) restent en vol pendant le calcul de k (gain ${fmt(speedup, 2)}× sur 4 tuiles).`}
          </text>
        </svg>
      </div>
    </section>
  )
}

function MoeTboLab() {
  const [tbo, setTbo] = useState(true)
  const [commUs, setCommUs] = useState(80)
  const [batchM, setBatchM] = useState(1024)
  const [skew, setSkew] = useState(1.5)

  const attnUs = 100
  const moeUs = Math.round(100 * skew)
  const seqUs = attnUs + commUs + moeUs
  const tboUs = attnUs / 2 + Math.max(attnUs / 2, commUs / 2) + Math.max(moeUs / 2, commUs / 2) + moeUs / 2
  const activeUs = tbo ? tboUs : seqUs
  const savingPct = (1 - tboUs / seqUs) * 100
  const mExpertAvg = (batchM * 8) / 256
  const mExpertHot = mExpertAvg * skew
  const scaleMax = Math.max(seqUs, 420)

  return (
    <section className="kernel-lab" aria-label="Simulateur MoE et chevauchement double micro-lot TBO">
      <p className="kernel-lab-intro">
        Explorer ensemble la <strong>fragmentation MoE</strong> (E = 256 experts, top-8) et le{" "}
        <strong>double micro-lot (Two-Batch Overlap · TBO)</strong> : découper un grand lot en micro-lots A et B cache
        le <code>All-to-All</code> EP derrière l’attention et les experts.
      </p>

      <div className="kernel-lab-controls">
        <div className="kernel-btn-group" role="group" aria-label="Mode d’exécution EP">
          <button type="button" className={!tbo ? "active" : ""} aria-pressed={!tbo} onClick={() => setTbo(false)}>
            1 lot séquentiel (comm exposée)
          </button>
          <button type="button" className={tbo ? "active" : ""} aria-pressed={tbo} onClick={() => setTbo(true)}>
            Double micro-lot (TBO)
          </button>
        </div>
      </div>

      <div className="kernel-sliders-row">
        <label className="kernel-slider">
          All-to-All EP : <strong>{commUs} µs</strong> (Attn = 100 µs, MoE chaud = {moeUs} µs)
          <input type="range" min={20} max={160} step={10} value={commUs} onChange={(e) => setCommUs(Number(e.target.value))} />
        </label>
        <label className="kernel-slider">
          Lot global <strong>M = {fmtInt(batchM)} tokens</strong> (E = 256, k = 8)
          <input type="range" min={64} max={16384} step={64} value={batchM} onChange={(e) => setBatchM(Number(e.target.value))} />
        </label>
        <label className="kernel-slider">
          Déséquilibre expert chaud : <strong>{fmt(skew, 1)}×</strong>
          <input type="range" min={1} max={3} step={0.5} value={skew} onChange={(e) => setSkew(Number(e.target.value))} />
        </label>
      </div>

      <div className="kernel-metrics-row" aria-live="polite">
        <div className={`kernel-stat ${tbo ? "good" : "warn"}`}>
          <span>Durée de la couche MoE</span>
          <strong>{fmt(activeUs, 1)} µs ({tbo ? `−${fmt(savingPct, 1)} % vs séq.` : `${commUs} µs réseau exposé`})</strong>
        </div>
        <div className={`kernel-stat ${mExpertAvg >= 335 ? "good" : "warn"}`}>
          <span>Lot effectif par expert (moy / chaud)</span>
          <strong>
            {fmt(mExpertAvg, 1)} / {fmt(mExpertHot, 1)} tok ({mExpertAvg >= 335 ? "Compute" : "HBM-bound"})
          </strong>
        </div>
        <div className="kernel-stat">
          <span>Basculement TBO</span>
          <strong>{commUs / 2 <= attnUs / 2 ? "100 % du réseau masqué" : `${fmt(commUs / 2 - attnUs / 2, 0)} µs encore exposés`}</strong>
        </div>
      </div>

      <div className="kernel-svg-wrap">
        <svg className="kernel-svg" viewBox="0 0 680 156" role="img" aria-label={`Chronologie calcul et All-to-All EP en mode ${tbo ? "TBO" : "séquentiel"}`}>
          <text x="12" y="18" className="ksvg-title">
            Chronologie des deux flux GPU ({tbo ? "Double micro-lot A / B chevauché" : "Séquentiel : calcul à l’arrêt pendant All-to-All"})
          </text>

          <text x="12" y="58" className="ksvg-axis-strong">
            Calcul
          </text>
          <rect x="86" y="38" width="576" height="30" rx="5" className="ksvg-track" />

          <text x="12" y="106" className="ksvg-axis-strong">
            Comm EP
          </text>
          <rect x="86" y="86" width="576" height="30" rx="5" className="ksvg-track" />

          {!tbo ? (
            <g>
              <rect x="86" y="41" width={(attnUs / scaleMax) * 576} height="24" rx="4" fill="#2563eb" />
              <text x={86 + ((attnUs / scaleMax) * 576) / 2} y="57" textAnchor="middle" className="ksvg-bar-label">
                Attn ({attnUs})
              </text>
              <rect x={86 + (attnUs / scaleMax) * 576} y="41" width={(commUs / scaleMax) * 576} height="24" rx="4" className="ksvg-idle" />
              <rect x={86 + (attnUs / scaleMax) * 576} y="89" width={(commUs / scaleMax) * 576} height="24" rx="4" fill="#d97706" />
              <text x={86 + ((attnUs + commUs / 2) / scaleMax) * 576} y="105" textAnchor="middle" className="ksvg-bar-label">
                A2A ({commUs})
              </text>
              <rect x={86 + ((attnUs + commUs) / scaleMax) * 576} y="41" width={(moeUs / scaleMax) * 576} height="24" rx="4" fill="#16a34a" />
              <text x={86 + ((attnUs + commUs + moeUs / 2) / scaleMax) * 576} y="57" textAnchor="middle" className="ksvg-bar-label">
                MoE ({moeUs})
              </text>
            </g>
          ) : (
            (() => {
              const aA0 = 0
              const aA1 = attnUs / 2
              const aB0 = aA1
              const aB1 = attnUs
              const cA0 = aA1
              const cA1 = cA0 + commUs / 2
              const mA0 = Math.max(aB1, cA1)
              const mA1 = mA0 + moeUs / 2
              const cB0 = aB1
              const cB1 = cB0 + commUs / 2
              const mB0 = Math.max(mA1, cB1)
              const mB1 = mB0 + moeUs / 2
              const seg = (s: number, e: number, y: number, fill: string, label: string) => {
                const x = 86 + (s / scaleMax) * 576
                const w = Math.max(12, ((e - s) / scaleMax) * 576)
                return (
                  <g>
                    <rect x={x} y={y} width={w} height="24" rx="4" fill={fill} opacity="0.92" />
                    {w >= 34 && (
                      <text x={x + w / 2} y={y + 16} textAnchor="middle" className="ksvg-bar-label">
                        {label}
                      </text>
                    )}
                  </g>
                )
              }
              return (
                <g>
                  {seg(aA0, aA1, 41, "#2563eb", "Attn A")}
                  {seg(aB0, aB1, 41, "#3b82f6", "Attn B")}
                  {seg(cA0, cA1, 89, "#d97706", "A2A A")}
                  {seg(mA0, mA1, 41, "#16a34a", "MoE A")}
                  {seg(cB0, cB1, 89, "#f59e0b", "A2A B")}
                  {seg(mB0, mB1, 41, "#15803d", "MoE B")}
                </g>
              )
            })()
          )}

          <text x="12" y="142" className="ksvg-sub">
            Total séquentiel : {fmtInt(seqUs)} µs · Total TBO : {fmt(tboUs, 1)} µs (DeepEP / MORI EP).
          </text>
        </svg>
      </div>
    </section>
  )
}

function NsaSparseLab() {
  const [ctxK, setCtxK] = useState<8 | 16 | 32 | 64>(64)
  const [strideD, setStrideD] = useState<8 | 16 | 32>(16)
  const [selBlocks, setSelBlocks] = useState<8 | 16 | 32>(16)

  const totalTok = ctxK * 1024
  const cmpTok = Math.round(totalTok / strideD)
  const slcTok = selBlocks * 64
  const winTok = 512
  const nsaTok = cmpTok + slcTok + winTok
  const speedup = totalTok / nsaTok
  const savedPct = (1 - nsaTok / totalTok) * 100

  const cmpW = Math.max(8, (cmpTok / totalTok) * 570)
  const slcW = Math.max(8, (slcTok / totalTok) * 570)
  const winW = Math.max(6, (winTok / totalTok) * 570)

  return (
    <section className="kernel-lab" aria-label="Simulateur des trois branches Native Sparse Attention">
      <p className="kernel-lab-intro">
        Comparer les lectures HBM au décodage entre <strong>attention dense</strong> et{" "}
        <strong>Native Sparse Attention (NSA, Tableau 4 p. 14)</strong> : branche comprimée (<code>T/d</code>), blocs
        contigus sélectionnés (<code>n × 64</code> partagés par groupe GQA) et fenêtre locale (<code>w = 512</code>).
      </p>

      <div className="kernel-lab-controls">
        <div className="kernel-btn-group" role="group" aria-label="Longueur du contexte">
          {([8, 16, 32, 64] as const).map((k) => (
            <button key={k} type="button" className={ctxK === k ? "active" : ""} aria-pressed={ctxK === k} onClick={() => setCtxK(k)}>
              {k}k tokens
            </button>
          ))}
        </div>
        <div className="kernel-btn-group" role="group" aria-label="Pas de compression d">
          {([8, 16, 32] as const).map((d) => (
            <button key={d} type="button" className={strideD === d ? "active" : ""} aria-pressed={strideD === d} onClick={() => setStrideD(d)}>
              Pas d = {d}
            </button>
          ))}
        </div>
        <div className="kernel-btn-group" role="group" aria-label="Blocs sélectionnés n">
          {([8, 16, 32] as const).map((n) => (
            <button key={n} type="button" className={selBlocks === n ? "active" : ""} aria-pressed={selBlocks === n} onClick={() => setSelBlocks(n)}>
              n = {n} blocs (×64)
            </button>
          ))}
        </div>
      </div>

      <div className="kernel-metrics-row" aria-live="polite">
        <div className="kernel-stat good">
          <span>Volume lu NSA vs Dense</span>
          <strong>{fmtInt(nsaTok)} / {fmtInt(totalTok)} tokens</strong>
        </div>
        <div className="kernel-stat good">
          <span>Facteur de réduction HBM</span>
          <strong>{fmt(speedup, 1)}× (−{fmt(savedPct, 1)} % octets)</strong>
        </div>
        <div className="kernel-stat">
          <span>Décomposition (cmp + slc + win)</span>
          <strong>{fmtInt(cmpTok)} + {fmtInt(slcTok)} + {winTok}</strong>
        </div>
      </div>

      <div className="kernel-svg-wrap">
        <svg className="kernel-svg" viewBox="0 0 680 144" role="img" aria-label={`Comparaison des lectures mémoire dense vs NSA à ${ctxK}k tokens`}>
          <text x="12" y="18" className="ksvg-title">
            Tokens KV équivalents lus par pas de décodage (T = {fmtInt(totalTok)})
          </text>

          <text x="12" y="56" className="ksvg-axis-strong">
            Dense
          </text>
          <rect x="86" y="38" width="570" height="26" rx="4" fill="#dc2626" opacity="0.82" />
          <text x="371" y="55" textAnchor="middle" className="ksvg-bar-label">
            100 % du cache KV lu ({fmtInt(totalTok)} tokens)
          </text>

          <text x="12" y="102" className="ksvg-axis-strong">
            NSA
          </text>
          <rect x="86" y="84" width="570" height="26" rx="4" className="ksvg-track" />
          <rect x="86" y="84" width={cmpW} height="26" rx="3" fill="#2563eb" />
          <rect x={86 + cmpW + 2} y="84" width={slcW} height="26" rx="3" fill="#16a34a" />
          <rect x={86 + cmpW + slcW + 4} y="84" width={winW} height="26" rx="3" fill="#d97706" />
          <text x={Math.min(86 + cmpW + slcW + winW + 14, 540)} y="101" className="ksvg-axis-strong">
            {fmtInt(nsaTok)} tok ({fmt(speedup, 1)}×)
          </text>

          <g transform="translate(86, 132)">
            <rect x="0" y="-9" width="10" height="10" rx="2" fill="#2563eb" />
            <text x="15" y="0" className="ksvg-sub">Comprimée ({fmtInt(cmpTok)})</text>
            <rect x="152" y="-9" width="10" height="10" rx="2" fill="#16a34a" />
            <text x="167" y="0" className="ksvg-sub">Top-{selBlocks} blocs ×64 ({fmtInt(slcTok)})</text>
            <rect x="364" y="-9" width="10" height="10" rx="2" fill="#d97706" />
            <text x="379" y="0" className="ksvg-sub">Fenêtre ({winTok})</text>
          </g>
        </svg>
      </div>
    </section>
  )
}

function VAttentionLab() {
  const [modelIdx, setModelIdx] = useState(2) // default Llama-3-8B TP1
  const [pageKiB, setPageKiB] = useState<64 | 256 | 2048>(64)
  const [reqs, setReqs] = useState(64)

  const models = [
    { label: "Yi-6B TP1", kioTok: 1, layers: 32 },
    { label: "Yi-6B TP2", kioTok: 0.5, layers: 32 },
    { label: "Llama-3-8B TP1", kioTok: 2, layers: 32 },
    { label: "Llama-3-8B TP2", kioTok: 1, layers: 32 },
  ]
  const m = models[modelIdx]
  const tokensPerBlock = Math.round(pageKiB / m.kioTok)
  const avgWasteGiB = (reqs * 2 * m.layers * (pageKiB / 2)) / (1024 * 1024)
  const waste2MGiB = (reqs * 2 * m.layers * (2048 / 2)) / (1024 * 1024)

  return (
    <section className="kernel-lab" aria-label="Simulateur vAttention CUDA VMM vs PagedAttention">
      <p className="kernel-lab-intro">
        Reproduire le <strong>Tableau 8 de vAttention (p. 13)</strong> : comparer le nombre de tokens par bloc physique
        et la fragmentation interne moyenne selon la taille de page CUDA VMM (<code>64 Kio</code>, <code>256 Kio</code>{" "}
        ou <code>2 Mio</code> standard).
      </p>

      <div className="kernel-lab-controls">
        <div className="kernel-btn-group" role="group" aria-label="Modèle et parallélisme">
          {models.map((item, idx) => (
            <button key={item.label} type="button" className={modelIdx === idx ? "active" : ""} aria-pressed={modelIdx === idx} onClick={() => setModelIdx(idx)}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="kernel-btn-group" role="group" aria-label="Taille de page physique CUDA VMM">
          {([64, 256, 2048] as const).map((p) => (
            <button key={p} type="button" className={pageKiB === p ? "active" : ""} aria-pressed={pageKiB === p} onClick={() => setPageKiB(p)}>
              {p === 2048 ? "2 Mio (CUDA std)" : `${p} Kio (page fine)`}
            </button>
          ))}
        </div>
      </div>

      <div className="kernel-sliders-row">
        <label className="kernel-slider">
          Requêtes actives simultanées : <strong>{reqs} requêtes</strong> (32 couches × K et V = 64 tenseurs/req)
          <input type="range" min={1} max={128} step={1} value={reqs} onChange={(e) => setReqs(Number(e.target.value))} />
        </label>
      </div>

      <div className="kernel-metrics-row" aria-live="polite">
        <div className={`kernel-stat ${tokensPerBlock <= 128 ? "good" : tokensPerBlock <= 512 ? "warn" : "bad"}`}>
          <span>Tokens par bloc physique (Tab. 8)</span>
          <strong>{fmtInt(tokensPerBlock)} tokens / bloc</strong>
        </div>
        <div className={`kernel-stat ${avgWasteGiB <= 0.5 ? "good" : avgWasteGiB <= 2 ? "warn" : "bad"}`}>
          <span>Fragmentation interne moyenne</span>
          <strong>{fmt(avgWasteGiB, 3)} Gio ({pageKiB < 2048 ? `vs ${fmt(waste2MGiB, 2)} Gio à 2 Mio` : "plafond 2 Mio"})</strong>
        </div>
        <div className="kernel-stat">
          <span>Traduction d’adresse</span>
          <strong>Matérielle (MMU GPU · tenseur virtuel contigu)</strong>
        </div>
      </div>

      <div className="kernel-svg-wrap">
        <svg className="kernel-svg" viewBox="0 0 680 154" role="img" aria-label={`Mapping mémoire virtuelle contiguë vAttention pour ${m.label} avec pages de ${pageKiB} Kio`}>
          <text x="12" y="18" className="ksvg-title">
            Espace virtuel contigu vu par le noyau FA2/FI → trames HBM mappées à la demande (cuMemMap)
          </text>

          {/* Virtual contiguous buffer */}
          <text x="12" y="54" className="ksvg-axis-strong">Virtuel</text>
          <rect x="86" y="34" width="140" height="28" rx="4" fill="#2563eb" opacity="0.9" />
          <text x="156" y="52" textAnchor="middle" className="ksvg-bar-label">Page 0 ({tokensPerBlock} tok)</text>
          <rect x="228" y="34" width="140" height="28" rx="4" fill="#16a34a" opacity="0.9" />
          <text x="298" y="52" textAnchor="middle" className="ksvg-bar-label">Page 1 (partielle)</text>
          <rect x="370" y="34" width="286" height="28" rx="4" className="ksvg-track" strokeDasharray="4 3" />
          <text x="513" y="52" textAnchor="middle" className="ksvg-sub">Réservé virtuellement (0 o HBM · cuMemAddressReserve)</text>

          {/* Mapping arrows */}
          <line x1="156" y1="62" x2="176" y2="94" stroke="#2563eb" strokeWidth="1.8" />
          <line x1="298" y1="62" x2="476" y2="94" stroke="#16a34a" strokeWidth="1.8" />

          {/* Physical HBM frames */}
          <text x="12" y="114" className="ksvg-axis-strong">HBM</text>
          <rect x="86" y="94" width="60" height="28" rx="4" className="ksvg-track" />
          <text x="116" y="112" textAnchor="middle" className="ksvg-sub">libre</text>
          <rect x="150" y="94" width="104" height="28" rx="4" fill="#2563eb" opacity="0.88" />
          <text x="202" y="112" textAnchor="middle" className="ksvg-bar-label">Trame P7</text>
          <rect x="258" y="94" width="160" height="28" rx="4" className="ksvg-track" />
          <text x="338" y="112" textAnchor="middle" className="ksvg-sub">autres requêtes</text>
          <rect x="422" y="94" width="104" height="28" rx="4" fill="#16a34a" opacity="0.88" />
          <text x="474" y="112" textAnchor="middle" className="ksvg-bar-label">Trame P19</text>
          <rect x="530" y="94" width="126" height="28" rx="4" className="ksvg-track" />
          <text x="593" y="112" textAnchor="middle" className="ksvg-sub">pool libre</text>

          <text x="12" y="144" className="ksvg-sub">
            Sans table de blocs dans le noyau : le noyau dense lit [0..T] en continu tandis que la MMU redirige vers P7 et P19.
          </text>
        </svg>
      </div>
    </section>
  )
}

export function KernelLab({ lessonId }: { lessonId: string }) {
  if (BANK_LESSONS.has(lessonId)) {
    return <BankSwizzleLab initialArch={lessonId === "architecture-sm-cu" ? "rocm" : "cuda"} />
  }
  if (TMA_LESSONS.has(lessonId)) {
    return <TmaPipelineLab />
  }
  if (MOE_TBO_LESSONS.has(lessonId)) {
    return <MoeTboLab />
  }
  if (NSA_LESSONS.has(lessonId)) {
    return <NsaSparseLab />
  }
  if (VATTN_LESSONS.has(lessonId)) {
    return <VAttentionLab />
  }
  return <RooflineKvLab lessonId={lessonId} />
}
