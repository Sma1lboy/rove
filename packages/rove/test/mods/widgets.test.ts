import { parseModManifest } from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { describe, expect, it } from "vitest"

const WIDGET = `id = "you.todo"
name = "Todo"
version = "0.1.0"
min_rove_version = "0.9.0"

[[widgets]]
id = "today"
title = "Today"
command = ["node", "read.mjs"]
layout = "layout.json"
[widgets.fields]
left = { type = "number" }
items = { type = "list" }
`

describe("[[widgets]]", () => {
  it("keeps a widget-only mod, and asks before showing text unless the author says otherwise", () => {
    const { manifest } = parseModManifest(WIDGET)
    expect(manifest.widgets[0]?.fields.map((f) => [f.name, f.visibility])).toEqual([
      ["left", "home"],
      ["items", "ask"],
    ])
  })

  it.each([
    ["a title on the Lock Screen", ['"list" }', '"list", visibility = "lock" }'], /cannot be on the Lock Screen/],
    ["a layout outside the mod", ['"layout.json"', '"../layout.json"'], /must be a path inside the mod/],
    ["a newer schema", ['title = "Today"', 'title = "Today"\nschema = 2'], /needs a newer Rove/],
    ["a misspelled key", ['title = "Today"', 'title = "Today"\nmax_age = 5'], /has no key `max_age`/],
  ])("refuses %s", (_name, [from, to], reason) => {
    expect(() => parseModManifest(WIDGET.replace(from as string, to as string))).toThrow(reason)
  })
})
