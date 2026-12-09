import { useState } from "react"
import { Choices } from "./lab-controls"
import "./harness-lab.css"

type View = "boucle" | "inversion"
type TurnId = 1 | 2 | 3 | 4
type Tier = "lower" | "frontier"

const fmtInt = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 })

interface TurnState {
  id: TurnId
  label: string
  event: string
  codex: {
    cachedTok: number
    freshTok: number
    totalTok: number
    note: string
    status: "hit" | "partial" | "compact"
  }
  freehand: {
    cachedTok: number
    freshTok: number
    totalTok: number
    note: string
    status: "hit" | "edit"
  }
}

// Illustrative 4-turn simulation built from audited static prefixes (Table 1 p. 4: Codex ~15.1K, Freehand ~0.35K)
const TURNS: TurnState[] = [
  {
    id: 1,
    label: "Tour 1 · Ouverture",
    event: "Consigne utilisateur initiale (2 000 tokens). Premier prefill à froid pour les deux harnais.",
    codex: {
      cachedTok: 0,
      freshTok: 17100,
      totalTok: 17100,
      note: "15 100 tok préfixe statique (règles + 23 outils + AGENTS.md) + 2 000 tok consigne.",
      status: "partial",
    },
    freehand: {
      cachedTok: 0,
      freshTok: 2350,
      totalTok: 2350,
      note: "350 tok prompt descriptif (~200 mots, 1 outil bash) + 2 000 tok consigne.",
      status: "hit",
    },
  },
  {
    id: 2,
    label: "Tour 2 · Changement sandbox / script",
    event: "Dans Codex, l’utilisateur change le mode d’approbation ; dans Freehand, le modèle lance un script Python via bash (timeout 90 s).",
    codex: {
      cachedTok: 17100,
      freshTok: 2100,
      totalTok: 19200,
      note: "Codex ajoute le changement en fin de fil (ne réécrit pas le bloc 3) : 100 % du tour 1 reste en cache KV.",
      status: "hit",
    },
    freehand: {
      cachedTok: 2350,
      freshTok: 1650,
      totalTok: 4000,
      note: "Préfixe stable en ajout seul : 100 % du tour 1 réutilisé, compteur affiché en pied de tour.",
      status: "hit",
    },
  },
  {
    id: 3,
    label: "Tour 3 · Grosse sortie de tests (+16K)",
    event: "Une suite de tests échoue et renvoie 16 000 tokens de trace dans la conversation.",
    codex: {
      cachedTok: 19200,
      freshTok: 16000,
      totalTok: 35200,
      note: "La trace complète reste en contexte (fenêtre encore sous le seuil de compaction auto ~90 %).",
      status: "hit",
    },
    freehand: {
      cachedTok: 4000,
      freshTok: 16000,
      totalTok: 20000,
      note: "La trace entre en contexte ; le compteur signale immédiatement le bond de 4K → 20K tokens.",
      status: "hit",
    },
  },
  {
    id: 4,
    label: "Tour 4 · Gestion du contexte",
    event: "Sous-tâche terminée : Freehand élague le gros log dans transcript.json ; Codex conserve la trace (ou compacte au seuil ~90 %).",
    codex: {
      cachedTok: 35200,
      freshTok: 1800,
      totalTok: 37000,
      note: "Sans atteindre le seuil auto (~90 %), Codex garde les 16K de logs en cache (ou appelle /responses/compact au seuil).",
      status: "compact",
    },
    freehand: {
      cachedTok: 4000,
      freshTok: 2100,
      totalTok: 6100,
      note: "Modèle édite transcript.json : invalide le cache après 4K pour ce tour, mais ramène la suite de 20K à 6,1K tokens.",
      status: "edit",
    },
  },
]

// Exact author-reported Terminal-Bench 4 scores (63 tasks, 5 rounds) from Zeng et al. Fig. 5 p. 10 & Tables 2, 7
const TB4_DATA: Record<Tier, { model: string; fpName: string; fp: number; fh: number }[]> = {
  lower: [
    { model: "DeepSeek V4.1 Flash", fpName: "DeepSeek Harness", fp: 28.9, fh: 23.8 },
    { model: "GPT-6 Sol", fpName: "Codex", fp: 34.9, fh: 29.2 },
    { model: "Claude Sonnet 5.5", fpName: "Claude Code", fp: 41.6, fh: 34.9 },
  ],
  frontier: [
    { model: "Gemini 4 Carbon", fpName: "Gemini CLI", fp: 49.5, fh: 57.1 },
    { model: "GPT-6-astra", fpName: "Codex", fp: 54.6, fh: 57.1 },
    { model: "Claude Opus 5.5", fpName: "Claude Code", fp: 54.9, fh: 61.9 },
  ],
}

