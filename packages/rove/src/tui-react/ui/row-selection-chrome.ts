import type { Theme } from "../context/theme"

export type RowSelectionState = {
  readonly cursor: boolean
  readonly selected?: boolean
}

export function resolveRowSelectionChrome(theme: Theme, state: RowSelectionState) {
  const transparent = theme.background.a === 0
  if (state.cursor) {
    if (transparent) {
      return {
        marker: "▌" as const,
        markerColor: theme.focusAccent ?? theme.primary,
        backgroundColor: undefined,
      }
    }
    return {
      marker: "▌" as const,
      markerColor: theme.text,
      backgroundColor: theme.backgroundElement,
    }
  }
  if (state.selected) {
    return {
      marker: "▌" as const,
      markerColor: theme.borderActive,
      backgroundColor: transparent ? undefined : theme.background,
    }
  }
  return {
    marker: " " as const,
    markerColor: undefined,
    backgroundColor: undefined,
  }
}
