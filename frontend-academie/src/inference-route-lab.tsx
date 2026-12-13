import { Fragment, useState } from "react"
import "./inference-route-lab.css"

type Target = "cpu" | "cuda" | "trt" | "native" | "intel-cpu" | "intel-gpu" | "intel-npu"
type NodeOwner = { node: string; owner: string; value: string }
type NodeId = "MatMul" | "Add" | "Relu"

const targetCopy: Record<Target, { name: string; detail: string; owner: string }> = {
  cpu: {
    name: "CPU · référence",
    detail: "Le fournisseur CPU exécute toutes les opérations. Cette sortie sert de référence numérique.",
    owner: "ORT · CPU",
  },
  cuda: {
    name: "CUDA EP",
    detail: "CUDAExecutionProvider reçoit les nœuds pris en charge dans ONNX Runtime.",
    owner: "CUDA · GPU",
  },
  trt: {
    name: "TensorRT EP",
    detail: "TensorRT reçoit la région compatible. CUDA est enregistré après lui pour le repli.",
    owner: "TensorRT · GPU",
  },
  native: {
    name: "TensorRT natif",
    detail: "Le runtime NVIDIA charge un plan compilé. Le plan refuse les formes hors de son profil.",
    owner: "TensorRT · GPU",
  },
  "intel-cpu": {
    name: "Intel · CPU",
    detail:
      "OpenVINO cible explicitement CPU. Le fournisseur ORT et le placement interne OpenVINO restent deux niveaux distincts.",
    owner: "OpenVINO · CPU",
  },
  "intel-gpu": {
    name: "Intel · GPU",
    detail:
      "OpenVINO cible explicitement GPU. ORT peut attribuer une région non couverte au fournisseur CPU.",
    owner: "OpenVINO · GPU",
  },
  "intel-npu": {
    name: "Intel · NPU",
    detail:
      "Le placement suppose un NPU Intel avec pilote compatible et une forme acceptée. Une dimension dynamique peut devoir être bornée ou fixée à la compilation.",
    owner: "OpenVINO · NPU",
  },
}

function ownership(target: Target, mixedCpu: boolean): NodeOwner[] {
  const all = targetCopy[target].owner
  if (target === "trt" && mixedCpu)
    return [
      { node: "MatMul", owner: "TensorRT · GPU", value: "[3, 3]" },
      { node: "Add", owner: "ORT · CPU", value: "[-1, 4]" },
      { node: "Relu", owner: "TensorRT · GPU", value: "[0, 4]" },
    ]
  return [
    { node: "MatMul", owner: all, value: "[3, 3]" },
    { node: "Add", owner: all, value: "[-1, 4]" },
    { node: "Relu", owner: all, value: "[0, 4]" },
  ]
}

function Graph({ target, batch, mixedCpu, selectedNode, onSelect }: { target: Target; batch: number; mixedCpu: boolean; selectedNode: NodeId; onSelect: (node: NodeId) => void }) {
  const rows = ownership(target, mixedCpu)
  return (
    <div
      className="inference-lab-graph"
      role="group"
      aria-label={`Placement des opérations sur ${targetCopy[target].name}`}
    >
      <div className="inference-lab-input">
        <span>entrée X</span>
        <strong>{batch}×2</strong>
        <small>ligne exemple [2, −1]</small>
      </div>
      <div className="inference-lab-arrow" aria-hidden="true">
        →
      </div>
      {rows.map((row, i) => (
        <Fragment key={row.node}>
          {i > 0 && rows[i - 1].owner !== row.owner && (
            <span className="inference-transfer" aria-label="Transfert du tenseur">
              ⇄
            </span>
          )}
          <button className={`inference-lab-node${selectedNode === row.node ? " is-selected" : ""}`} type="button" aria-pressed={selectedNode === row.node} onClick={() => onSelect(row.node as NodeId)}>
            <strong>{row.node}</strong>
            <small>{row.owner}</small>
            <output>{row.value}</output>
          </button>
        </Fragment>
      ))}
      <div className="inference-lab-arrow" aria-hidden="true">
        →
      </div>
      <div className="inference-lab-output">
        <span>sortie Y</span>
        <strong>{batch}×2</strong>
        <small>ligne exemple [0, 4]</small>
      </div>
    </div>
  )
}