export function HarnessLab() {
  const [view, setView] = useState<View>("boucle")
  const [turn, setTurn] = useState<TurnId>(1)
  const [tier, setTier] = useState<Tier>("frontier")

  const current = TURNS[turn - 1]
  const maxTok = 38000
  const tokW = (n: number) => Math.max(4, Math.round((n / maxTok) * 440))
  const codexHitPct = Math.round((current.codex.cachedTok / current.codex.totalTok) * 100)
  const fhHitPct = Math.round((current.freehand.cachedTok / current.freehand.totalTok) * 100)

  const rows = TB4_DATA[tier]

  return (
    <div className="lab-demo harness-lab">
      <div className="harness-tabs" role="tablist" aria-label="Vues du laboratoire des harnais">
        <button
          type="button"
          role="tab"
          aria-selected={view === "boucle"}
          className={view === "boucle" ? "is-active" : undefined}
          onClick={() => setView("boucle")}
        >
          1 · Boucle &amp; cache KV (Codex vs Freehand)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === "inversion"}
          className={view === "inversion" ? "is-active" : undefined}
          onClick={() => setView("inversion")}
        >
          2 · Inversion « béquille → cage » (Terminal-Bench 4)
        </button>
      </div>

      {view === "boucle" && (
        <div className="harness-panel" role="tabpanel">
          <p className="harness-intro">
            Parcours quatre tours d’un scénario illustratif construit à partir des préfixes statiques audités (Codex ≈ 15,1K,
            Freehand ≈ 0,35K · tableau 1 p. 4) pour observer la taille de fenêtre et la part relue dans le cache KV.
          </p>
          <Choices
            label="Étape de la session"
            value={turn}
            onChange={setTurn}
            options={TURNS.map(t => ({ value: t.id, label: t.label }))}
          />

          <p className="harness-event">{current.event}</p>

          <svg
            className="harness-svg"
            viewBox="0 0 680 226"
            role="img"
            aria-label={`Comparaison de contexte et cache KV au ${current.label}`}
          >
            {/* Legend */}
            <rect x="16" y="12" width="12" height="12" rx="2" className="h-hit" />
            <text x="34" y="22" className="h-sub">Tokens relus en cache KV (hit)</text>
            <rect x="242" y="12" width="12" height="12" rx="2" className="h-fresh" />
            <text x="260" y="22" className="h-sub">Tokens calculés en prefill (nouveau / invalidé)</text>

            {/* Codex row */}
            <text x="16" y="64" className="h-lbl">Codex CLI</text>
            <text x="16" y="81" className="h-sub">23 outils · sandbox OS</text>
            <rect x="172" y="48" width="444" height="36" rx="6" className="h-track" />
            {current.codex.cachedTok > 0 && (
              <rect x="174" y="50" width={tokW(current.codex.cachedTok)} height="32" rx="4" className="h-hit" />
            )}
            <rect
              x={174 + (current.codex.cachedTok > 0 ? tokW(current.codex.cachedTok) + 2 : 0)}
              y="50"
              width={tokW(current.codex.freshTok)}
              height="32"
              rx="4"
              className="h-fresh"
            />
            <text x="624" y="71" className="h-mono">{fmtInt.format(current.codex.totalTok)}</text>
            <text x="174" y="102" className="h-sub">
              Cache hit : {codexHitPct} % ({fmtInt.format(current.codex.cachedTok)} tok) · prefill : {fmtInt.format(current.codex.freshTok)} tok
            </text>

            {/* Freehand row */}
            <text x="16" y="148" className="h-lbl">Freehand</text>
            <text x="16" y="165" className="h-sub">1 outil bash · sans sandbox</text>
            <rect x="172" y="132" width="444" height="36" rx="6" className="h-track" />
            {current.freehand.cachedTok > 0 && (
              <rect x="174" y="134" width={tokW(current.freehand.cachedTok)} height="32" rx="4" className="h-hit" />
            )}
            <rect
              x={174 + (current.freehand.cachedTok > 0 ? tokW(current.freehand.cachedTok) + 2 : 0)}
              y="134"
              width={tokW(current.freehand.freshTok)}
              height="32"
              rx="4"
              className={current.freehand.status === "edit" ? "h-edit" : "h-fresh"}
            />
            <text x="624" y="155" className="h-mono">{fmtInt.format(current.freehand.totalTok)}</text>
            <text x="174" y="186" className="h-sub">
              Cache hit : {fhHitPct} % ({fmtInt.format(current.freehand.cachedTok)} tok) · prefill : {fmtInt.format(current.freehand.freshTok)} tok
            </text>

            {/* Axis note */}
            <text x="174" y="212" className="h-sub">Échelle commune : 0 à 38 000 tokens de contexte actif</text>
          </svg>

          <div className="harness-cards">
            <div>
              <strong>Codex au tour {turn}</strong>
              <p>{current.codex.note}</p>
            </div>
            <div>
              <strong>Freehand au tour {turn}</strong>
              <p>{current.freehand.note}</p>
            </div>
          </div>
        </div>
      )}

      {view === "inversion" && (
        <div className="harness-panel" role="tabpanel">
          <p className="harness-intro">
            Résultats publiés par Zeng et al. (arXiv:2612.02442v1, figure 5 p. 10, tableaux 2 et 7) sur les{" "}
            <b>63 tâches de Terminal-Bench 4</b> (moyenne sur 5 essais). Bascule entre modèles intermédiaires et
            modèles frontières pour observer l’inversion.
          </p>
          <Choices
            label="Niveau de modèle évalué"
            value={tier}
            onChange={setTier}
            options={[
              { value: "lower", label: "Modèles intermédiaires (béquille)" },
              { value: "frontier", label: "Modèles frontières (cage)" },
            ]}
          />

          <svg
            className="harness-svg"
            viewBox="0 0 680 232"
            role="img"
            aria-label={tier === "lower" ? "Scores Terminal-Bench 4 modèles intermédiaires" : "Scores Terminal-Bench 4 modèles frontières"}
          >
            <rect x="16" y="12" width="12" height="12" rx="2" className="h-fp" />
            <text x="34" y="22" className="h-sub">Harnais éditeur (DeepSeek / Codex / Claude Code / Gemini CLI)</text>
            <rect x="420" y="12" width="12" height="12" rx="2" className="h-hit" />
            <text x="438" y="22" className="h-sub">Freehand</text>

            {rows.map((r, i) => {
              const y = 46 + i * 58
              const scale = (v: number) => Math.round((v / 70) * 360)
              const delta = r.fh - r.fp
              return (
                <g key={r.model}>
                  <text x="16" y={y + 15} className="h-lbl">{r.model}</text>
                  <text x="16" y={y + 32} className="h-sub">vs {r.fpName}</text>

                  <rect x="186" y={y} width={scale(r.fp)} height="18" rx="3" className="h-fp" />
                  <text x={192 + scale(r.fp)} y={y + 13} className="h-mono">{r.fp.toFixed(1).replace(".", ",")} %</text>

                  <rect x="186" y={y + 22} width={scale(r.fh)} height="18" rx="3" className="h-hit" />
                  <text x={192 + scale(r.fh)} y={y + 35} className="h-mono">{r.fh.toFixed(1).replace(".", ",")} %</text>

                  <text
                    x="662"
                    y={y + 24}
                    textAnchor="end"
                    className={delta >= 0 ? "h-delta-pos" : "h-delta-neg"}
                  >
                    {delta >= 0 ? "+" : "−"}{Math.abs(delta).toFixed(1).replace(".", ",")} pts
                  </text>
                </g>
              )
            })}
          </svg>

          <p className="lab-note" role="status">
            {tier === "lower"
              ? "Sur les trois modèles intermédiaires (dont DeepSeek V4.1 Flash présent dans l’atlas), le harnais éditeur devance Freehand de 5,1 à 6,7 points."
              : "Sur les trois modèles frontières, le même protocole s’inverse complètement : Freehand devance chaque harnais éditeur de 2,5 à 7,6 points."}
          </p>
        </div>
      )}

      <p className="lab-caption">
        Scénario de la vue 1 construit à visée pédagogique à partir des mécanismes documentés par OpenAI et Zeng et al. ;
        scores de la vue 2 rapportés par les auteurs (non reproduits localement).{" "}
        <a href="#/notion/harnais-codex">Codex</a> ·{" "}
        <a href="#/notion/harnais-freehand">Freehand</a> ·{" "}
        <a href="#/article/article-freehand?section=figure">Dossier Freehand</a>.
      </p>
    </div>
  )
}
