import { useMemo, useState } from "react"
import { ArrowRight, ArrowUpRight, CheckCircle2, Cpu, ExternalLink } from "lucide-react"
import { getLesson, lessonLink } from "./library"
import { Passage } from "./reader-layout"
import { defaultExecutionModel, modelExecution } from "./content/model-execution"
import { executionLayers } from "./content/execution-layers"
import "./model-execution.css"

function modelLabel(id: string) {
  return getLesson(id)?.title ?? id.replace(/^modele-/, "").replaceAll("-", " ")
}

function Stage({ index, title, children }: { index: string; title: string; children: string }) {
  return (
    <article className="model-execution-stage">
      <div className="model-execution-stage-marker">{index}</div>
      <div>
        <h3>{title}</h3>
        <p>{children}</p>
      </div>
    </article>
  )
}

export function ModelExecutionSection({ lessonId }: { lessonId?: string }) {
  const first = lessonId && modelExecution[lessonId] ? lessonId : defaultExecutionModel
  const [selected, setSelected] = useState(first)
  const current = modelExecution[selected] ?? modelExecution[first]
  const available = useMemo(() => Object.keys(modelExecution).filter(id => getLesson(id)), [])
  if (!current) return null
  const selectedLesson = getLesson(selected)
  const related = getLesson(current.related)
  const layerMap = selectedLesson ? executionLayers(selectedLesson) : { marks: [], groups: [] }

  return (
    <div className="model-execution">
      <div className="model-execution-lede">
        <div>
          <p className="model-execution-kicker"><Cpu size={14} /> Même scénario, architecture différente</p>
          <p>
            Suivons une génération de texte, sans préfixe réutilisé ni décodage spéculatif. Chaque position ne voit que le passé et elle-même. Le prefill traite le prompt. Le moteur utilise les scores de sa dernière position pour choisir t₁. Le décodage lit ensuite t₁ et l’état conservé pour prédire t₂.
          </p>
        </div>
        <label className="model-execution-picker">
          <span>Modèle à examiner</span>
          <select value={selected} onChange={event => setSelected(event.target.value)}>
            {available.map(id => <option value={id} key={id}>{modelLabel(id)}</option>)}
          </select>
        </label>
      </div>

      <div className="model-execution-selected" aria-live="polite">
        <div>
          <span className="model-execution-label">Lecture active</span>
          <h3>{modelLabel(selected)}</h3>
          <div className="model-execution-layer-map" aria-label={`${layerMap.marks.length} couches physiques configurées, dans l’ordre de la configuration`}>
            <div className="model-execution-layer-strip" aria-hidden="true">
              {layerMap.marks.map((groupIndex, layerIndex) => (
                <span
                  className={`model-execution-layer-mark model-execution-layer-mark--${groupIndex}`}
                  key={`${layerIndex}-${groupIndex}`}
                />
              ))}
            </div>
            <p className="model-execution-layer-caption">Chaque repère représente une couche physique configurée, de gauche à droite.</p>
            <div className="model-execution-layer-legend" aria-label="Légende des groupes de couches">
              {layerMap.groups.map((group, index) => (
                <span className="model-execution-layer-legend-item" key={group.label}>
                  <i className={`model-execution-layer-mark model-execution-layer-mark--${index}`} aria-hidden="true" />
                  <span>{group.count} × {group.label}</span>
                </span>
              ))}
            </div>
            <a className="text-link model-execution-layer-link" href={`${lessonLink(selected)}?section=carte`}>
              Voir la carte complète des couches <ArrowUpRight size={14} />
            </a>
          </div>
        </div>
        <a className="text-link" href={`${lessonLink(selected)}?section=architecture`}>Voir l’architecture <ArrowUpRight size={14} /></a>
      </div>

      <div className="model-execution-question">
        <CheckCircle2 size={16} />
        <span>{current.question}</span>
      </div>

      <div className="model-execution-stages">
        <Stage index="01" title="Prefill · construire l’état">{current.prefill}</Stage>
        <div className="model-execution-connector" aria-hidden="true"><ArrowRight size={15} /></div>
        <Stage index="02" title="Decode · avancer d’un token">{current.decode}</Stage>
        <div className="model-execution-connector" aria-hidden="true"><ArrowRight size={15} /></div>
        <Stage index="03" title="Vérifier le chemin réel">{current.check}</Stage>
      </div>

      <div className="model-execution-links">
        <div className="model-execution-link-row">
          <a className="text-link" href={lessonLink(current.related)}>{related?.title ?? "Notion liée"} <ArrowRight size={14} /></a>
        </div>
        <div className="model-execution-simulator">
          <span className="model-execution-label">Simulation séparée</span>
          <p>Sur deux architectures fictives, comparer le volume des clés et valeurs (KV) quand le décodage reste sur place ou passe à un autre processus.</p>
          <a className="text-link" href="#/notion/requete-jusqu-au-gpu?section=trace">Ouvrir le scénario fictif <ExternalLink size={13} /></a>
        </div>
      </div>
      <Passage citation={current.source} />
    </div>
  )
}
