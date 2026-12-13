/** Stable source stem used by model illustrations and architecture workshops. */
export function modelSourceKey(id: string): string {
  if (id === "nemotron-3-super-120b-a12b") return "nemotron-3-super"
  if (id === "nemotron-3-ultra-550b-a55b") return "nemotron-3-ultra"
  return id
}
