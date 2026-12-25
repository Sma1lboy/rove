export function halfRowCut(
  rows: readonly { readonly top: number; readonly height: number }[],
  room: number,
): number | null {
  const cut = rows.filter((row) => row.top + row.height / 2 <= room).at(-1)
  return cut ? Math.round(cut.top + cut.height / 2) : null
}
