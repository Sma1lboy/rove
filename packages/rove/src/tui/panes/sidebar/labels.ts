import { approxCharCells } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { truncateEndCells } from "@sma1lboy/rove-core/lib/pure/display/truncate.ts"

export function truncateTitle(title: string, max: number): string {
  return truncateEndCells(title, max, approxCharCells)
}

export function spacedTitle(title: string, max: number): string {
  return ` ${truncateTitle(title, Math.max(0, max))}`
}
