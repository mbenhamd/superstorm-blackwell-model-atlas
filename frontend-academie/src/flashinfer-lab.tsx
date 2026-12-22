import { useMemo, useState } from "react"
import "./kernel-lab.css"

type FlashInferTab = "plan" | "cascade" | "graph"

function fmt(value: number, digits = 2): string {
  return new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
}

function fmtInt(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value)
}

const REQ_COLORS = ["#2563eb", "#16a34a", "#7c3aed", "#d97706"]
const REQ_PRESETS: { id: string; label: string; lengths: [number, number, number, number] }[] = [
  { id: "skewed", label: "Asymétrique (Fig. 6)", lengths: [12000, 1000, 1000, 2000] },
  { id: "coding", label: "Agent de code (2 longues)", lengths: [24000, 20000, 2000, 2000] },
  { id: "extreme", label: "Retardataire extrême", lengths: [28000, 1000, 1000, 2000] },
  { id: "uniform", label: "Uniforme (4 × 4k)", lengths: [4000, 4000, 4000, 4000] },
]

interface SmSlice {
  req: number
  tokens: number
  part?: string
}

function buildBalancedPlan(lengths: number[], numSms: number): { lanes: SmSlice[][]; splitReqs: number } {
  const total = lengths.reduce((a, b) => a + b, 0)
  const target = Math.ceil(total / numSms)
  const lanes: SmSlice[][] = Array.from({ length: numSms }, () => [])
  const loads = Array(numSms).fill(0)
  const reqPartCounts = Array(lengths.length).fill(0)
  const reqChunks: { req: number; tokens: number }[][] = Array.from({ length: numSms }, () => [])

  let sm = 0
  for (let r = 0; r < lengths.length; r++) {
    let remaining = lengths[r]
    while (remaining > 0) {
      while (sm < numSms - 1 && loads[sm] >= target) sm += 1
      const room = sm === numSms - 1 ? remaining : Math.max(1, target - loads[sm])
      const take = Math.min(remaining, room)
      reqChunks[sm].push({ req: r, tokens: take })
      loads[sm] += take
      remaining -= take
      reqPartCounts[r] += 1
      if (loads[sm] >= target && sm < numSms - 1) sm += 1
    }
  }

  const seenParts = Array(lengths.length).fill(0)
  for (let s = 0; s < numSms; s++) {
    for (const chunk of reqChunks[s]) {
      seenParts[chunk.req] += 1
      lanes[s].push({
        req: chunk.req,
        tokens: chunk.tokens,
        part: reqPartCounts[chunk.req] > 1 ? `${seenParts[chunk.req]}/${reqPartCounts[chunk.req]}` : undefined,
      })
    }
  }
  const splitReqs = reqPartCounts.filter((c) => c > 1).length
  return { lanes, splitReqs }
}

