import { useState } from "react"
import { Choices } from "./lab-controls"
import {
  blockSize,
  kibibyte,
  maxPrefixBlocks,
  simulateRequest,
  type KVHeads,
  type Placement,
} from "./content/request-simulation"
import "./request-trace.css"

const number = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 8 })
export { simulateRequest }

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
  const [kvHeads, setKvHeads] = useState<KVHeads>(8)
  const [bandwidthMiB, setBandwidthMiB] = useState(1000)
  const trace = simulateRequest(tokens, prefixBlocks, placement, bandwidthMiB, kvHeads)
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
    <Choices<KVHeads> label="Têtes KV" options={[
      { value: 8, label: "8 · MHA" }, { value: 2, label: "2 · GQA" },
    ]} value={kvHeads} onChange={setKvHeads} />
    <p className="trace-model-note"><strong>Deux architectures fictives</strong> · Chaque modèle a 16 couches d’attention complète et 8 têtes de requête de largeur 128. Les clés et les valeurs (KV) sont en BF16.
      En MHA, chaque tête de requête a ses propres têtes K et V. En GQA, chaque groupe de quatre partage une paire K et V. Passer de huit paires à deux divise par quatre le volume des KV à longueur égale.</p>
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
        préfixe compris. À raison de <b>{number.format(trace.bytesPerPosition / kibibyte)} Kio par position</b>, cela représente <b>{transferKiB} Kio</b>.
        À {number.format(bandwidthMiB)} Mio/s, la copie seule prend <b>{timeMs} ms</b> dans ce modèle idéal.
        Le temps jusqu’au premier token (TTFT) dépend de tout le trajet jusqu’au client. Ici, A choisit t₁ avant la copie. Si le client a déjà reçu t₁, cette copie peut retarder t₂ sans allonger le TTFT.
        B reçoit aussi l’identifiant t₁, hors du décompte des KV.</p>
        : <p>A conserve l’historique complet en mémoire. Le transfert de KV entre workers vaut
          donc <b>0 octet</b>. Le décodage relit tout de même les clés et valeurs sur A.</p>}
    </div>
    <div className="trace-accounting" aria-label="Comptabilité du cache KV">
      <h3>Ce que représente une position</h3>
      <div className="trace-accounting-grid">
        <span>KV logiques par position</span><strong>{number.format(trace.bytesPerPosition / kibibyte)} Kio</strong>
        <span>KV du prompt après le prefill</span><strong>{number.format(trace.promptBytes / kibibyte)} Kio</strong>
        <span>KV après lecture de t₁</span><strong>{number.format(trace.nextBytes / kibibyte)} Kio</strong>
        <span>Places réservées au prompt</span><strong>{trace.blockSlots} · {trace.unusedSlots} inutilisé{trace.unusedSlots > 1 ? "s" : ""}</strong>
        <span>Volume des pages du prompt</span><strong>{number.format(trace.pageBytes / kibibyte)} Kio</strong>
      </div>
      <p>Réutiliser le début du prompt réduit le nombre de positions à calculer. Leurs KV restent disponibles pour le décodage. Pour estimer la place réservée, on compte ici des pages entières de quatre positions, sans partage entre séquences.</p>
    </div>
    <div className="trace-decode">
      <h3>Itération suivante sur {trace.decodeWorker}</h3>
      <p>Le moteur traite t₁ à la position <b>{trace.nextPosition}</b>. Dans chaque couche, il forme
        sa requête d’attention et ajoute les clés et les valeurs associées. Cette requête consulte maintenant
        <b> {countPositions(trace.nextPosition)}</b>, y compris la sienne. Après la dernière couche,
        la projection sur le vocabulaire fournit les scores pour choisir t₂.</p>
      <p className="lab-caption">Exemple de chemin vers le GPU. Dans une branche de l’adaptateur FlashInfer
        de vLLM 0.35.0, <code>decode_wrapper.run</code> reçoit la requête et le cache KV pour exécuter l’attention.
        La forme des tenseurs, leur précision et le matériel conditionnent le noyau éligible.
        Une trace d’exécution identifierait le noyau effectivement lancé. <a href="#/notion/requete-jusqu-au-gpu?section=sources">Sources de la fiche</a></p>
    </div>
    <details className="trace-assumptions">
      <summary>Vérifier le calcul et modifier le débit du lien</summary>
      <p>Modèle fictif sur un seul GPU par worker. A et B utilisent les mêmes poids et le même format de KV.
        Chaque position conserve 16 couches × 2 tenseurs (clé et valeur) × {kvHeads} têtes KV × 128 composantes × 2 octets en BF16, soit
        <b>{number.format(trace.bytesPerPosition)} octets = {number.format(trace.bytesPerPosition / kibibyte)} Kio</b>. Un Kio vaut 1 024 octets et un Mio vaut 1 024 Kio. Un moteur réel peut partager les pages et choisir une autre taille de bloc.</p>
      <Choices label="Débit utile supposé" value={bandwidthMiB} onChange={setBandwidthMiB}
        options={[500, 1000, 2000].map(value => ({ value, label: number.format(value) + " Mio/s" }))} />
      <p>Temps de copie en ms = (volume en Kio ÷ 1 024) ÷ débit en Mio/s × 1 000.
        La copie compte les positions valides, y compris dans le dernier bloc partiel.
        Elle exclut les emplacements vides, les métadonnées et les délais de démarrage.
        Un moteur réel peut transférer des pages entières, partager des pages déjà présentes ou
        chevaucher copie et calcul. La durée totale de la requête demande une mesure.</p>
    </details>
    <p className="trace-runtime-link"><a href="#/notion/runtime?section=execution">Voir l’explication détaillée du runtime et de l’exécution</a></p>
    <p className="sr-only" role="status">{countPositions(trace.reused)} en cache, {countPositions(trace.computed)} à calculer.
      Transfert de {transferKiB} Kio en {timeMs} ms. Décodage sur {trace.decodeWorker} à la position {trace.nextPosition}.</p>
  </div>
}
