const MAX_SCROLL_MEMORY = 50
const artifactScrollMemory = new Map<string, number>()

export function readArtifactScroll(key: string): number {
  const hit = artifactScrollMemory.get(key)
  if (hit === undefined) return 0
  artifactScrollMemory.delete(key)
  artifactScrollMemory.set(key, hit)
  return hit
}

export function writeArtifactScroll(key: string, top: number): void {
  artifactScrollMemory.delete(key)
  artifactScrollMemory.set(key, top)
  if (artifactScrollMemory.size <= MAX_SCROLL_MEMORY) return
  const oldest = artifactScrollMemory.keys().next().value
  if (oldest !== undefined) artifactScrollMemory.delete(oldest)
}

export function clearArtifactScroll(): void {
  artifactScrollMemory.clear()
}
