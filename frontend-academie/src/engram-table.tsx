import { useState } from "react"
import { Choices } from "./lab-controls"
import { engramTables, lookupBigram } from "./content/engram-example"
import "./engram-table.css"

const pairs = [[1, 2], [2, 4]] as const
const format = new Intl.NumberFormat("fr-FR")
function vector(values: readonly number[]) {
  return "[" + values.map(value => format.format(value)).join(" ; ") + "]"
}

export function EngramTable() {
  const [selected, setSelected] = useState(0)
  const [gate, setGate] = useState(0.5)
  const [a, b] = pairs[selected]
  const { addresses, embedding, projected } = lookupBigram(a, b)
  const injected = projected.map(value => value * gate)

  return <div className="lab-demo engram-lab">
    <p>Un bigramme est une suite de deux identifiants de tokens, ici <i>a</i> puis <i>b</i>.
      Chaque tête de hachage transforme cette paire en numéro de ligne. Change le second motif
      et regarde quelle tête relit exactement les mêmes poids.</p>
    <Choices label="Motif à rechercher" value={selected} onChange={setSelected}
      options={pairs.map((pair, i) => ({ value: i, label: "(" + pair.join(", ") + ")" }))} />
    <div className="engram-table-scroll" role="region" aria-label="Table des poids" tabIndex={0}>
      <table className="engram-lookup">
        <caption>Poids des deux tables · cinq lignes par tête</caption>
        <thead><tr><th scope="col">Ligne</th><th scope="col">Tête 1</th><th scope="col">Tête 2</th></tr></thead>
        <tbody>{engramTables[0].map((_, row) =>
          <tr key={row}><th scope="row">{row}</th>{engramTables.map((table, head) => {
            const hit = addresses[head] === row
            return <td key={head} data-read={hit}><span>{vector(table[row])}</span>{hit && <b>lue</b>}</td>
          })}</tr>
        )}</tbody>
      </table>
    </div>
    <div className="engram-addresses">
      <p><strong>Tête 1</strong><span>(3 × {a} + {b}) mod 5 = <b>{addresses[0]}</b></span></p>
      <p><strong>Tête 2</strong><span>({a} + {b}) mod 5 = <b>{addresses[1]}</b></span></p>
    </div>
    <p>« mod 5 » donne le reste de la division par cinq. Les motifs (1, 2) et (2, 4) conduisent tous
      deux à la ligne 0 de la première table : c’est une collision. La seconde tête les distingue.
      Dans une table de taille finie, des collisions restent possibles sur plusieurs têtes.</p>
    <ol className="engram-flow">
      <li><b>Lire et concaténer</b><span>Mettre les deux lignes bout à bout donne <strong>{vector(embedding)}</strong>.</span></li>
      <li><b>Projeter</b><span>Dans cet exercice, on additionne les deux premières coordonnées aux
        deux dernières, terme à terme. On obtient <strong>{vector(projected)}</strong>.</span></li>
    </ol>
    <Choices label="Porte simulée" value={gate} onChange={setGate}
      options={[0.25, 0.5, 0.75].map(value => ({ value, label: format.format(value) }))} />
    <p className="lab-note" role="status">Avec le motif ({a}, {b}), les lignes {addresses[0]} et {addresses[1]} sont lues.
      La porte multiplie {vector(projected)} par {format.format(gate)}. La contribution devient <b>{vector(injected)}</b>.</p>
    <p className="lab-caption">Les fonctions de hachage, poids et projection ci-dessus sont fictifs.
      La porte réglable isole l’effet du contexte : changer sa valeur conserve les adresses. L’article
      calcule la porte à partir de l’état du modèle et de la mémoire lue, puis applique d’autres opérations.
      <a href="#/article/article-engram?section=methode"> Lire la méthode des auteurs</a>.</p>
    <a className="text-link" href="#/notion/table-engram?section=atelier">Examiner une ligne du modèle DeepSeek 1017</a>
  </div>
}
