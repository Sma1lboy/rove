import { type RoveBinding, RoveKeymap } from "@sma1lboy/rove-client/keys/keybindings-table.ts"
import { macDesktopKeys } from "@sma1lboy/rove-client/keys/mac-desktop-keys.ts"
import { MAC_DESKTOP } from "../browser/desktop-browser.ts"
import { keysOf, userChordsOf } from "../keys/user-keys.ts"
import type { AppModel } from "../model.ts"
import { TERMINAL } from "../terminal/xterm/term-focus.ts"

export type Surface = "sidebar" | "workspace" | "files" | "terminal"

export interface WebCommand {
  readonly id: string
  readonly chords: readonly string[]
  readonly prefix: boolean
  readonly surface?: Surface
  readonly native?: boolean
  readonly held?: boolean
  readonly live?: (model: AppModel) => boolean
  readonly whileTyping?: (model: AppModel, chord: string) => boolean
  readonly run: (model: AppModel, chord?: string) => void
}

export interface Reachability {
  readonly direct: ReadonlySet<string>
  readonly prefix: ReadonlySet<string>
  readonly inputPassthrough: boolean
}

const sources: Array<() => readonly WebCommand[]> = []

export function registerCommands(source: () => readonly WebCommand[]): void {
  sources.push(source)
}

const SCOPE_SURFACE: Readonly<Record<string, Surface>> = {
  workspace: "workspace",
  sidebar: "sidebar",
  files: "files",
  terminal: "terminal",
}

export function allCommands(): WebCommand[] {
  const base = sources
    .flatMap((source) => source())
    .map((command) =>
      MAC_DESKTOP && !command.prefix ? { ...command, chords: macDesktopKeys(command.id, command.chords) } : command,
    )
  const direct = new Set(base.filter((command) => !command.prefix).map((command) => command.id))
  const out = base.map((command) => {
    const chords = userChordsOf(command.id, command.prefix ? "prefix" : "direct")
    const mine = chords ? { ...command, chords } : command
    return mine.held ? { ...mine, chords: mine.chords.filter((chord) => /^(ctrl|cmd|alt)\+/.test(chord)) } : mine
  })
  for (const command of base) {
    const chords = !command.prefix ? undefined : MAC_DESKTOP ? keysOf(command.id) : userChordsOf(command.id, "direct")
    if (!chords || chords.length === 0 || direct.has(command.id)) continue
    direct.add(command.id)
    const scope = RoveKeymap.find((row) => row.id === command.id)?.scope ?? "global"
    out.push({ ...command, prefix: false, chords, ...(SCOPE_SURFACE[scope] ? { surface: SCOPE_SURFACE[scope] } : {}) })
  }
  return out
}

export function appliesOn(command: WebCommand, surface: Surface | null): boolean {
  if (!command.surface) return true
  return command.surface === surface || (surface === "terminal" && command.surface === "workspace")
}

export function specificity(command: WebCommand, surface: Surface | null): number {
  return command.surface === surface ? 0 : command.surface ? 1 : 2
}

export function currentSurface(): Surface | null {
  const el = document.activeElement
  if (!(el instanceof Element)) return null
  if (el.closest(TERMINAL)) return "terminal"
  if (el.closest(".rail")) return "sidebar"
  if (el.closest(".files")) return "files"
  if (el.closest(".workspace, .side-panel")) return "workspace"
  return null
}

export function reachability(model: AppModel, surface: Surface | null): Reachability {
  const direct = new Set<string>()
  const prefix = new Set<string>()
  for (const command of allCommands()) {
    if (!appliesOn(command, surface) || command.live?.(model) === false) continue
    ;(command.prefix ? prefix : direct).add(command.id)
  }
  return { direct, prefix, inputPassthrough: surface === "terminal" }
}

export function boundKeymap(): readonly RoveBinding[] {
  const ids = new Set(allCommands().map((command) => command.id))
  return RoveKeymap.filter((binding) => ids.has(binding.id))
}

export function keyInit(chord: string): KeyboardEventInit {
  const parts = chord.split("+")
  const name = parts.at(-1) ?? chord
  const mods = parts.slice(0, -1)
  const named: Record<string, string> = {
    return: "Enter",
    space: " ",
    up: "ArrowUp",
    down: "ArrowDown",
    left: "ArrowLeft",
    right: "ArrowRight",
    escape: "Escape",
    pageup: "PageUp",
    pagedown: "PageDown",
  }
  const shift = mods.includes("shift")
  const key = named[name] ?? (shift && name.length === 1 ? name.toUpperCase() : name)
  return {
    key,
    bubbles: true,
    cancelable: true,
    ctrlKey: mods.includes("ctrl"),
    metaKey: mods.includes("cmd"),
    altKey: mods.includes("alt"),
    shiftKey: shift,
  }
}

export function paneCommand(
  id: string,
  surface: "sidebar" | "files",
  chords: readonly string[],
  target: string,
  live?: (model: AppModel) => boolean,
): WebCommand {
  return {
    id,
    chords,
    prefix: false,
    surface,
    native: true,
    live,
    run: () => {
      const pane = document.querySelector<HTMLElement>(target)
      const chord = chords[0]
      if (!pane || !chord) return
      pane.focus()
      pane.dispatchEvent(new KeyboardEvent("keydown", keyInit(chord)))
    },
  }
}
