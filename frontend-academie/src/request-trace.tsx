import { useState } from "react"
import { Choices } from "./lab-controls"
import "./request-trace.css"

const blockSize = 4
const kibibyte = 1024
const mebibyte = kibibyte ** 2
const kvBytesPerPosition = 16 * 2 * 8 * 128 * 2
const number = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 8 })
type Placement = "local" | "split"

function maxPrefixBlocks(tokens: number) {
  return Math.floor((tokens - 1) / blockSize)
}

export function simulateRequest(tokens: number, prefixBlocks: number, placement: Placement, bandwidthMiB: number) {
  const reused = Math.min(prefixBlocks, maxPrefixBlocks(tokens)) * blockSize
  const transferred = placement === "split" ? tokens * kvBytesPerPosition : 0
  return {
    reused,
    computed: tokens - reused,
    transferred,
    copyMs: 1000 * transferred / (bandwidthMiB * mebibyte),
    decodeWorker: placement === "split" ? "B" : "A",
    nextPosition: tokens + 1,
  }
}

function countPositions(n: number) {
  return n + (n > 1 ? " positions" : " position")
}

function positionRange(first: number, last: number) {
  return first === last ? "position " + first : "positions " + first + " à " + last
}

function PositionStrip({ tokens, reused, label }: { tokens: number; reused: number; label: string }) {
  const positions = Array.from({ length: tokens }, (_, i) => i + 1)
  return <div className="trace-strip">
    <div className="trace-strip-header">
      <strong>{label}</strong>
      <span>{countPositions(tokens - reused)} à calculer</span>
    </div>
    <div className="trace-cells" aria-hidden="true">
      {positions.map(i => <i key={i} className={i <= reused ? "trace-hit" : "trace-work"} />)}
    </div>
    <p>{reused > 0 && <>KV réutilisés aux {positionRange(1, reused)}. </>}
      A calcule {tokens - reused === 1 ? "la" : "les"} {positionRange(reused + 1, tokens)}.
    </p>
  </div>
}

