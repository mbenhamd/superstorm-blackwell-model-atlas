export const blockSize = 4
export const kibibyte = 1024
export const mebibyte = kibibyte ** 2

export type Placement = "local" | "split"
export type KVHeads = 8 | 2

// With KV-only prefix reuse, the last prompt position is evaluated to get its logits.
export function maxPrefixBlocks(tokens: number) {
  return Math.floor((tokens - 1) / blockSize)
}

/** A single sequence, full attention and unshared pages. Copy only the valid KV entries. */
export function simulateRequest(tokens: number, prefixBlocks: number, placement: Placement, bandwidthMiB: number, kvHeads: KVHeads = 8) {
  const reused = Math.min(prefixBlocks, maxPrefixBlocks(tokens)) * blockSize
  const bytesPerPosition = 16 * 2 * kvHeads * 128 * 2 // layers × K,V × heads × width × BF16 bytes
  const blockSlots = Math.ceil(tokens / blockSize) * blockSize
  const promptBytes = tokens * bytesPerPosition
  const transferred = placement === "split" ? promptBytes : 0
  return {
    reused,
    computed: tokens - reused,
    transferred,
    copyMs: 1000 * transferred / (bandwidthMiB * mebibyte),
    decodeWorker: placement === "split" ? "B" : "A",
    nextPosition: tokens + 1,
    bytesPerPosition,
    promptBytes,
    nextBytes: promptBytes + bytesPerPosition,
    blockSlots,
    unusedSlots: blockSlots - tokens,
    pageBytes: blockSlots * bytesPerPosition,
  }
}
