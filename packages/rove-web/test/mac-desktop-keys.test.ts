import { describe, expect, test } from "bun:test"
import { RoveKeymap } from "@sma1lboy/rove-client/keys/keybindings-table.ts"
import {
  applyMacDesktopKeymap,
  macDesktopOverride,
  macDesktopStoredChord,
  macDesktopText,
} from "@sma1lboy/rove-client/keys/mac-desktop-keys.ts"

const macKeymap = () => {
  const rows = RoveKeymap.map((row) => ({ ...row, keys: [...row.keys], hint: row.hint && { ...row.hint } }))
  applyMacDesktopKeymap(rows)
  return rows
}

const overlap = (a: string, b: string) => a === b || a === "global" || b === "global"
const LIVE_GATED_PAIR = new Set(["chat.tab.close", "workspace.split.close"])
const RENAME_PAIR = new Set(["chat.tab.rename", "workspace.split.rename"])

describe("the macOS desktop keymap", () => {
  test("takes Command for every direct ctrl chord, keeps ctrl+c, drops ctrl+q and opens search on cmd+k", () => {
    const rows = macKeymap()
    const ctrl = rows.flatMap((row) => row.keys.filter((chord) => /^ctrl\+(?!c$|(shift\+)?tab$)/.test(chord)))
    expect(ctrl).toEqual([])
    expect(rows.find((row) => row.id === "palette.open")?.keys).toEqual(["cmd+k"])
    expect(rows.find((row) => row.id === "settings.open")?.keys).toEqual(["cmd+,"])
    expect(rows.find((row) => row.id === "task.new.global")?.keys).toEqual(["cmd+n"])
    expect(rows.find((row) => row.id === "chat.tab.close")?.keys).toEqual(["cmd+w"])
    expect(rows.find((row) => row.id === "workspace.split.down")).toMatchObject({
      keys: ["cmd+shift+d"],
      hint: { keys: "cmd+shift+d" },
    })
    expect(rows.find((row) => row.id === "workspace.split.right")?.keys).toEqual(["cmd+d", "cmd+\\"])
    expect(rows.find((row) => row.id === "app.quit")?.keys).toEqual(["q"])
    expect(rows.find((row) => row.id === "focus.sidebar")).toMatchObject({
      keys: [],
      prefixKeys: ["q"],
      hint: undefined,
    })
    expect(rows.find((row) => row.id === "chat.tab.fork")?.hint?.keys).toBe("ctrl+a c")
  })

  test("puts no two bindings on one Command chord in the same scope", () => {
    const rows = macKeymap()
    const clashes = rows.flatMap((a, i) =>
      rows
        .slice(i + 1)
        .filter((b) => overlap(a.scope, b.scope) && !(LIVE_GATED_PAIR.has(a.id) && LIVE_GATED_PAIR.has(b.id)))
        .filter((b) => !(RENAME_PAIR.has(a.id) && RENAME_PAIR.has(b.id)))
        .flatMap((b) => a.keys.filter((chord) => chord.startsWith("cmd+") && b.keys.includes(chord)))
        .map((chord) => `${a.id} ${chord}`),
    )
    expect(clashes).toEqual([])
  })

  test("rewrites ctrl in copy except the interrupt, paste and the dropped ctrl+q", () => {
    expect(macDesktopText("ctrl+[ ] mode · ctrl+e engine · ctrl+v attach · esc cancel")).toBe(
      "cmd+[ ] mode · cmd+e engine · ctrl+v attach · esc cancel",
    )
    expect(macDesktopText("Hold ctrl — release ctrl+c")).toBe("Hold cmd — release ctrl+c")
    expect(macDesktopText("ctrl+q to focus")).toBe("ctrl+q to focus")
  })

  test("a key recorded with Command is stored as ctrl and shown as Command again", () => {
    expect(["cmd+g", "cmd+shift+g", "cmd+c", "cmd+q", "ctrl+g", "g"].map(macDesktopStoredChord)).toEqual([
      "ctrl+g",
      "ctrl+shift+g",
      "cmd+c",
      "cmd+q",
      "ctrl+g",
      "g",
    ])
    expect(macDesktopOverride({ id: "x", keys: ["ctrl+g"], hint: { keys: "ctrl+g" } })).toEqual({
      id: "x",
      keys: ["cmd+g"],
      hint: { keys: "cmd+g" },
    })
  })

  test("a row whose prefix half alone was changed keeps its Command default", () => {
    const shared = { keys: ["ctrl+p"], hint: { keys: "ctrl+p" } }
    const mac = { keys: ["cmd+k"], hint: { keys: "cmd+k" } }
    expect(
      macDesktopOverride({ id: "palette.open", keys: ["ctrl+p"], prefixKeys: ["y"], hint: shared.hint }, shared, mac),
    ).toEqual({
      id: "palette.open",
      keys: ["cmd+k"],
      prefixKeys: ["y"],
      hint: { keys: "cmd+k" },
    })
  })

  test("every action that only had an F key or a bare key gets a Mac key and keeps the old one", () => {
    const rows = macKeymap()
    const keys = (id: string) => rows.find((row) => row.id === id)?.keys
    expect(keys("help.open")).toEqual(["cmd+/", "f1"])
    expect(keys("chat.tab.rename")).toEqual(["cmd+shift+i", "f2"])
    expect(keys("workspace.split.focus-next")).toEqual(["cmd+alt+down", "f3"])
    expect(keys("focus.next")).toEqual(["cmd+alt+right", "f4"])
    expect(keys("terminal.reset")).toEqual(["cmd+alt+r", "f5"])
    expect(keys("attention.next")).toEqual(["cmd+j", "f7"])
    expect(keys("chat.tab.cycle-next")).toEqual(["cmd+]", "ctrl+tab"])
    expect(keys("chat.tab.cycle-prev")).toEqual(["cmd+[", "ctrl+shift+tab"])
    expect(keys("sidebar.search.enter")).toEqual(["/", "cmd+f"])
    expect(keys("sidebar.delete")).toEqual(["d", "cmd+backspace"])
  })
})
