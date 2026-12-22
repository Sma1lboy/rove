import { PREFIX_KEY_ID } from "@sma1lboy/rove-client/keys/chord-recorder.ts"
import { editableBindings } from "@sma1lboy/rove-client/keys/editable-bindings.ts"
import { resolveUserKeybindings } from "@sma1lboy/rove-client/keys/keybindings-resolve.ts"
import { type KeybindingSaveResult, writeKeybindingEdits } from "@sma1lboy/rove-client/keys/keybindings-save.ts"
import { createKeybindingsFile } from "@sma1lboy/rove-client/keys/keybindings-starter.ts"
import { RoveKeymap } from "@sma1lboy/rove-client/keys/keybindings-table.ts"
import type { KeybindingEdit } from "@sma1lboy/rove-client/keys/keybindings-write.ts"
import { prefixFirstStrokes } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import { normalizeChord } from "@sma1lboy/rove-client/keys/keymap-overrides.ts"
import { roveCliInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { spawnDetached } from "@sma1lboy/rove-core/lib/node/process/spawn-detached.ts"
import {
  type KeybindingsFile,
  readKeybindingsFile,
  resetKeybindingsFileCache,
} from "@sma1lboy/rove-core/state/prefs/keybindings-file.ts"
import { BridgeError, str } from "../../transport/protocol.ts"
import type { Args, OpTable } from "../types.ts"

const CHORD_MAX = 64
const CHORDS_MAX = 8

export interface KeybindingsDeps {
  read(): KeybindingsFile
  create(path: string): boolean
  write(edits: readonly KeybindingEdit[]): KeybindingSaveResult
  fireAction(target: string): boolean
  platform: NodeJS.Platform
}

const realDeps: KeybindingsDeps = {
  read() {
    resetKeybindingsFileCache()
    return readKeybindingsFile()
  },
  create: createKeybindingsFile,
  write: (edits) => writeKeybindingEdits(edits),
  fireAction(target) {
    const [cmd, ...rest] = [...roveCliInvocation(), "mod", "action", "invoke", target]
    return spawnDetached(cmd as string, rest, {
      onError: (err) => console.warn(`[rove/mods] ${target}: ${String(err)}`),
    })
  },
  platform: process.platform,
}

interface RowOut {
  readonly id: string
  readonly keys: readonly string[]
  readonly prefixKeys?: readonly string[]
  readonly hint?: { readonly keys: string }
}

function editKeys(a: Args, mode: "direct" | "prefix"): KeybindingEdit["keys"] | undefined {
  const raw = a[mode]
  if (raw === undefined) return undefined
  if (raw === "default") return "default"
  if (!Array.isArray(raw) || raw.length > CHORDS_MAX)
    throw new BridgeError("BAD_ARGS", `${mode} must be chords or "default"`)
  return raw.map((chord) => {
    if (typeof chord !== "string" || chord.length > CHORD_MAX)
      throw new BridgeError("BAD_ARGS", "a chord must be a short string")
    const normal = normalizeChord(chord)
    if ("error" in normal) throw new BridgeError("BAD_ARGS", normal.error)
    return normal.chord
  })
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

function copyKeymap(): Array<{
  id: string
  scope: string
  keys: readonly string[]
  prefixKeys?: readonly string[]
  hint?: { keys: string }
}> {
  return RoveKeymap.map((row) => ({
    id: row.id,
    scope: row.scope,
    keys: [...row.keys],
    ...(row.prefixKeys ? { prefixKeys: [...row.prefixKeys] } : {}),
    ...(row.hint ? { hint: { ...row.hint } } : {}),
  }))
}

export function createKeybindingsOps(deps: KeybindingsDeps = realDeps): OpTable {
  return {
    "keybindings.get": {
      kind: "read",
      destructive: false,
      wraps: "helper resolveUserKeybindings (the TUI's keybindings.yaml parser) on a copy of the default keymap",
      async run() {
        const file = deps.read()
        const rows = copyKeymap()
        const { report, prefix } = resolveUserKeybindings(file, rows, deps.platform)
        const changed: RowOut[] = []
        for (const row of rows) {
          const base = RoveKeymap.find((candidate) => candidate.id === row.id)
          if (base && same(base.keys, row.keys) && same(base.prefixKeys, row.prefixKeys) && same(base.hint, row.hint)) {
            continue
          }
          changed.push({
            id: row.id,
            keys: row.keys,
            ...(row.prefixKeys ? { prefixKeys: row.prefixKeys } : {}),
            ...(row.hint ? { hint: row.hint } : {}),
          })
        }
        return {
          path: report.path,
          exists: report.exists,
          rows: changed,
          prefix: { key: prefix.key, firstStrokes: prefixFirstStrokes(prefix), timeoutMs: prefix.timeoutMs },
          mods: report.mods,
          applied: report.applied,
          warnings: report.warnings,
        }
      },
    },

    "keybindings.createFile": {
      kind: "write",
      destructive: false,
      wraps: "helper createKeybindingsFile (the fixed, fully commented starter; never overwrites)",
      async run() {
        const file = deps.read()
        if (file.exists) return { path: file.path, created: false }
        return { path: file.path, created: deps.create(file.path) }
      },
    },

    "keybindings.set": {
      kind: "write",
      destructive: false,
      wraps:
        "helper writeKeybindingEdits (the TUI's Settings → Keybindings save) for one rebindable binding id or the prefix key",
      async run(a: Args) {
        const id = str(a, "id")
        if (id !== PREFIX_KEY_ID && !editableBindings().some((row) => row.id === id))
          throw new BridgeError("BAD_ARGS", `${id} is not rebindable`)
        const edits: KeybindingEdit[] = []
        for (const mode of ["direct", "prefix"] as const) {
          const keys = editKeys(a, mode)
          if (keys !== undefined) edits.push({ id, mode, keys })
        }
        if (edits.length === 0) throw new BridgeError("BAD_ARGS", "nothing to change")
        return deps.write(edits)
      },
    },

    "plugin.chordAction": {
      kind: "write",
      destructive: false,
      wraps:
        "rove mod action invoke <target> (detached), only for an `action:` bound to this chord in keybindings.yaml",
      async run(a: Args) {
        const chord = str(a, "chord")
        if (chord.length > CHORD_MAX) throw new BridgeError("BAD_ARGS", "chord is too long")
        const file = deps.read()
        const { report } = resolveUserKeybindings(file, copyKeymap(), deps.platform)
        const bound = report.mods.find((p) => p.chord === chord && p.kind === "action")
        if (!bound) throw new BridgeError("NOT_BOUND", `${chord} is not bound to a mod action`)
        if (!deps.fireAction(bound.target)) {
          throw new BridgeError("SESSION_FAILED", `could not start mod action ${bound.target}`)
        }
        return { target: bound.target }
      },
    },
  }
}

export const keybindingsOps: OpTable = createKeybindingsOps()
