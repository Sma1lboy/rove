import {
  MOD_TREE_MAX_MENU_ENTRIES,
  MOD_TREE_MAX_NODES,
  parseModUiPayload,
  validateModTree,
} from "@sma1lboy/rove-mod-sdk/contract"
import { describe, expect, it } from "vitest"

const counter = {
  type: "box",
  direction: "row",
  gap: 2,
  children: [
    {
      type: "box",
      grow: true,
      border: true,
      tint: true,
      children: [{ type: "text", text: "open", small: true, chip: true }],
    },
    { type: "button", key: "inc", label: "Add one" },
    { type: "text", text: "Count: 3", tone: "info", bold: true },
  ],
}

describe("validateModTree", () => {
  it("checks menu keys, fields and the shared menu entry budget", () => {
    const row = { key: "fast", label: "Fast", checked: true, disabled: false }
    const menu = {
      type: "menu",
      key: "pick",
      label: "Model",
      items: [row],
      other: { key: "custom", label: "Other", placeholder: "ID" },
    }
    expect(validateModTree(menu)).toEqual({ ok: true, tree: menu })
    const catalog = Array.from({ length: MOD_TREE_MAX_MENU_ENTRIES - 1 }, (_, i) => ({ key: String(i), label: "id" }))
    const full = { ...menu, items: catalog }
    expect(validateModTree(full).ok).toBe(true)
    expect(validateModTree({ type: "box", children: [full, { ...menu, key: "second", other: undefined }] }).ok).toBe(
      false,
    )
    for (const bad of [
      { items: [], other: undefined },
      { items: null },
      { items: [row, row] },
      { items: [null] },
      { items: [{ ...row, disabled: 1 }] },
      { items: [{ ...row, checked: "yes" }] },
      { items: [{ ...row, label: "x".repeat(41) }] },
      { other: { ...menu.other, placeholder: 3 } },
      { other: row },
      { key: "custom" },
      { items: [...catalog, row] },
    ])
      expect(validateModTree({ ...menu, ...bad }).ok).toBe(false)
    for (const key of ["fast", "custom", "pick"])
      expect(validateModTree({ type: "box", children: [menu, { type: "input", key }] }).ok).toBe(false)
  })

  it("accepts a tree every host can draw", () => {
    expect(validateModTree(counter)).toEqual({ ok: true, tree: counter })
  })

  it("refuses a prop a host would have to guess at", () => {
    const result = validateModTree({ type: "text", text: "hi", color: "#f00" })
    expect(result).toEqual({ ok: false, error: 'tree: text has no prop "color"' })
  })

  it("refuses an element some host lacks", () => {
    expect(validateModTree({ type: "box", children: [{ type: "svg" }] }).ok).toBe(false)
  })

  it("refuses two buttons on one key, since a press could not tell them apart", () => {
    const tree = {
      type: "box",
      children: [
        { type: "button", key: "x", label: "A" },
        { type: "button", key: "x", label: "B" },
      ],
    }
    expect(validateModTree(tree)).toEqual({ ok: false, error: 'tree.children[1]: duplicate key "x"' })
  })

  it("refuses a tree past the element budget", () => {
    const children = Array.from({ length: MOD_TREE_MAX_NODES }, () => ({ type: "text", text: "." }))
    expect(validateModTree({ type: "box", children }).ok).toBe(false)
  })
})

describe("parseModUiPayload", () => {
  it("drops a pane whose tree is invalid and keeps the rest", () => {
    const panes = parseModUiPayload({
      panes: [
        { plugin: "a", id: "main", title: "A", tree: counter },
        { plugin: "b", id: "main", title: "B", tree: { type: "img" } },
      ],
    })
    expect(panes?.map((p) => p.plugin)).toEqual(["a"])
  })
})
