import { useState } from "react"
import { Choices } from "./lab-controls"
import "./lora-lab.css"

type Tab = "geometrie" | "vram" | "service"
type ScaleMode = "lora" | "rslora"
type ModelScale = 7 | 30 | 70
type TargetSet = "qv" | "all"
type ServingMode = "merged" | "sgmv"

const fmt = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 })
const fmtInt = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 })

const RANKS = [1, 4, 8, 16, 64, 128] as const

// Dimension presets (illustrative dense GQA + SwiGLU Transformer geometries)
const MODEL_SPECS: Record<ModelScale, { label: string; paramsB: number; d: number; kvDim: number; ffnDim: number; layers: number }> = {
  7: { label: "7B", paramsB: 7, d: 4096, kvDim: 1024, ffnDim: 14336, layers: 32 },
  30: { label: "30B", paramsB: 30, d: 6144, kvDim: 1024, ffnDim: 20480, layers: 48 },
  70: { label: "70B", paramsB: 70, d: 8192, kvDim: 1024, ffnDim: 28672, layers: 80 },
}

/** Exact LoRA adapter parameter count (in billions) from declared Transformer geometry. */
function loraAdapterParamsB(spec: (typeof MODEL_SPECS)[ModelScale], targets: TargetSet, rank: number): number {
  const perLayer =
    targets === "qv"
      ? rank * (spec.d + spec.d) + rank * (spec.d + spec.kvDim) // Q (d×d) + V (kvDim×d)
      : rank * (9 * spec.d + 2 * spec.kvDim + 3 * spec.ffnDim) // Q,K,V,O + gate,up,down
  return (spec.layers * perLayer) / 1e9
}

