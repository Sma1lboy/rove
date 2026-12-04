import { GLYPH_SETS } from "@sma1lboy/rove-core/lib/glyphs.ts"
import { type StateSnapshot, loadStateFile, updateStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { BUNDLED_THEME_JSONS } from "@sma1lboy/rove-core/theme/bundled.ts"
import { loadUserThemes } from "@sma1lboy/rove-core/theme/loader.ts"
import type { ThemeJson } from "@sma1lboy/rove-core/theme/theme-data.ts"
import { BridgeError } from "../protocol.ts"
import { PREF_DEFS, type PrefDef, checkPrefValue, prefInfo } from "./prefs-defs.ts"
import { palette, taskColors } from "./theme-palette.ts"
import type { OpTable } from "./types.ts"

export interface PrefsDeps {
  readonly load: () => StateSnapshot
  readonly update: (compute: (fresh: StateSnapshot) => StateSnapshot) => void
  readonly themes: () => readonly { name: string; bundled: boolean; theme: ThemeJson }[]
}

const realDeps: PrefsDeps = {
  load: loadStateFile,
  update: (compute) => {
    updateStateFile((state) => {
      for (const [key, value] of Object.entries(compute(state))) {
        if (value === undefined) delete state[key]
        else state[key] = value
      }
      return undefined
    })
  },
  themes: () => {
    const user = loadUserThemes()
    const names = new Set(user.map((u) => u.name))
    return [
      ...Object.entries(BUNDLED_THEME_JSONS)
        .filter(([name]) => !names.has(name))
        .map(([name, theme]) => ({ name, bundled: true, theme })),
      ...user.map((u) => ({ name: u.name, bundled: false, theme: u.theme })),
    ]
  },
}

const MAX_TASK_IDS = 500
const MODES = ["dark", "light"] as const

function readAll(deps: PrefsDeps, state: StateSnapshot, local: boolean) {
  const themes = deps.themes()
  const prefs: Record<string, unknown> = {}
  const options: Record<string, unknown> = {}
  for (const [name, def] of Object.entries(PREF_DEFS)) {
    prefs[name] = def.read(state)
    if (def.kind === "enum") options[name] = def.choices(themes)
    else if (def.kind === "int") options[name] = { min: def.min, max: def.max }
  }
  return { prefs, options, info: { ...prefInfo(state), local }, themes }
}

export function createPrefsOps(deps: PrefsDeps): OpTable {
  return {
    "prefs.get": {
      kind: "read",
      destructive: false,
      wraps: "state.json Settings keys read through the TUI normalizers, plus resolved theme palettes and glyph sets",
      async run(_args, ctx) {
        const { prefs, options, info, themes } = readAll(deps, deps.load(), ctx.local === true)
        return {
          prefs,
          options,
          info,
          glyphSets: GLYPH_SETS,
          themes: themes.map((t) => ({
            name: t.name,
            bundled: t.bundled,
            ...(t.theme.fontFamily ? { fontFamily: t.theme.fontFamily } : {}),
            ...(t.theme.mode ? { mode: t.theme.mode } : {}),
            dark: palette(t.theme, "dark"),
            light: palette(t.theme, "light"),
          })),
        }
      },
    },
    "prefs.set": {
      kind: "write",
      destructive: false,
      wraps: "state.json: one allowlisted Settings key per call, value checked against the TUI's own choices",
      async run(args, ctx) {
        const name = args.key
        if (typeof name !== "string" || !Object.hasOwn(PREF_DEFS, name)) {
          throw new BridgeError("BAD_ARGS", `key must be one of ${Object.keys(PREF_DEFS).join("|")}`)
        }
        const def = PREF_DEFS[name] as PrefDef
        if (def.localOnly && ctx.local !== true)
          throw new BridgeError(
            "LOCAL_ONLY",
            `${name} names a path on the computer; set it from a window on that computer`,
          )
        const value = checkPrefValue(name, def, args.value, deps.themes())
        deps.update((fresh) => def.write(value as never, fresh))
        const { prefs } = readAll(deps, deps.load(), ctx.local === true)
        return { key: name, value: prefs[name], prefs }
      },
    },
    "theme.taskColors": {
      kind: "read",
      destructive: false,
      wraps: "the TUI's taskColor(taskId, theme) for each id under one theme and mode",
      async run(args) {
        const themes = deps.themes()
        const theme = themes.find((t) => t.name === args.theme)
        if (!theme) throw new BridgeError("BAD_ARGS", "theme is not an installed theme")
        const mode = MODES.find((m) => m === args.mode)
        if (!mode) throw new BridgeError("BAD_ARGS", "mode must be dark|light")
        const ids = args.taskIds
        if (
          !Array.isArray(ids) ||
          ids.length > MAX_TASK_IDS ||
          !ids.every((id) => typeof id === "string" && id.length <= 64)
        ) {
          throw new BridgeError("BAD_ARGS", `taskIds must be at most ${MAX_TASK_IDS} task ids`)
        }
        return { colors: taskColors(theme.theme, mode, ids as string[]) }
      },
    },
  }
}

export const prefsOps: OpTable = createPrefsOps(realDeps)
