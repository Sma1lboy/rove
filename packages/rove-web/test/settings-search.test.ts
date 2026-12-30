import { afterEach, describe, expect, test } from "bun:test"
import { filterSettingsEntries } from "@sma1lboy/rove-client/settings/search.ts"
import { locale } from "../src/i18n/index.ts"
import { buildWebSettingsCatalog, searchWebSettings } from "../src/settings/settings-search.ts"
import { SECTION_GROUPS } from "../src/settings/settings-sections.ts"

afterEach(() => {
  locale.set("en")
})

describe("settings search matcher", () => {
  test("empty or whitespace query returns no results", () => {
    const entries = buildWebSettingsCatalog()
    expect(filterSettingsEntries(entries, "")).toEqual([])
    expect(filterSettingsEntries(entries, "   ")).toEqual([])
  })

  test("ranks direct label matches ahead of hint/keyword matches and skips prose-only subsequence noise", () => {
    const entries = [
      {
        id: "prose-noise",
        section: "general",
        sectionLabel: "General",
        label: "Unrelated row",
        hint: "The mac host handles every message eventually.",
      },
      {
        id: "keyword-hit",
        section: "appearance",
        sectionLabel: "Appearance",
        label: "Palette mode",
        keywords: ["theme", "dark"],
      },
      {
        id: "label-hit",
        section: "appearance",
        sectionLabel: "Appearance",
        label: "Theme",
      },
    ] as const
    const hits = filterSettingsEntries(entries, "theme")
    expect(hits.map((h) => h.id)).toEqual(["label-hit", "keyword-hit"])
  })

  test("multi-word queries require every token to match", () => {
    const hits = searchWebSettings("dark mode")
    expect(hits.some((h) => h.id === "appearance.themeMode")).toBe(true)
    expect(hits.every((h) => h.id !== "general.language")).toBe(true)
  })

  test("compact fuzzy matching accepts abbreviations while rejecting scattered label noise", () => {
    expect(searchWebSettings("wktr").some((h) => h.id === "general.worktree")).toBe(true)
    const soundHits = filterSettingsEntries(
      [
        { id: "sound", section: "general", sectionLabel: "General", label: "Sound" },
        { id: "transparent", section: "general", sectionLabel: "General", label: "Transparent background" },
      ],
      "sound",
    )
    expect(soundHits.map((h) => h.id)).toEqual(["sound"])
  })
})

describe("web settings catalog", () => {
  test("finds settings across sections by title, keyword, chord, and dynamic engine name", () => {
    expect(searchWebSettings("scrollback")[0]?.id).toBe("general.scrollback")
    expect(searchWebSettings("worktree")[0]?.id).toBe("general.worktree")
    expect(searchWebSettings("ctrl+t").some((h) => h.section === "keys")).toBe(true)
    expect(searchWebSettings("my-agent", [{ id: "my-agent", name: "My Agent" }])[0]?.id).toBe("engines.item:my-agent")
  })

  test("supports both Chinese and English queries when locale is zh", () => {
    locale.set("zh")
    expect(searchWebSettings("回滚").some((h) => h.id === "general.scrollback")).toBe(true)
    expect(searchWebSettings("scrollback").some((h) => h.id === "general.scrollback")).toBe(true)
  })

  test("every catalog item targets a valid Settings section", () => {
    const valid = new Set<string>(SECTION_GROUPS.flatMap((g) => g.sections))
    const entries = buildWebSettingsCatalog([{ id: "sample", name: "Sample" }])
    expect(entries.length).toBeGreaterThan(20)
    expect(entries.every((e) => valid.has(e.section))).toBe(true)
  })

  test("search shows no hint that the settings page no longer shows", () => {
    const entries = buildWebSettingsCatalog()
    const hint = (id: string) => entries.find((entry) => entry.id === id)?.hint
    for (const id of [
      "general.worktree",
      "general.termEngine",
      "appearance.monoFont",
      "appearance.uiFont",
      "appearance.focusAccent",
      "appearance.taskColors",
      "appearance.railFold",
      "appearance.railFoldShowsActive",
      "about.updateNotify",
      "about.updateCheck",
    ]) {
      expect(hint(id)).toBeUndefined()
    }
  })

  test("the custom worktree folder lands on the worktree choice that is always shown", () => {
    expect(searchWebSettings("custom worktree").map((hit) => hit.id)).toEqual(["general.worktree"])
    locale.set("zh")
    expect(searchWebSettings("自定义 worktree").map((hit) => hit.id)).toEqual(["general.worktree"])
  })

  test("every search item id is unique within its section", () => {
    const entries = buildWebSettingsCatalog([{ id: "sample", name: "Sample" }], true)
    const seen = new Set<string>()
    for (const entry of entries) {
      const key = `${entry.section}:${entry.id}`
      expect(seen.has(key)).toBe(false)
      seen.add(key)
    }
  })
})
