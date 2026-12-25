import type { PointerInput } from "@gespenst/core/headless"

const GHOSTTY_SELECTS_FROM = 0.6

export function selectFromCellMiddle(input: PointerInput, cellWidth: number): PointerInput {
  const cellLeft = Math.floor(input.x / cellWidth) * cellWidth
  const into = input.x - cellLeft
  const edge = Math.ceil(cellWidth * GHOSTTY_SELECTS_FROM)
  return into >= cellWidth / 2 && into < edge ? { ...input, x: cellLeft + edge } : input
}