function PlanBalancePanel() {
  const [presetId, setPresetId] = useState("skewed")
  const [req0Len, setReq0Len] = useState(12000)
  const [mode, setMode] = useState<"naive" | "balanced">("balanced")

  const preset = REQ_PRESETS.find((p) => p.id === presetId) ?? REQ_PRESETS[0]
  const lengths = useMemo(
    () => [req0Len, preset.lengths[1], preset.lengths[2], preset.lengths[3]],
    [req0Len, preset],
  )

  const naiveLanes: SmSlice[][] = lengths.map((tokens, req) => [{ req, tokens }])
  const balanced = useMemo(() => buildBalancedPlan(lengths, 4), [lengths])
  const activeLanes = mode === "naive" ? naiveLanes : balanced.lanes
  const smLoads = activeLanes.map((slices) => slices.reduce((sum, s) => sum + s.tokens, 0))
  const totalTokens = lengths.reduce((a, b) => a + b, 0)
  const naiveMax = Math.max(...lengths)
  const balancedMax = Math.max(...balanced.lanes.map((slices) => slices.reduce((sum, s) => sum + s.tokens, 0)))
  const currentMax = Math.max(...smLoads, 1)
  const avgUtilPct = (totalTokens / (4 * currentMax)) * 100
  const idealSpeedup = naiveMax / Math.max(balancedMax, 1)
  const scaleMax = Math.max(naiveMax, 4000)

  return (
    <div className="fi-panel">
      <p className="kernel-lab-intro">
        Observer comment l’ordonnanceur <strong>Inspector-Executor</strong> de FlashInfer (<code>plan()</code>, Alg. 1
        p. 7) élimine les retardataires sur 4 SM en découpant les séquences longues et en regroupant les courtes avant
        de fusionner les partiels par log-sum-exp (<code>merge_state</code>).
      </p>

      <div className="kernel-lab-controls">
        <div className="kernel-btn-group" role="group" aria-label="Mode d’affectation aux SM">
          <button
            type="button"
            className={mode === "naive" ? "active" : ""}
            aria-pressed={mode === "naive"}
            onClick={() => setMode("naive")}
          >
            Naïf (1 SM / requête)
          </button>
          <button
            type="button"
            className={mode === "balanced" ? "active" : ""}
            aria-pressed={mode === "balanced"}
            onClick={() => setMode("balanced")}
          >
            FlashInfer plan() équilibré
          </button>
        </div>

        <div className="kernel-btn-group" role="group" aria-label="Profil de longueurs du lot">
          {REQ_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={presetId === p.id ? "active" : ""}
              aria-pressed={presetId === p.id}
              onClick={() => {
                setPresetId(p.id)
                setReq0Len(p.lengths[0])
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="kernel-sliders-row">
        <label className="kernel-slider">
          Longueur KV de la requête 0 (R0) : <strong>{fmtInt(req0Len)} tokens</strong>{" "}
          (autres : {lengths.slice(1).map((v) => `${v / 1000}k`).join(" · ")})
          <input
            type="range"
            min={2000}
            max={32000}
            step={1000}
            value={req0Len}
            onChange={(e) => setReq0Len(Number(e.target.value))}
          />
        </label>
      </div>

      <div className="kernel-metrics-row" aria-live="polite">
        <div className={`kernel-stat ${mode === "balanced" ? "good" : avgUtilPct < 60 ? "bad" : "warn"}`}>
          <span>Goulot (SM le plus chargé)</span>
          <strong>{fmtInt(currentMax)} tokens KV</strong>
        </div>
        <div className={`kernel-stat ${avgUtilPct >= 90 ? "good" : avgUtilPct < 60 ? "bad" : "warn"}`}>
          <span>Utilisation moyenne (4 SM)</span>
          <strong>{fmt(avgUtilPct, 1)} %</strong>
        </div>
        <div className="kernel-stat good">
          <span>Gain d’équilibrage idéal</span>
          <strong>{fmt(idealSpeedup, 2)}× ({fmtInt(naiveMax)} → {fmtInt(balancedMax)})</strong>
        </div>
        <div className="kernel-stat">
          <span>Fusions Stage 2 (LSE)</span>
          <strong>
            {mode === "naive"
              ? "0 (aucun Split-KV)"
              : `${balanced.splitReqs} requête${balanced.splitReqs > 1 ? "s" : ""} découpée${balanced.splitReqs > 1 ? "s" : ""}`}
          </strong>
        </div>
      </div>

      <div className="kernel-svg-wrap">
        <svg
          className="kernel-svg"
          viewBox="0 0 680 232"
          role="img"
          aria-label={`Répartition des ${fmtInt(totalTokens)} positions KV sur 4 SM en mode ${mode === "naive" ? "naïf" : "FlashInfer équilibré"}`}
        >
          <text x="12" y="18" className="ksvg-title">
            Charge KV par SM ({mode === "naive" ? "Naïf : 1 SM par requête" : "FlashInfer plan() : découpage + regroupement"})
          </text>
          <text x="668" y="18" textAnchor="end" className="ksvg-sub">
            Total lot : {fmtInt(totalTokens)} tokens
          </text>

          {/* Max finish barrier line */}
          {(() => {
            const xMax = 76 + (currentMax / scaleMax) * 510
            return (
              <g>
                <line x1={xMax} y1="28" x2={xMax} y2="178" className={mode === "balanced" ? "ksvg-line-good" : "ksvg-line-bad"} strokeDasharray="4 3" />
                <text x={Math.min(xMax, 575)} y="194" textAnchor="middle" className="ksvg-sub">
                  Fin du pas : {fmtInt(currentMax)} tok
                </text>
              </g>
            )
          })()}

          {activeLanes.map((slices, smIdx) => {
            const y = 36 + smIdx * 36
            const load = smLoads[smIdx]
            let cursorX = 76
            const endX = 76 + (currentMax / scaleMax) * 510
            const loadX = 76 + (load / scaleMax) * 510
            return (
              <g key={smIdx}>
                <text x="12" y={y + 18} className="ksvg-axis-strong">
                  SM {smIdx}
                </text>
                <rect x="76" y={y} width="510" height="26" rx="5" className="ksvg-track" />
                {slices.map((s, idx) => {
                  const w = Math.max(4, (s.tokens / scaleMax) * 510)
                  const x = cursorX
                  cursorX += w
                  return (
                    <g key={idx}>
                      <rect
                        x={x}
                        y={y + 1}
                        width={Math.max(2, w - 1.5)}
                        height="24"
                        rx="4"
                        fill={REQ_COLORS[s.req]}
                        opacity="0.9"
                      />
                      {w >= 34 && (
                        <text x={x + w / 2} y={y + 17} textAnchor="middle" className="ksvg-bar-label">
                          R{s.req}
                          {s.part ? ` (${s.part})` : ""}
                        </text>
                      )}
                    </g>
                  )
                })}
                {endX - loadX > 6 && (
                  <g>
                    <rect
                      x={loadX}
                      y={y + 2}
                      width={endX - loadX}
                      height="22"
                      rx="3"
                      className="ksvg-idle"
                    />
                    {endX - loadX > 52 && (
                      <text x={loadX + (endX - loadX) / 2} y={y + 17} textAnchor="middle" className="ksvg-idle-label">
                        attente
                      </text>
                    )}
                  </g>
                )}
                <text x="596" y={y + 17} className="ksvg-axis">
                  {fmtInt(load)}
                </text>
              </g>
            )
          })}

          {/* Legend */}
          <g transform="translate(12, 218)">
            {[0, 1, 2, 3].map((r) => (
              <g key={r} transform={`translate(${r * 116}, 0)`}>
                <rect x="0" y="-9" width="10" height="10" rx="2" fill={REQ_COLORS[r]} />
                <text x="15" y="0" className="ksvg-sub">
                  R{r} ({lengths[r] / 1000}k)
                </text>
              </g>
            ))}
          </g>
        </svg>
      </div>

      <p className="kernel-lab-note" aria-live="polite">
        <strong>Conséquence :</strong>{" "}
        {mode === "naive"
          ? `Sans équilibrage, SM 0 lit seul ${fmtInt(naiveMax)} tokens tandis que les autres SM restent inactifs (utilisation moyenne ${fmt(avgUtilPct, 1)} %).`
          : `plan() équilibre la charge autour de ${fmtInt(balancedMax)} tokens/SM (${fmt(avgUtilPct, 1)} % d’utilisation, gain idéal ${fmt(idealSpeedup, 2)}×). ${balanced.splitReqs > 0 ? "Un noyau Stage 2 léger combine ensuite les sorties partielles (O, LSE) des séquences découpées." : "Toutes les longueurs étant égales, aucune fusion Stage 2 n’est nécessaire."}`}
      </p>
    </div>
  )
}

function CascadeBsrPanel() {
  const [batchB, setBatchB] = useState(16)
  const [prefixK, setPrefixK] = useState(8)
  const [suffixTok, setSuffixTok] = useState(512)
  const [cascadeOn, setCascadeOn] = useState(true)

  const prefixTok = prefixK * 1024
  const bytesPerTok = 60 * 2 * 8 * 128 * 1 // 60 layers, GQA-8 FP8 = 122 880 B/tok
  const naiveGB = (batchB * (prefixTok + suffixTok) * bytesPerTok) / 1e9
  const cascadeGB = ((prefixTok + batchB * suffixTok) * bytesPerTok) / 1e9
  const activeGB = cascadeOn ? cascadeGB : naiveGB
  const hbmFloorMs = (activeGB / 8000) * 1000 // 8 TB/s
  const ratio = naiveGB / Math.max(cascadeGB, 1e-6)
  const displayedRows = Math.min(batchB, 6)

  return (
    <div className="fi-panel">
      <p className="kernel-lab-intro">
        Tester l’<strong>attention en cascade BSR</strong> (FlashInfer, Figs. 2–3 p. 4) sur un modèle 60 couches GQA-8
        FP8 (8 To/s HBM3e) : quand <strong>B</strong> requêtes partagent un préfixe système <strong>P</strong>, la
        cascade lit ce préfixe <strong>une seule fois</strong> en tuile GEMM dense puis fusionne les suffixes uniques
        par log-sum-exp (<code>merge_state</code>).
      </p>

      <div className="kernel-lab-controls">
        <div className="kernel-btn-group" role="group" aria-label="Stratégie de lecture du préfixe partagé">
          <button
            type="button"
            className={!cascadeOn ? "active" : ""}
            aria-pressed={!cascadeOn}
            onClick={() => setCascadeOn(false)}
          >
            Lecture naïve (préfixe relu B fois)
          </button>
          <button
            type="button"
            className={cascadeOn ? "active" : ""}
            aria-pressed={cascadeOn}
            onClick={() => setCascadeOn(true)}
          >
            Cascade BSR FlashInfer (1 lecture dense)
          </button>
        </div>
      </div>

      <div className="kernel-sliders-row">
        <label className="kernel-slider">
          Taille du lot <strong>B = {batchB} requêtes</strong>
          <input type="range" min={1} max={32} step={1} value={batchB} onChange={(e) => setBatchB(Number(e.target.value))} />
        </label>
        <label className="kernel-slider">
          Préfixe partagé <strong>P = {prefixK}k tokens</strong>
          <input type="range" min={0} max={16} step={1} value={prefixK} onChange={(e) => setPrefixK(Number(e.target.value))} />
        </label>
        <label className="kernel-slider">
          Suffixe unique <strong>S = {suffixTok} tokens / req</strong>
          <input
            type="range"
            min={256}
            max={4096}
            step={256}
            value={suffixTok}
            onChange={(e) => setSuffixTok(Number(e.target.value))}
          />
        </label>
      </div>

      <div className="kernel-metrics-row" aria-live="polite">
        <div className={`kernel-stat ${cascadeOn && prefixK > 0 && batchB > 1 ? "good" : "warn"}`}>
          <span>Volume KV lu en HBM</span>
          <strong>{fmt(activeGB, 2)} Go / pas</strong>
        </div>
        <div className="kernel-stat good">
          <span>Réduction HBM (Naïf → Cascade)</span>
          <strong>{fmt(ratio, 2)}× ({fmt(naiveGB, 2)} → {fmt(cascadeGB, 2)} Go)</strong>
        </div>
        <div className="kernel-stat">
          <span>Plancher lecture à 8 To/s</span>
          <strong>{fmt(hbmFloorMs, 2)} ms</strong>
        </div>
        <div className="kernel-stat">
          <span>Intensité sur le préfixe P</span>
          <strong>
            {cascadeOn && prefixK > 0 ? `≈ ${batchB}× plus élevée (tuile Q[${batchB}, d])` : "1× (vecteur isolé par requête)"}
          </strong>
        </div>
      </div>

      <div className="kernel-svg-wrap">
        <svg
          className="kernel-svg"
          viewBox="0 0 680 212"
          role="img"
          aria-label={`Matrice BSR pour ${batchB} requêtes, préfixe partagé ${prefixK}k et suffixe ${suffixTok} en mode ${cascadeOn ? "cascade" : "naïf"}`}
        >
          <text x="12" y="18" className="ksvg-title">
            Matrice d’attention creuse par blocs (BSR) · {batchB} requêtes ({displayedRows < batchB ? `${displayedRows} affichées` : "toutes affichées"})
          </text>

          {/* Left block: Shared Prefix */}
          <text x="192" y="38" textAnchor="middle" className="ksvg-axis-strong">
            Préfixe partagé P = {prefixK}k tokens
          </text>
          {prefixK === 0 ? (
            <rect x="64" y="46" width="256" height="128" rx="6" className="ksvg-track" strokeDasharray="4 3" />
          ) : cascadeOn ? (
            <g>
              <rect x="64" y="46" width="256" height="128" rx="6" className="ksvg-bsr-shared" />
              <text x="192" y="102" textAnchor="middle" className="ksvg-bsr-strong">
                1 bloc dense partagé (GEMM)
              </text>
              <text x="192" y="122" textAnchor="middle" className="ksvg-sub">
                KV_préfixe lu 1× pour les {batchB} requêtes
              </text>
            </g>
          ) : (
            Array.from({ length: displayedRows }, (_, r) => {
              const h = 128 / displayedRows - 3
              const y = 46 + r * (128 / displayedRows)
              return (
                <g key={r}>
                  <rect x="64" y={y} width="256" height={h} rx="4" className="ksvg-bsr-redundant" />
                  <text x="192" y={y + h / 2 + 4} textAnchor="middle" className="ksvg-sub">
                    Relecture complète P pour R{r}
                  </text>
                </g>
              )
            })
          )}

          {/* Row labels */}
          {Array.from({ length: displayedRows }, (_, r) => {
            const y = 46 + r * (128 / displayedRows) + 128 / displayedRows / 2 + 4
            return (
              <text key={r} x="54" y={y} textAnchor="end" className="ksvg-axis">
                Q{r}
              </text>
            )
          })}

          {/* Plus sign */}
          <text x="340" y="116" textAnchor="middle" className="ksvg-title">
            +
          </text>

          {/* Right block: Unique diagonal suffixes */}
          <text x="466" y="38" textAnchor="middle" className="ksvg-axis-strong">
            Suffixes uniques S = {suffixTok} tok (diagonale BSR)
          </text>
          <rect x="360" y="46" width="212" height="128" rx="6" className="ksvg-track" />
          {Array.from({ length: displayedRows }, (_, r) => {
            const cellH = 128 / displayedRows - 3
            const cellW = 212 / displayedRows - 3
            const x = 361 + r * (212 / displayedRows)
            const y = 47 + r * (128 / displayedRows)
            return (
              <g key={r}>
                <rect x={x} y={y} width={cellW} height={cellH} rx="3" fill={REQ_COLORS[r % REQ_COLORS.length]} opacity="0.85" />
                {cellW >= 28 && (
                  <text x={x + cellW / 2} y={y + cellH / 2 + 4} textAnchor="middle" className="ksvg-bar-label">
                    S{r}
                  </text>
                )}
              </g>
            )
          })}

          {/* Merge box */}
          <rect x="586" y="72" width="84" height="76" rx="8" className={cascadeOn ? "ksvg-bsr-shared" : "ksvg-track"} />
          <text x="628" y="102" textAnchor="middle" className="ksvg-axis-strong">
            {cascadeOn ? "merge_state" : "Direct"}
          </text>
          <text x="628" y="120" textAnchor="middle" className="ksvg-sub">
            {cascadeOn ? "LSE exact" : "1 passe lente"}
          </text>

          <text x="12" y="198" className="ksvg-sub">
            {prefixK === 0
              ? "Aucun préfixe partagé : seuls les blocs diagonaux S sont actifs."
              : cascadeOn
                ? `Économie : ${fmt(naiveGB - cascadeGB, 2)} Go de lectures HBM évitées à chaque token généré.`
                : `Sans cascade, le même préfixe de ${prefixK}k tokens est relu ${batchB} fois depuis la HBM.`}
          </text>
        </svg>
      </div>
    </div>
  )
}

function CudaGraphPlanRunPanel() {
  const [mode, setMode] = useState<"flashinfer" | "naive">("flashinfer")
  const [layers, setLayers] = useState(64)

  const planUs = 35 // CPU plan() once per step
  const replayUs = layers * 12 // GPU graph replay
  const recaptureMs = 4.2 // Illustrative CUDA Graph recapture cost when seqlen changes

  return (
    <div className="fi-panel">
      <p className="kernel-lab-intro">
        Visualiser le patron <strong>Inspector-Executor</strong> (Listing 1, p. 8) sur trois pas de décodage successifs
        où les longueurs de séquences grandissent (<code>1024 → 1025 → 1026</code>) : <code>plan()</code> s’exécute
        une seule fois par pas sur CPU dans un tampon fixe, permettant au même <strong>CUDA Graph</strong> de rejouer
        les <strong>{layers} couches</strong> sans recapture.
      </p>

      <div className="kernel-lab-controls">
        <div className="kernel-btn-group" role="group" aria-label="Intégration CUDA Graph">
          <button
            type="button"
            className={mode === "naive" ? "active" : ""}
            aria-pressed={mode === "naive"}
            onClick={() => setMode("naive")}
          >
            Sans séparation plan/run (graphe invalidé)
          </button>
          <button
            type="button"
            className={mode === "flashinfer" ? "active" : ""}
            aria-pressed={mode === "flashinfer"}
            onClick={() => setMode("flashinfer")}
          >
            FlashInfer plan() CPU + g.replay() GPU
          </button>
        </div>
      </div>

      <div className="kernel-sliders-row">
        <label className="kernel-slider">
          Profondeur du modèle : <strong>L = {layers} couches</strong> partageant le même plan par pas
          <input type="range" min={32} max={96} step={8} value={layers} onChange={(e) => setLayers(Number(e.target.value))} />
        </label>
      </div>

      <div className="kernel-metrics-row" aria-live="polite">
        <div className={`kernel-stat ${mode === "flashinfer" ? "good" : "bad"}`}>
          <span>Recaptures de CUDA Graph (3 pas)</span>
          <strong>{mode === "flashinfer" ? "0 recapture (tampon fixe)" : "3 recaptures / replis eager"}</strong>
        </div>
        <div className="kernel-stat">
          <span>Appels plan() CPU par token</span>
          <strong>{mode === "flashinfer" ? `1 seul (amorti sur ${layers} couches)` : "N/A (métadonnées figées)"}</strong>
        </div>
        <div className="kernel-stat">
          <span>Soumissions GPU par pas</span>
          <strong>{mode === "flashinfer" ? "1 g.replay()" : `${layers * 5} lancements séparés`}</strong>
        </div>
        <div className="kernel-stat">
          <span>Point de vigilance KServe</span>
          <strong>FLASHINFER_WORKSPACE_BASE + taille workspace</strong>
        </div>
      </div>

      <div className="kernel-svg-wrap">
        <svg
          className="kernel-svg"
          viewBox="0 0 680 185"
          role="img"
          aria-label={`Chronologie CPU et GPU sur 3 pas en mode ${mode === "flashinfer" ? "FlashInfer plan/run" : "sans plan/run"}`}
        >
          <text x="12" y="18" className="ksvg-title">
            Chronologie sur 3 pas de décodage (longueurs KV : 1024 → 1025 → 1026)
          </text>

          {/* CPU row */}
          <text x="12" y="64" className="ksvg-axis-strong">
            CPU hôte
          </text>
          <rect x="86" y="42" width="580" height="36" rx="6" className="ksvg-track" />

          {/* Workspace bridge */}
          <text x="12" y="106" className="ksvg-sub">
            Tampon GPU
          </text>

          {/* GPU row */}
          <text x="12" y="146" className="ksvg-axis-strong">
            GPU (SM)
          </text>
          <rect x="86" y="122" width="580" height="40" rx="6" className="ksvg-track" />

          {[0, 1, 2].map((step) => {
            const x0 = 94 + step * 190
            const seq = 1024 + step
            if (mode === "flashinfer") {
              return (
                <g key={step}>
                  <rect x={x0} y="47" width="66" height="26" rx="4" fill="#d97706" opacity="0.92" />
                  <text x={x0 + 33} y="64" textAnchor="middle" className="ksvg-bar-label">
                    plan({seq})
                  </text>
                  <line x1={x0 + 33} y1="73" x2={x0 + 33} y2="92" stroke="#16a34a" strokeWidth="1.6" strokeDasharray="3 2" />
                  <line x1={x0 + 33} y1="110" x2={x0 + 33} y2="122" stroke="#16a34a" strokeWidth="1.6" strokeDasharray="3 2" />
                  <rect x={x0 + 6} y="92" width="56" height="18" rx="3" className="ksvg-bsr-shared" />
                  <text x={x0 + 34} y="104" textAnchor="middle" className="ksvg-sub">
                    buf fixe
                  </text>
                  <rect x={x0 + 18} y="128" width="164" height="28" rx="4" fill="#16a34a" opacity="0.92" />
                  <text x={x0 + 100} y="146" textAnchor="middle" className="ksvg-bar-label">
                    g.replay() · {layers}× run()
                  </text>
                </g>
              )
            }
            return (
              <g key={step}>
                <rect x={x0} y="47" width="108" height="26" rx="4" fill="#dc2626" opacity="0.9" />
                <text x={x0 + 54} y="64" textAnchor="middle" className="ksvg-bar-label">
                  Recapture / Eager ({seq})
                </text>
                <rect x={x0} y="128" width="96" height="28" rx="4" className="ksvg-idle" />
                <text x={x0 + 48} y="146" textAnchor="middle" className="ksvg-idle-label">
                  trou GPU
                </text>
                <rect x={x0 + 100} y="128" width="80" height="28" rx="4" fill="#2563eb" opacity="0.88" />
                <text x={x0 + 140} y="146" textAnchor="middle" className="ksvg-bar-label">
                  {layers}× noyau
                </text>
              </g>
            )
          })}

          <text x="12" y="178" className="ksvg-sub">
            {mode === "flashinfer"
              ? `Ordres de grandeur illustratifs : plan() (~${planUs} µs CPU) met à jour le tampon fixe 1× ; g.replay() rejoue ${layers} couches (~${fmt(replayUs / 1000, 2)} ms).`
              : `Ordres de grandeur illustratifs : changer la longueur invalide le graphe (~${fmt(recaptureMs, 1)} ms) ou force ${layers * 5} appels eager.`}
          </text>
        </svg>
      </div>
    </div>
  )
}

export function FlashInferLab({ lessonId }: { lessonId: string }) {
  const initialTab: FlashInferTab =
    lessonId === "cuda-graph" ? "graph" : lessonId === "backend-attention" ? "cascade" : "plan"
  const [tab, setTab] = useState<FlashInferTab>(initialTab)

  return (
    <section className="kernel-lab flashinfer-lab" aria-label="Laboratoire visuel FlashInfer : BSR, cascade et plan/run">
      <div className="kernel-lab-tabs" role="tablist" aria-label="Mécanismes de FlashInfer">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "plan"}
          className={tab === "plan" ? "active" : ""}
          onClick={() => setTab("plan")}
        >
          1 · Équilibrage plan() sur 4 SM
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "cascade"}
          className={tab === "cascade" ? "active" : ""}
          onClick={() => setTab("cascade")}
        >
          2 · Cascade BSR (préfixe partagé)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "graph"}
          className={tab === "graph" ? "active" : ""}
          onClick={() => setTab("graph")}
        >
          3 · plan() / run() &amp; CUDA Graph
        </button>
      </div>

      {tab === "plan" && <PlanBalancePanel />}
      {tab === "cascade" && <CascadeBsrPanel />}
      {tab === "graph" && <CudaGraphPlanRunPanel />}
    </section>
  )
}