const operandCopy: Record<NodeId, { title: string; formula: string; detail: string; operands: string[] }> = {
  MatMul: {
    title: "MatMul · une ligne du lot",
    formula: "[2, −1] × [[1, 2], [−1, 1]]",
    detail: "Chaque sortie réutilise la même ligne d’entrée avec une colonne de W.",
    operands: ["2 × 1 + (−1) × (−1) = 3", "2 × 2 + (−1) × 1 = 3"],
  },
  Add: {
    title: "Add · le biais agit composante par composante",
    formula: "[3, 3] + [−4, 1]",
    detail: "Le biais est broadcasté sur chaque ligne du lot, sans mélange entre les lignes.",
    operands: ["3 + (−4) = −1", "3 + 1 = 4"],
  },
  Relu: {
    title: "Relu · écrêter les valeurs négatives",
    formula: "max(0, [−1, 4])",
    detail: "Chaque composante est lue seule. La valeur négative devient zéro, la valeur positive reste 4.",
    operands: ["max(0, −1) = 0", "max(0, 4) = 4"],
  },
}

function OperandInspector({ node, owner }: { node: NodeId; owner: string }) {
  const copy = operandCopy[node]
  return (
    <div className="inference-operand-inspector" aria-live="polite">
      <div className="inference-operand-title"><span>Opération sélectionnée · {owner}</span><strong>{copy.title}</strong></div>
      <code>{copy.formula}</code>
      <p>{copy.detail}</p>
      <div className="inference-operand-values">
        {copy.operands.map((operand, index) => <div key={index}><span>sortie {index + 1}</span><strong>{operand}</strong></div>)}
      </div>
    </div>
  )
}

function ProfileRuler({ batch, visible }: { batch: number; visible: boolean }) {
  const percentage = Math.max(0, Math.min(100, (batch - 1) / 8 * 100))
  return (
    <div className="inference-profile-ruler" aria-label="Profil de formes TensorRT">
      <div className="inference-profile-track"><i style={{ left: "0%", width: "87.5%" }} /><b style={{ left: `${percentage}%` }} /></div>
      <div className="inference-profile-ticks" aria-hidden="true"><span style={{ left: "0%" }}>MIN · B=1</span><span style={{ left: "37.5%" }}>OPT · B=4</span><span style={{ left: "87.5%" }}>MAX · B=8</span><span style={{ left: "100%" }}>B=9</span></div>
      <div className="sr-only">Profil autorisé de B=1 à B=8, optimisé autour de B=4. Le lot demandé est B={batch}.</div>
      <p>{visible ? `B = ${batch} est dans le profil [1, 8].` : `B = ${batch} dépasse la borne max 8.`}</p>
    </div>
  )
}

