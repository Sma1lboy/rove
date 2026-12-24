import { DEFAULT_NARROW_BELOW, normalizeNarrowBelow } from "../../../state/prefs/narrow-layout"

export const NARROW_BREAKPOINT = DEFAULT_NARROW_BELOW

let breakpoint = DEFAULT_NARROW_BELOW

export function setNarrowBreakpoint(value: unknown): void {
  breakpoint = normalizeNarrowBelow(value)
}

export function isNarrowWidth(cols: number): boolean {
  return cols < breakpoint
}

export type NarrowSurface = "sidebar" | "content"

export function narrowSurface(args: {
  focusedPane: string
  hasSelection: boolean
  hasOpenPage: boolean
}): NarrowSurface {
  if (args.focusedPane === "sidebar") return "sidebar"
  return args.hasSelection || args.hasOpenPage ? "content" : "sidebar"
}
