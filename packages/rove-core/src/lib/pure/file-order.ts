export function compareFileEntries(a: { name: string; dir: boolean }, b: { name: string; dir: boolean }): number {
  if (a.dir !== b.dir) return a.dir ? -1 : 1
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
}
