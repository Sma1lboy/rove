import { grammarHelpSections, groupBindings } from "@sma1lboy/rove-client/keys/help-groups.ts"
import type { RoveBinding } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { describe, expect, it } from "vitest"

describe("groupBindings", () => {
  it("groups by category in declaration order, preserving row order", () => {
    const rows = [
      { id: "a", category: "Global" },
      { id: "b", category: "Tasks" },
      { id: "c", category: "Global" },
      { id: "d", category: "Tasks" },
    ]
    const grouped = groupBindings(rows)
    expect(grouped.map((g) => g.category)).toEqual(["Global", "Tasks"])
    expect(grouped[0]?.rows.map((r) => r.id)).toEqual(["a", "c"])
    expect(grouped[1]?.rows.map((r) => r.id)).toEqual(["b", "d"])
    expect(grouped.flatMap((g) => g.rows)).toHaveLength(rows.length)
  })

  it("returns an empty list for an empty keymap", () => {
    expect(groupBindings([])).toEqual([])
  })
})

describe("grammarHelpSections", () => {
  const rows: RoveBinding[] = [
    {
      id: "help",
      scope: "global",
      keys: ["f1"],
      category: "Global",
      description: "Help",
      presentation: "onePress",
    },
    { id: "local", scope: "sidebar", keys: ["j"], category: "Sidebar", description: "Move" },
    { id: "modified-local", scope: "sidebar", keys: ["ctrl+p"], category: "Sidebar", description: "Filter" },
    { id: "more", scope: "global", keys: [], prefixKeys: ["f"], category: "Global", description: "Fork" },
    { id: "file", scope: "files", keys: ["o"], category: "Files", description: "Open" },
    { id: "doc-only", scope: "sidebar", keys: [], category: "Sidebar", description: "Review", hint: { keys: "v" } },
  ]

  it("teaches focused, one-press, and prefix gestures before other panes", () => {
    const sections = grammarHelpSections(rows, "sidebar", "ctrl+a")
    expect(sections.map((section) => section.kind)).toEqual(["here", "direct", "prefix", "other"])
    expect(sections[0]?.rows.map((row) => row.binding.id)).toEqual(["local", "modified-local", "doc-only"])
    expect(sections[1]?.rows.map((row) => row.binding.id)).toEqual(["help"])
    expect(sections[2]?.rows[0]?.primary).toBe("ctrl+a + f")
    expect(sections[3]?.scope).toBe("files")
  })

  it("advertises the Rove prefix inside the embedded terminal", () => {
    const sections = grammarHelpSections(rows, "terminal", "ctrl+a")
    expect(sections.find((section) => section.kind === "prefix")?.rows.map((row) => row.binding.id)).toEqual(["more"])
  })

  it("uses the live stack snapshot to hide inactive submode bindings", () => {
    const sections = grammarHelpSections(rows, "sidebar", "ctrl+a", {
      direct: new Set(["help", "local"]),
      prefix: new Set(["more"]),
      inputPassthrough: false,
    })
    expect(sections.find((section) => section.kind === "here")?.rows.map((row) => row.binding.id)).toEqual(["local"])
    expect(sections.find((section) => section.kind === "direct")?.rows.map((row) => row.binding.id)).toEqual(["help"])
    expect(sections.find((section) => section.kind === "prefix")?.rows.map((row) => row.binding.id)).toEqual(["more"])
    expect(sections.flatMap((section) => section.rows).some((row) => row.binding.id === "modified-local")).toBe(false)
    expect(sections.some((section) => section.kind === "other" && section.scope === "sidebar")).toBe(false)
  })

  it("keeps an unreachable doc-only row out of HERE and lists it once its owner registers", () => {
    const hidden = grammarHelpSections(rows, "sidebar", "ctrl+a", {
      direct: new Set(["help", "local"]),
      prefix: new Set(),
      inputPassthrough: false,
    })
    expect(hidden.flatMap((section) => section.rows).some((row) => row.binding.id === "doc-only")).toBe(false)

    const shown = grammarHelpSections(rows, "sidebar", "ctrl+a", {
      direct: new Set(["help", "local", "doc-only"]),
      prefix: new Set(),
      inputPassthrough: false,
    })
    const here = shown.find((section) => section.kind === "here")
    expect(here?.rows.map((row) => row.binding.id)).toEqual(["local", "doc-only"])
    expect(here?.rows.find((row) => row.binding.id === "doc-only")?.primary).toBe("v")
  })
})
