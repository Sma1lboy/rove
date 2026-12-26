import { useCallback, useState } from "react"
import { useLatest } from "./use-latest"

type RowCursor = { readonly index: number; readonly key: string | null }

export function useRowCursor<R>(
  rows: readonly R[],
  keyOf: (row: R) => string | null,
  clamp: (rows: readonly R[], index: number) => number,
): [number, (next: number | ((index: number) => number), key?: string | null) => void] {
  const [anchor, setAnchor] = useState<RowCursor>({ index: 0, key: null })
  const rowsRef = useLatest(rows)
  const keyOfRef = useLatest(keyOf)
  let index = 0
  if (rows.length > 0) {
    const found = anchor.key == null ? -1 : rows.findIndex((row) => keyOf(row) === anchor.key)
    index = clamp(rows, found >= 0 ? found : anchor.index)
    const row = rows[index]
    const key = row === undefined ? null : keyOf(row)
    if (key !== anchor.key || index !== anchor.index) setAnchor({ index, key })
  }
  const setCursor = useCallback((next: number | ((index: number) => number), key?: string | null): void => {
    setAnchor((prev) => {
      const to = typeof next === "number" ? next : next(prev.index)
      const row = rowsRef.current[to]
      const toKey = key !== undefined ? key : row === undefined ? null : keyOfRef.current(row)
      return prev.index === to && prev.key === toKey ? prev : { index: to, key: toKey }
    })
  }, [])
  return [index, setCursor]
}
