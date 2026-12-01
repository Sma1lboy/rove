export type RowWrapFlags = readonly boolean[]

export function isWrapContinuation(wrapped: RowWrapFlags | undefined, row: number): boolean {
  return row > 0 && wrapped?.[row] === true
}