export function LoRALab() {
  const [tab, setTab] = useState<Tab>("geometrie")
  // Tab 1 state
  const [rank, setRank] = useState<number>(8)
  const [scaleMode, setScaleMode] = useState<ScaleMode>("lora")
  const [step, setStep] = useState<1 | 2>(1)
  // Tab 2 state
  const [modelScale, setModelScale] = useState<ModelScale>(70)
  const [targets, setTargets] = useState<TargetSet>("all")
  // Tab 3 state
  const [servingMode, setServingMode] = useState<ServingMode>("sgmv")

  const d = 4096
  const alpha = 16
  const baseParams = d * d
  const loraParams = 2 * rank * d
  const ratioPct = (loraParams / baseParams) * 100
  const gamma = scaleMode === "lora" ? alpha / rank : alpha / Math.sqrt(rank)
  const bottleneckPx = Math.max(10, Math.min(72, Math.round(8 + Math.log2(rank + 1) * 9)))

  // Tab 2: analytical memory estimates (GB, 1 GB = 1e9 bytes; activations illustrative with checkpointing)
  const spec = MODEL_SPECS[modelScale]
  const P = spec.paramsB
  const loraP = loraAdapterParamsB(spec, targets, rank)
  // Full FT BF16 + FP32 master + AdamW FP32 (2+4+2+8 = 16 B/param, or ~12-16 B/param; using 16 B/param standard mixed precision)
  const ftWeights = P * 2
  const ftOptGrad = P * 14 // 4B FP32 master + 2B grad + 8B AdamW m,v
  const actGb = modelScale === 7 ? 5 : modelScale === 30 ? 11 : 18

  const loraWeights = P * 2
  const loraAdaptOpt = loraP * 16

  // QLoRA NF4 (0.5 B/param + ~0.127 bit/param DQ ≈ 0.516 B/param) + BF16 adapters + FP32 AdamW for adapters
  const qloraWeights = P * 0.516
  const qloraAdaptOpt = loraP * 16

  const maxVram = Math.max(ftWeights + ftOptGrad + actGb, 120)
  const barW = (gb: number) => Math.max(3, (gb / maxVram) * 390)

  return (
    <div className="lab-demo lora-lab">
      <div className="lora-lab-tabs" role="tablist" aria-label="Vues du laboratoire LoRA">
        {([
          ["geometrie", "1 · Rang, échelle & gradients"],
          ["vram", "2 · Mémoire VRAM (FT / LoRA / QLoRA)"],
          ["service", "3 · Service multi-LoRA (SGMV)"],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "is-active" : undefined}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "geometrie" && (
        <div className="lora-panel" role="tabpanel">
          <p className="lora-intro">
            Une projection carrée <b>4 096 × 4 096</b> compte <b>16 777 216</b> poids gelés dans <code>W₀</code>.
            Fais varier le rang <code>r</code>, l’échelle (<code>α/r</code> vs <code>rsLoRA α/√r</code>) et le pas
            d’entraînement pour voir la géométrie du goulot et le chemin des gradients.
          </p>
          <div className="lora-controls-row">
            <Choices
              label="Rang r"
              value={rank}
              onChange={setRank}
              options={RANKS.map(r => ({ value: r, label: "r = " + r }))}
            />
            <Choices
              label="Échelle (α = 16)"
              value={scaleMode}
              onChange={setScaleMode}
              options={[
                { value: "lora", label: "LoRA (α / r)" },
                { value: "rslora", label: "rsLoRA (α / √r)" },
              ]}
            />
            <Choices
              label="Rétropropagation"
              value={step}
              onChange={setStep}
              options={[
                { value: 1, label: "Pas 1 (B = 0)" },
                { value: 2, label: "Pas 2 (B ≠ 0)" },
              ]}
            />
          </div>

          <svg
            className="lora-svg"
            viewBox="0 0 680 258"
            role="img"
            aria-label={`Schéma LoRA rang ${rank}, échelle ${scaleMode === "lora" ? "alpha sur r" : "alpha sur racine de r"}, pas ${step}`}
          >
            {/* Input x */}
            <rect x="16" y="96" width="76" height="58" rx="8" className="l-box" />
            <text x="54" y="121" textAnchor="middle" className="l-lbl">Entrée x</text>
            <text x="54" y="140" textAnchor="middle" className="l-mono">[4096]</text>

            {/* Wires */}
            <path d="M92 114 H126 V64 H164" className="l-wire" />
            <path d="M92 136 H126 V186 H164" className="l-wire-teal" />

            {/* Frozen W0 */}
            <rect x="166" y="24" width="232" height="80" rx="9" className="l-frozen" />
            <text x="282" y="52" textAnchor="middle" className="l-lbl">Base gelée W₀ · [4096 × 4096]</text>
            <text x="282" y="73" textAnchor="middle" className="l-mono">16 777 216 poids (figés)</text>
            <text x="282" y="92" textAnchor="middle" className="l-sub">
              ∇_W₀ = ignoré · mais ∇ₓL traverse W₀ᵀ
            </text>
            <path d="M398 64 H494 V104" className="l-wire" />

            {/* Factor A */}
            <rect x="166" y={186 - bottleneckPx / 2} width="96" height={bottleneckPx} rx="6" className={step === 1 ? "l-amber" : "l-teal"} />
            <text x="214" y="142" textAnchor="middle" className="l-lbl-teal">A · [{rank} × 4096]</text>
            <text x="214" y="236" textAnchor="middle" className="l-sub">
              {step === 1 ? "Pas 1 : ∇_A = 0 (car Bᵀ = 0)" : "Pas 2 : ∇_A ≠ 0 (B a bougé)"}
            </text>

            {/* Bottleneck indicator */}
            <path d="M262 186 H302" className="l-wire-teal" />
            <rect x="304" y="168" width="54" height="36" rx="18" className="l-pill-teal" />
            <text x="331" y="191" textAnchor="middle" className="l-pill-txt">ℝ^{rank}</text>
            <path d="M358 186 H396" className="l-wire-teal" />

            {/* Factor B */}
            <rect x="398" y={186 - bottleneckPx / 2} width="96" height={bottleneckPx} rx="6" className="l-teal" />
            <text x="446" y="142" textAnchor="middle" className="l-lbl-teal">B · [4096 × {rank}]</text>
            <text x="446" y="236" textAnchor="middle" className="l-sub">
              {step === 1 ? "Pas 1 : ∇_B ≠ 0 (Ax ≠ 0)" : "Pas 2 : ∇_B ≠ 0 · γ = " + fmt.format(gamma)}
            </text>

            <path d="M494 186 H520 V142" className="l-wire-teal" />
            <circle cx="520" cy="124" r="16" className="l-sum" />
            <text x="520" y="130" textAnchor="middle" className="l-sum-txt">+</text>
            <path d="M536 124 H568" className="l-wire" />

            {/* Output */}
            <rect x="570" y="92" width="94" height="64" rx="8" className="l-out" />
            <text x="617" y="117" textAnchor="middle" className="l-lbl">Sortie h</text>
            <text x="617" y="138" textAnchor="middle" className="l-mono">γ = {fmt.format(gamma)}</text>
          </svg>

          <div className="lora-metrics">
            <div><span>Paramètres entraînables (A + B)</span><strong>{fmtInt.format(loraParams)}</strong></div>
            <div><span>Fraction de W₀</span><strong>{fmt.format(ratioPct)} %</strong></div>
            <div><span>Multiplicateur effectif γ</span><strong>{fmt.format(gamma)}</strong></div>
            <div><span>Gradient sur A au pas {step}</span><strong>{step === 1 ? "Nul (B = 0)" : "Actif (Bᵀ ≠ 0)"}</strong></div>
          </div>
          <p className="lab-note" role="status">
            Au rang <b>r = {rank}</b>, l’adaptateur entraîne <b>{fmtInt.format(loraParams)}</b> coefficients
            ({fmt.format(ratioPct)} % de W₀). Avec <b>{scaleMode === "lora" ? "α/r" : "rsLoRA α/√r"}</b> (α = 16),
            le multiplicateur vaut <b>{fmt.format(gamma)}</b>
            {rank >= 64 && scaleMode === "lora"
              ? " : ce facteur faible atténue la norme des gradients aux grands rangs (Kalajdzievski, 2023)."
              : "."}
          </p>
        </div>
      )}

      {tab === "vram" && (
        <div className="lora-panel" role="tabpanel">
          <p className="lora-intro">
            Estimation analytique (en Go décimaux, hors cache KV) de l’empreinte GPU en entraînement pour un modèle
            dense avec <b>gradient checkpointing</b> : comparer <b>Full FT (BF16 + AdamW FP32)</b>,{" "}
            <b>LoRA (W₀ BF16)</b> et <b>QLoRA (W₀ NF4 + double quantification)</b>.
          </p>
          <div className="lora-controls-row">
            <Choices
              label="Taille du modèle"
              value={modelScale}
              onChange={setModelScale}
              options={[
                { value: 7, label: "7B" },
                { value: 30, label: "30B" },
                { value: 70, label: "70B" },
              ]}
            />
            <Choices
              label="Projections ciblées"
              value={targets}
              onChange={setTargets}
              options={[
                { value: "qv", label: "Attention Q + V" },
                { value: "all", label: "Toutes linéaires (Q/K/V/O + MLP)" },
              ]}
            />
            <Choices
              label="Rang r"
              value={rank}
              onChange={setRank}
              options={RANKS.map(r => ({ value: r, label: "r = " + r }))}
            />
          </div>

          <svg className="lora-svg" viewBox="0 0 680 232" role="img" aria-label={`Comparaison VRAM pour modèle ${modelScale}B`}>
            {/* Legend */}
            <rect x="16" y="10" width="12" height="12" rx="2" className="l-bar-base" />
            <text x="34" y="20" className="l-sub">Poids W₀</text>
            <rect x="112" y="10" width="12" height="12" rx="2" className="l-bar-opt" />
            <text x="130" y="20" className="l-sub">Gradients + AdamW FP32</text>
            <rect x="296" y="10" width="12" height="12" rx="2" className="l-bar-lora" />
            <text x="314" y="20" className="l-sub">Adaptateurs A, B + états</text>
            <rect x="478" y="10" width="12" height="12" rx="2" className="l-bar-act" />
            <text x="496" y="20" className="l-sub">Activations (ckpt)</text>

            {[
              {
                name: "Full FT (BF16)",
                sub: "16 octets/param + act.",
                segs: [
                  { w: barW(ftWeights), cls: "l-bar-base" },
                  { w: barW(ftOptGrad), cls: "l-bar-opt" },
                  { w: barW(actGb), cls: "l-bar-act" },
                ],
                total: ftWeights + ftOptGrad + actGb,
                y: 48,
              },
              {
                name: "LoRA (W₀ BF16)",
                sub: `${fmt.format(loraP * 1000)} M entraînés`,
                segs: [
                  { w: barW(loraWeights), cls: "l-bar-base" },
                  { w: barW(loraAdaptOpt), cls: "l-bar-lora" },
                  { w: barW(actGb), cls: "l-bar-act" },
                ],
                total: loraWeights + loraAdaptOpt + actGb,
                y: 108,
              },
              {
                name: "QLoRA (NF4 + DQ)",
                sub: `W₀ ≈ ${fmt.format(qloraWeights)} Go en 4 bits`,
                segs: [
                  { w: barW(qloraWeights), cls: "l-bar-base" },
                  { w: barW(qloraAdaptOpt), cls: "l-bar-lora" },
                  { w: barW(actGb), cls: "l-bar-act" },
                ],
                total: qloraWeights + qloraAdaptOpt + actGb,
                y: 168,
              },
            ].map(row => {
              let x = 166
              return (
                <g key={row.name}>
                  <text x="16" y={row.y + 15} className="l-lbl">{row.name}</text>
                  <text x="16" y={row.y + 32} className="l-sub">{row.sub}</text>
                  {row.segs.map((seg, i) => {
                    const rx = x
                    x += seg.w + 2
                    return <rect key={i} x={rx} y={row.y + 2} width={seg.w} height="32" rx="4" className={seg.cls} />
                  })}
                  <text x={x + 6} y={row.y + 23} className="l-mono">≈ {fmt.format(row.total)} Go</text>
                </g>
              )
            })}
          </svg>

          <p className="lab-note" role="status">
            Sur un modèle dense <b>{spec.label}</b> (L = {spec.layers}, d = {fmtInt.format(spec.d)}, d_kv = {fmtInt.format(spec.kvDim)}, d_ff = {fmtInt.format(spec.ffnDim)},{" "}
            {targets === "qv" ? "Q + V" : "Q/K/V/O + SwiGLU"}, r = {rank}), l’adaptateur compte <b>{fmt.format(loraP * 1000)} M</b> paramètres
            ({fmt.format((loraP / P) * 100)} % de W₀). LoRA supprime presque tous les états d’optimiseur FP32, mais les poids gelés <code>W₀</code> pèsent encore{" "}
            <b>{fmt.format(loraWeights)} Go</b> en BF16. QLoRA les compresse à <b>≈ {fmt.format(qloraWeights)} Go</b> en NF4 + double quantification (~4,13 bits/paramètre),
            tandis que les <b>activations</b> (≈ {actGb} Go ici) restent présentes dans les trois modes.
          </p>
        </div>
      )}

      {tab === "service" && (
        <div className="lora-panel" role="tabpanel">
          <p className="lora-intro">
            À l’inférence dans <b>vLLM</b> ou <b>SGLang</b> derrière <b>KServe</b>, fusionner un adaptateur élimine
            le surcoût LoRA mais interdit de mélanger plusieurs adaptateurs sur la même matrice. Bascule entre fusion
            statique et exécution <b>SGMV</b> (Punica / S-LoRA).
          </p>
          <div className="lora-controls-row">
            <Choices
              label="Mode d’exécution"
              value={servingMode}
              onChange={setServingMode}
              options={[
                { value: "merged", label: "Fusion statique W′ (1 adaptateur)" },
                { value: "sgmv", label: "Multi-LoRA SGMV (lot hétérogène)" },
              ]}
            />
          </div>

          <svg className="lora-svg" viewBox="0 0 680 230" role="img" aria-label={servingMode === "merged" ? "Fusion statique d’un adaptateur" : "Exécution multi-LoRA SGMV"}>
            {[
              { label: "Req A · SQL (r=8)", y: 28, cls: "l-teal" },
              { label: servingMode === "merged" ? "Req B · SQL (r=8)" : "Req B · Code (r=16)", y: 84, cls: servingMode === "merged" ? "l-teal" : "l-amber" },
              { label: servingMode === "merged" ? "Req C · SQL (r=8)" : "Req C · Base (r=0)", y: 140, cls: servingMode === "merged" ? "l-teal" : "l-frozen" },
            ].map(r => (
              <g key={r.label}>
                <rect x="16" y={r.y} width="144" height="40" rx="7" className={r.cls} />
                <text x="88" y={r.y + 25} textAnchor="middle" className="l-lbl">{r.label}</text>
              </g>
            ))}

            {servingMode === "merged" ? (
              <>
                <path d="M160 48 H196 V104 H232 M160 104 H232 M160 160 H196 V104" className="l-wire" />
                <rect x="234" y="42" width="260" height="124" rx="10" className="l-out" />
                <text x="364" y="84" textAnchor="middle" className="l-lbl">1 GEMM dense fusionnée</text>
                <text x="364" y="109" textAnchor="middle" className="l-mono">H = X · (W₀ + γ B_SQL A_SQL)</text>
                <text x="364" y="138" textAnchor="middle" className="l-sub">0 noyau SGMV · 1 copie complète par adaptateur</text>
                <path d="M494 104 H546" className="l-wire" />
                <rect x="548" y="68" width="116" height="72" rx="8" className="l-box" />
                <text x="606" y="100" textAnchor="middle" className="l-lbl">Sorties lot</text>
                <text x="606" y="122" textAnchor="middle" className="l-sub">1 seule tâche</text>
              </>
            ) : (
              <>
                <path d="M160 76 H192 V56 H222" className="l-wire" />
                <path d="M160 128 H192 V146 H222" className="l-wire-teal" />
                <rect x="224" y="24" width="272" height="58" rx="8" className="l-frozen" />
                <text x="360" y="48" textAnchor="middle" className="l-lbl">GEMM partagée W₀ (A, B et C ensemble)</text>
                <text x="360" y="68" textAnchor="middle" className="l-mono">1 seule copie du backbone en HBM</text>

                <rect x="224" y="104" width="128" height="70" rx="8" className="l-out" />
                <text x="288" y="128" textAnchor="middle" className="l-lbl">SGMV-shrink</text>
                <text x="288" y="148" textAnchor="middle" className="l-mono">xᵢ · A_id(i)</text>
                <text x="288" y="164" textAnchor="middle" className="l-sub">SQL r=8 · Code r=16</text>

                <path d="M352 139 H368" className="l-wire-teal" />

                <rect x="370" y="104" width="126" height="70" rx="8" className="l-out" />
                <text x="433" y="128" textAnchor="middle" className="l-lbl">SGMV-expand</text>
                <text x="433" y="148" textAnchor="middle" className="l-mono">vᵢ · B_id(i)</text>
                <text x="433" y="164" textAnchor="middle" className="l-sub">C (Base) ignorée</text>

                <rect x="224" y="188" width="272" height="28" rx="6" className="l-teal" />
                <text x="360" y="206" textAnchor="middle" className="l-sub">Unified Paging : blocs KV + pages A, B (rang R = R pages)</text>

                <path d="M496 53 H538 V84 M496 139 H538 V116" className="l-wire" />
                <circle cx="538" cy="100" r="15" className="l-sum" />
                <text x="538" y="106" textAnchor="middle" className="l-sum-txt">+</text>
                <path d="M553 100 H576" className="l-wire" />
                <rect x="578" y="66" width="86" height="68" rx="8" className="l-box" />
                <text x="621" y="96" textAnchor="middle" className="l-lbl">H_lot</text>
                <text x="621" y="116" textAnchor="middle" className="l-sub">3 profils</text>
              </>
            )}
          </svg>

          <p className="lab-note" role="status">
            {servingMode === "merged"
              ? "La fusion statique donne la latence la plus basse pour un adaptateur unique, mais interdit de regrouper dans un même lot des requêtes ciblant des adaptateurs différents."
              : "Le mode SGMV (vLLM --enable-lora, SGLang --lora-backend triton|csgmv) sert plusieurs adaptateurs sur un seul backbone W₀ ; le surcoût dépend du nombre d’adaptateurs actifs et de leurs rangs."}
          </p>
        </div>
      )}

      <p className="lab-caption">
        Les dimensions VRAM sont des estimations analytiques destinées à isoler les ordres de grandeur ; les mesures réelles
        dépendent du moteur, de la longueur de séquence et de la taille de lot.{" "}
        <a href="#/notion/qlora-variantes">QLoRA, rsLoRA, DoRA et LoRA+</a> ·{" "}
        <a href="#/notion/multi-lora-service">Service multi-LoRA</a> ·{" "}
        <a href="#/article/lecture-lora?section=figure">Dossier LoRA</a>.
      </p>
    </div>
  )
}
