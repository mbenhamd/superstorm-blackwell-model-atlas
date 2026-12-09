// Small, invented weights and hash functions shared by the lesson and its interactive table.
export const engramTables = [
  [[2, -1], [0, 2], [1, 1], [-1, 0], [3, 1]],
  [[1, 0], [-2, 5], [2, 2], [0, 3], [-1, 2]],
] as const

export function lookupBigram(a: number, b: number) {
  const addresses = [(3 * a + b) % 5, (a + b) % 5] as const
  const left = engramTables[0][addresses[0]]
  const right = engramTables[1][addresses[1]]
  return {
    addresses,
    embedding: [...left, ...right],
    projected: [left[0] + right[0], left[1] + right[1]],
  }
}

export const engramSection = {
  lesson: "table-engram", section: "table", title: "Manipuler la table Engram",
  description: "Hachage d’un bigramme, collision entre motifs, lecture des poids de deux têtes, concaténation des lignes et porte contextuelle.",
}
