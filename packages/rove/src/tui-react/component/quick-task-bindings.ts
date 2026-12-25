import type { Binding } from "../lib/keymap"

export type QuickTaskField = "prompt" | "attempts" | "engine" | "model" | "effort" | "branch"

export interface QuickTaskBindingHandlers {
  cycleField: (dir: 1 | -1) => void
  stepAttempts: (dir: 1 | -1) => void
  stepEngine: (dir: 1 | -1) => void
  stepEffort: (dir: 1 | -1) => void
  moveModel: (dir: 1 | -1) => void
  commit: () => void
  pasteAttachment: () => void
  removeLastAttachment: () => void
}

const CHIP_ROWS = { attempts: "stepAttempts", engine: "stepEngine", effort: "stepEffort" } as const

export function quickTaskBindings(field: QuickTaskField, h: QuickTaskBindingHandlers): Binding[] {
  const step = field in CHIP_ROWS ? h[CHIP_ROWS[field as keyof typeof CHIP_ROWS]] : undefined
  return [
    { key: "tab", cmd: () => h.cycleField(1) },
    { key: "shift+tab", cmd: () => h.cycleField(-1) },
    { key: "ctrl+e", cmd: () => h.stepEngine(1) },
    { key: "ctrl+v", cmd: () => h.pasteAttachment() },
    { key: "ctrl+x", cmd: () => h.removeLastAttachment() },
    ...(step
      ? [
          { key: "left", cmd: () => step(-1) },
          { key: "right", cmd: () => step(1) },
          { key: "h", cmd: () => step(-1) },
          { key: "l", cmd: () => step(1) },
          { key: "return", cmd: () => h.commit() },
        ]
      : []),
    ...(field === "model"
      ? [
          { key: "up", cmd: () => h.moveModel(-1) },
          { key: "down", cmd: () => h.moveModel(1) },
        ]
      : []),
  ]
}
