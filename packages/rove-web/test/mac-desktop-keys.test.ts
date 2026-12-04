import { describe, expect, test } from "bun:test"
import { RoveKeymap } from "@sma1lboy/rove-client/keys/keybindings-table.ts"
import { applyMacDesktopKeymap, macDesktopText } from "@sma1lboy/rove-client/keys/mac-desktop-keys.ts"

const macKeymap = () => {
  const rows = RoveKeymap.map((row) => ({ ...row, keys: [...row.keys], hint: row.hint && { ...row.hint } }))
  applyMacDesktopKeymap(rows)
  return rows
}

const overlap = (a: string, b: string) => a === b || a === "global" || b === "global"
const LIVE_GATED_PAIR = new Set(["chat.tab.close", "workspace.split.close"])

describe("the macOS desktop keymap", () => {
  test("takes Command for every direct ctrl chord, keeps ctrl+c, drops ctrl+q and opens search on cmd+k", () => {
    const rows = macKeymap()
    const ctrl = rows.flatMap((row) => row.keys.filter((chord) => chord.startsWith("ctrl+") && chord !== "ctrl+c"))
    expect(ctrl).toEqual([])
    expect(rows.find((row) => row.id === "palette.open")?.keys).toEqual(["cmd+k"])
    expect(rows.find((row) => row.id === "chat.tab.close")?.keys).toEqual(["cmd+w"])
    expect(rows.find((row) => row.id === "workspace.split.down")?.hint?.keys).toBe("cmd+=")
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
})