export function RequestTrace() {
  const [tokens, setTokens] = useState(13)
  const [prefixBlocks, setPrefixBlocks] = useState(2)
  const [placement, setPlacement] = useState<Placement>("split")
  const [bandwidthMiB, setBandwidthMiB] = useState(1000)
  const trace = simulateRequest(tokens, prefixBlocks, placement, bandwidthMiB)
  const split = placement === "split"
  const transferKiB = number.format(trace.transferred / kibibyte)
  const timeMs = number.format(trace.copyMs)
  const blockOptions = Array.from({ length: maxPrefixBlocks(tokens) + 1 }, (_, i) => i)

  function resizeInput(length: number) {
    setTokens(length)
    setPrefixBlocks(current => Math.min(current, maxPrefixBlocks(length)))
  }

  return <div className="lab-demo request-trace">
    <p>Un service déployé via KServe reçoit une requête. Le routage dirige l’entrée tokenisée vers
      le <i>worker</i> A, le processus où vLLM ou SGLang exécute le préremplissage. Dans cette simulation,
      A traite une seule séquence avec une attention causale dense. Combien de positions doit-il calculer
      avant de choisir le premier token&nbsp;?</p>
    <div className="trace-inputs">
      <label className="lab-field">Longueur de l’entrée tokenisée
        <select value={tokens} onChange={event => resizeInput(Number(event.target.value))}>
          {Array.from({ length: 32 }, (_, i) => i + 1).map(n =>
            <option key={n} value={n}>{countPositions(n)}</option>)}
        </select>
      </label>
      <label className="lab-field">Préfixe disponible sur A
        <select value={prefixBlocks} onChange={event => setPrefixBlocks(Number(event.target.value))}>
          {blockOptions.map(n => <option key={n} value={n}>
            {n} bloc{n > 1 ? "s" : ""} · {countPositions(n * blockSize)}
          </option>)}
        </select>
      </label>
    </div>
    <p className="lab-caption">Le cache KV conserve les clés et valeurs d’attention.
      Chaque bloc couvre quatre positions consécutives depuis le début de l’entrée.
      La réutilisation suppose les mêmes identifiants, dans le même ordre, aux mêmes positions, avec le même
      modèle, les mêmes adaptateurs et un format de cache compatible. Les blocs choisis résident déjà sur A.
      Le dernier identifiant reste à traiter pour obtenir les scores du prochain token.</p>
    <Choices<Placement> label="Placement du décodage" options={[
      { value: "local", label: "Sur A" }, { value: "split", label: "Sur un second worker B" },
    ]} value={placement} onChange={setPlacement} />
    <figure className="lab-board trace-prefill">
      <figcaption><h3>Préremplissage sur A</h3>
        <p>Chaque case représente un identifiant. Les deux lignes décrivent la même entrée.</p>
      </figcaption>
      <div className="trace-legend" aria-hidden="true">
        <span><i className="trace-hit" /> KV réutilisés</span>
        <span><i className="trace-work" /> Calcul requis</span>
      </div>
      <PositionStrip tokens={tokens} reused={0} label="À froid" />
      <PositionStrip tokens={tokens} reused={trace.reused} label="Avec le préfixe sélectionné" />
      <p>La dernière position ({tokens}) fournit les scores du vocabulaire, ou <i>logits</i>.
        A en tire le premier token de sortie, t₁.</p>
    </figure>
    <div className="trace-relay">
      <h3>Où se trouve l’historique avant le décodage&nbsp;?</h3>
      <div className="trace-route">
        <div><strong>Worker A</strong><span>KV de {countPositions(tokens)}</span></div>
        <div className="trace-link"><span>{split ? "Copie des KV" : "Réutilisation locale"}</span>
          <span className="trace-line" aria-hidden="true" />
          <b>{transferKiB} Kio transférés</b></div>
        <div><strong>{split ? "Worker B" : "Même worker A"}</strong>
          <span>{split ? "Cache vide au départ" : "Cache déjà en mémoire"}</span>
          <span>{split ? "Reçoit" : "Conserve"} {countPositions(tokens)}</span></div>
      </div>
      {split ? <p>A envoie à B les KV de l’entrée complète,
        préfixe compris. À raison de 64 Kio par position, cela représente <b>{transferKiB} Kio</b>.
        À {number.format(bandwidthMiB)} Mio/s, la copie seule prend <b>{timeMs} ms</b> dans ce modèle idéal.
        B reçoit aussi l’identifiant t₁, hors du décompte des KV.</p>
        : <p>A conserve l’historique complet en mémoire. Le transfert de KV entre workers vaut
          donc <b>0 octet</b>. Le décodage relit tout de même les clés et valeurs sur A.</p>}
    </div>
    <div className="trace-decode">
      <h3>Itération suivante sur {trace.decodeWorker}</h3>
      <p>Le moteur traite t₁ à la position <b>{trace.nextPosition}</b>. Dans chaque couche, il forme
        sa requête d’attention et ajoute sa clé et sa valeur. Cette requête consulte maintenant
        <b> {countPositions(trace.nextPosition)}</b>, y compris la sienne. Après la dernière couche,
        la projection sur le vocabulaire fournit les scores pour choisir t₂.</p>
      <p className="lab-caption">Exemple de chemin vers le GPU. Dans une branche de l’adaptateur FlashInfer
        de vLLM 0.34.0, <code>decode_wrapper.run</code> reçoit la requête et le cache KV pour exécuter l’attention.
        La forme des tenseurs, leur précision et le matériel conditionnent le noyau éligible.
        Une trace d’exécution identifierait le noyau effectivement lancé. <a href="#/notion/requete-jusqu-au-gpu?section=sources">Sources de la fiche</a></p>
    </div>
    <details className="trace-assumptions">
      <summary>Vérifier le calcul et modifier le débit du lien</summary>
      <p>Modèle fictif sur un seul GPU par worker. A et B utilisent les mêmes poids et le même format de KV.
        Chaque position conserve 16 couches × 2 tenseurs
        (clé et valeur) × 8 têtes KV × 128 composantes × 2 octets en BF16, soit
        65 536 octets = 64 Kio. Un Kio vaut 1 024 octets et un Mio vaut 1 024 Kio.</p>
      <Choices label="Débit utile supposé" value={bandwidthMiB} onChange={setBandwidthMiB}
        options={[500, 1000, 2000].map(value => ({ value, label: number.format(value) + " Mio/s" }))} />
      <p>Temps de copie en ms = (volume en Kio ÷ 1 024) ÷ débit en Mio/s × 1 000.
        La copie compte les positions valides, y compris dans le dernier bloc partiel.
        Elle exclut les emplacements vides, les métadonnées et les délais de démarrage.
        Un moteur réel peut transférer des pages entières, partager des pages déjà présentes ou
        chevaucher copie et calcul. La durée totale de la requête demande une mesure.</p>
    </details>
    <p className="sr-only" role="status">{countPositions(trace.reused)} en cache, {countPositions(trace.computed)} à calculer.
      Transfert de {transferKiB} Kio en {timeMs} ms. Décodage sur {trace.decodeWorker} à la position {trace.nextPosition}.</p>
  </div>
}
