import { useMemo, useState } from "react"
import "./kernel-lab.css"

const BANK_LESSONS = new Set(["memoire-partagee-lds", "warp-vs-wavefront", "architecture-sm-cu"])

function fmt(value: number, digits = 2): string {
  return new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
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

function RooflineKvLab({ lessonId }: { lessonId: string }) {
  const [gpu, setGpu] = useState<"b300" | "mi355x">("b300")
  const [prec, setPrec] = useState<"bf16" | "fp8" | "fp4">("fp8")
  const [batchM, setBatchM] = useState(32)
  const [kvKind, setKvKind] = useState<"mha" | "gqa8" | "mla">(
    lessonId === "attention-decode-splitkv-mla" ? "mla" : "gqa8",
  )
  const [ctxK, setCtxK] = useState(lessonId === "llm-d" ? 64 : 32)

  const bwTBs = 8.0 // Published 8 TB/s HBM3e for both B300 and MI355X
  // Published HGX B300 dense specs (2.25 / 4.5 / 13.5 PF/s; chip specs reach 2.5 / 5.0 / 15.0 PF/s)
  // and MI355X dense specs (2.5 / 5.0 / 10.1 PF/s)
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

  // Weight-only asymptotic intensity (valid when M << K, N)
  const ridgeI = (peakPflops * 1e15) / (bwTBs * 1e12) // FLOP/octet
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

  // Illustrative 60-layer model KV volume (FP8 = 1 B/elem) and 400 GbE / NDR transfer (~45 GB/s effective)
  const layers = 60
  const elemsPerLayerTok = kvKind === "mha" ? 2 * 64 * 128 : kvKind === "gqa8" ? 2 * 8 * 128 : 576
  const kvBytes = ctxK * 1024 * layers * elemsPerLayerTok * 1 // FP8 KV
  const kvGiB = kvBytes / 1024 ** 3
  const kvGB = kvBytes / 1e9
  const kvReadMs = (kvBytes / 8e12) * 1000
  const nixlXferMs = (kvBytes / 45e9) * 1000 // single 400 Gbps RDMA link ~45 Go/s

  // Illustrative 70B dense weights read floor vs compute floor
  const params = 70e9
  const bf16ReadMs = ((params * 2.0) / 8e12) * 1000 // 17.50 ms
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
            {gpu === "b300" ? "NVFP4" : "MXFP4"} divise ce plancher mémoire par 2× à ~3,7× (seuil calcul courant{" "}
            <strong>M* ≈ {ridgeM} tokens</strong>).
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

export function KernelLab({ lessonId }: { lessonId: string }) {
  if (BANK_LESSONS.has(lessonId)) {
    return <BankSwizzleLab initialArch={lessonId === "architecture-sm-cu" ? "rocm" : "cuda"} />
  }
  return <RooflineKvLab lessonId={lessonId} />
}