export function InferenceRouteLab({ lessonId }: { lessonId: string }) {
  const [target, setTarget] = useState<Target>(
    lessonId === "onnx-intel" ? "intel-cpu" : lessonId === "tensorrt-cuda" ? "trt" : "cuda",
  )
  const [batch, setBatch] = useState(4)
  const [mixedCpu, setMixedCpu] = useState(false)
  const [selectedNode, setSelectedNode] = useState<NodeId>("MatMul")
  const copy = targetCopy[target]
  const isTensorRtPath = target === "native" || target === "trt"
  const profile = batch === 1 ? "MIN" : batch === 4 ? "OPT" : batch === 8 ? "MAX" : "HORS PROFIL"
  const outsideProfile = isTensorRtPath && batch > 8
  const crossingCount = !outsideProfile && target === "trt" && mixedCpu ? 2 : 0
  const crossingBytes = crossingCount * batch * 2 * 4
  const selectedOwner = ownership(target, mixedCpu).find(row => row.node === selectedNode)?.owner ?? targetCopy[target].owner
  return (
    <section className="inference-route-lab" aria-labelledby="inference-route-title">
      <div className="inference-lab-heading">
        <h3 id="inference-route-title">Où sont calculées les trois opérations ?</h3>
        <p>
          Ce schéma simule le placement. Le calcul de référence est MatMul → Add → Relu. Avec X = [2, −1], W = [[1, 2], [−1, 1]] et b = [−4,
          1], les intermédiaires sont [3, 3] → [−1, 4] → [0, 4].
        </p>
      </div>
      <div className="inference-lab-tabs" role="group" aria-label="Chemin matériel">
        {(Object.keys(targetCopy) as Target[]).map((key) => (
          <button key={key} type="button" aria-pressed={target === key} onClick={() => setTarget(key)}>
            {targetCopy[key].name}
          </button>
        ))}
      </div>
      {outsideProfile ? (
        <p role="status" className="inference-lab-blocked">
          <strong>Lot de 9 lignes hors profil.</strong> Le plan de cet exemple accepte au plus 8 lignes.{" "}
          {target === "native"
            ? "L’appel ne produit aucune sortie avec ce plan."
            : "Cette région TensorRT n’a pas de profil couvrant la forme demandée. Selon sa configuration, l’EP peut construire ou réutiliser un autre moteur. Cette simulation ne le fait pas automatiquement."}
        </p>
      ) : (
        <Graph target={target} batch={batch} mixedCpu={mixedCpu} selectedNode={selectedNode} onSelect={setSelectedNode} />
      )}
      {!outsideProfile && <OperandInspector node={selectedNode} owner={selectedOwner} />}
      {!outsideProfile && (
        <div className="inference-lab-scroll-cue">Faire défiler le graphe pour suivre la sortie →</div>
      )}
      <div className="inference-lab-legend" aria-label="Légende des placements">
        <span>
          <i className="legend-compute" /> calcul
        </span>
        <span><i className="legend-transfer" /> frontière de mémoire</span>
        <span>valeurs affichées par ligne, B×2</span>
      </div>
      <div className="inference-lab-facts">
        <div>
          <span>Chemin demandé</span>
          <strong>{copy.owner}</strong>
          <p>{copy.detail}</p>
        </div>
        <div>
          <span>Taille du lot B</span>
          <div className="inference-lab-segment">
            {[1, 4, 8, 9].map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={batch === value}
                onClick={() => setBatch(value)}
              >
                {value}
              </button>
            ))}
          </div>
          <strong>
            B = {batch}
            {isTensorRtPath ? ` · ${profile}` : ""}
          </strong>
          <p>
            Chaque tenseur intermédiaire a la forme B×2.{" "}
            {isTensorRtPath
              ? "Le plan TensorRT natif et la région TensorRT EP utilisent la plage [1, 8]."
              : "B représente le nombre de lignes traitées ensemble."}
          </p>
          {isTensorRtPath && <ProfileRuler batch={batch} visible={!outsideProfile} />}
        </div>
        <div>
          <span>Frontières intermédiaires</span>
          <label className="inference-lab-check">
            <input
              type="checkbox"
              checked={target === "trt" && mixedCpu}
              onChange={(event) => setMixedCpu(event.target.checked)}
              disabled={target !== "trt" || outsideProfile}
            />{" "}
            Placer Add sur CPU pour l’hypothèse
          </label>
          <strong>
            {outsideProfile
              ? "Aucune exécution avec ce profil"
              : `${crossingCount} × ${batch} × 2 × 4 = ${crossingBytes} octets`}
          </strong>
          <p>
            {outsideProfile
              ? "Sélectionner un lot compris entre les bornes pour examiner les transferts."
              : crossingCount
                ? "Chaque ligne contient deux valeurs FP32 de 4 octets. On compte un aller GPU → CPU après MatMul et un retour CPU → GPU après Add. Les copies d’entrée et de sortie sont exclues."
                : "Aucun transfert entre ces trois opérateurs dans ce scénario. Les entrées et sorties peuvent demander des copies supplémentaires."}
          </p>
        </div>
      </div>
      <p className="inference-lab-note">
        <strong>Placement illustratif.</strong> TensorRT EP peut reconstruire ou réutiliser son cache selon
        ses options. Un plan TensorRT natif échoue hors profil. La trace ORT identifie le fournisseur qui
        exécute une région. Si OpenVINO choisit lui-même le périphérique avec AUTO, il faut aussi consulter
        ses informations d’exécution.
      </p>
    </section>
  )
}
