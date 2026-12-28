import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseModManifest, readModManifest, supportsPlatform } from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { describe, expect, it } from "vitest"

const VALID = `
id = "example.notify"
name = "Notify"
version = "0.1.0"
min_rove_version = "0.8.0"
description = "Desktop notifications"
platforms = ["macos", "linux"]

[[build]]
command = ["bun", "install"]

[[startup]]
command = ["bun", "restore.ts"]

[[actions]]
id = "test"
title = "Send a test notification"
command = ["bun", "send.ts"]

[[events]]
on = "agent.turn-complete"
command = ["bun", "notify.ts"]
`

describe("parseModManifest", () => {
  it("takes an icon inside the mod and refuses one outside it", () => {
    expect(
      parseModManifest(`${VALID}`.replace('name = "Notify"', 'name = "Notify"\nicon = "art/icon.svg"')).manifest.icon,
    ).toBe("art/icon.svg")
    expect(() => parseModManifest(VALID.replace('name = "Notify"', 'name = "Notify"\nicon = "../secret.svg"'))).toThrow(
      "icon must be an .svg path inside the mod",
    )
  })

  it("parses a full manifest", () => {
    const { manifest, warnings } = parseModManifest(VALID)
    expect(manifest.id).toBe("example.notify")
    expect(manifest.minRoveVersion).toBe("0.8.0")
    expect(manifest.build[0]?.command).toEqual(["bun", "install"])
    expect(manifest.startup).toHaveLength(1)
    expect(manifest.actions[0]).toMatchObject({ id: "test", title: "Send a test notification" })
    expect(manifest.events[0]?.on).toBe("agent.turn-complete")
    expect(warnings).toEqual([])
  })

  it("rejects a manifest missing id or name", () => {
    expect(() => parseModManifest('name = "x"\nversion = "1.0.0"\nmin_rove_version = "0.1.0"')).toThrow(/`id`/)
    expect(() => parseModManifest('id = "x"\nversion = "1.0.0"\nmin_rove_version = "0.1.0"')).toThrow(/`name`/)
  })

  it("rejects invalid TOML with a labeled error", () => {
    expect(() => parseModManifest("id = ")).toThrow(/invalid TOML/)
  })

  it("rejects dots in action ids and duplicate action ids", () => {
    const base = 'id = "p"\nname = "P"\nversion = "1.0.0"\nmin_rove_version = "0.1.0"\n'
    expect(() => parseModManifest(`${base}[[actions]]\nid = "a.b"\ntitle = "T"\ncommand = ["true"]`)).toThrow(
      /may not contain dots/,
    )
    expect(() =>
      parseModManifest(
        `${base}[[actions]]\nid = "a"\ntitle = "T"\ncommand = ["true"]\n[[actions]]\nid = "a"\ntitle = "T2"\ncommand = ["true"]`,
      ),
    ).toThrow(/duplicate action id/)
  })

  it("warns on unknown event names and missing platforms", () => {
    const { warnings } = parseModManifest(
      'id = "p"\nname = "P"\nversion = "1.0.0"\nmin_rove_version = "0.1.0"\n[[events]]\non = "no.such"\ncommand = ["true"]',
    )
    expect(warnings.some((w) => w.includes("unknown event"))).toBe(true)
    expect(warnings.some((w) => w.includes("platforms"))).toBe(true)
  })

  it("parses [[panes]] and warns on unsupported placement", () => {
    const base = 'id = "p"\nname = "P"\nversion = "1.0.0"\nmin_rove_version = "0.1.0"\nplatforms = ["macos"]\n'
    const { manifest, warnings } = parseModManifest(
      `${base}[[panes]]\nid = "git"\ntitle = "lazygit"\ncommand = ["lazygit"]\nplacement = "overlay"`,
    )
    expect(manifest.panes[0]).toMatchObject({ id: "git", title: "lazygit", command: ["lazygit"], placement: "split" })
    expect(warnings.some((w) => w.includes("placement"))).toBe(true)
    const tab = parseModManifest(`${base}[[panes]]\nid = "b"\ntitle = "B"\ncommand = ["true"]\nplacement = "tab"`)
    expect(tab.manifest.panes[0]?.placement).toBe("tab")
    expect(tab.warnings.some((w) => w.includes("placement"))).toBe(false)
    expect(() => parseModManifest(`${base}[[panes]]\nid = "a.b"\ntitle = "T"\ncommand = ["true"]`)).toThrow(
      /may not contain dots/,
    )
  })

  it("rejects a command that is not an argv array", () => {
    expect(() =>
      parseModManifest(
        'id = "p"\nname = "P"\nversion = "1.0.0"\nmin_rove_version = "0.1.0"\n[[startup]]\ncommand = "sh run.sh"',
      ),
    ).toThrow(/argv/)
  })
})

describe("[[pages]]", () => {
  const withPage = (entry: string) => `${VALID}\n[[pages]]\nid = "board"\ntitle = "Board"\nentry = "${entry}"\n`

  it("parses a page, defaulting its rail order after the built-in pages", () => {
    expect(parseModManifest(withPage("ui/page.tsx")).manifest.pages).toEqual([
      { id: "board", title: "Board", entry: "ui/page.tsx", order: 100 },
    ])
  })

  it("refuses an entry outside the mod: the TUI would import it", () => {
    expect(() => parseModManifest(withPage("../elsewhere/page.tsx"))).toThrow(/inside the mod/)
    expect(() => parseModManifest(withPage("/etc/page.tsx"))).toThrow(/inside the mod/)
  })
})

describe("mod manifest filenames", () => {
  const body = 'id = "p"\nname = "P"\nversion = "1.0.0"\nmin_rove_version = "0.1.0"\nplatforms = ["linux"]'

  it("falls back to rove-mod.toml and prefers Rove when both exist", () => {
    const root = mkdtempSync(join(tmpdir(), "rove-manifest-compat-"))
    writeFileSync(join(root, "rove-mod.toml"), body.replace('id = "p"', 'id = "legacy"'))
    expect(readModManifest(root).manifest.id).toBe("legacy")
    writeFileSync(join(root, "rove-mod.toml"), body)
    expect(readModManifest(root).manifest.id).toBe("p")
  })
})

describe("platform helpers", () => {
  it("item-level platforms override the manifest list", () => {
    const manifest = { platforms: ["macos" as const] }
    expect(supportsPlatform({}, manifest, "macos")).toBe(true)
    expect(supportsPlatform({}, manifest, "linux")).toBe(false)
    expect(supportsPlatform({ platforms: ["linux"] }, manifest, "linux")).toBe(true)
    expect(supportsPlatform({}, {}, undefined)).toBe(true)
  })
})

describe("settings + file handlers", () => {
  const base = 'id = "p"\nname = "P"\nversion = "1.0.0"\nmin_rove_version = "0.1.0"\nplatforms = ["macos"]\n'

  it("parses [[settings]] with types, options, defaults", () => {
    const { manifest } = parseModManifest(
      `${base}[[settings]]\nkey = "K_MODE"\nlabel = "Mode"\ntype = "enum"\noptions = ["a", "b"]\ndefault = "a"\n[[settings]]\nkey = "K_ON"\nlabel = "On"\ntype = "boolean"`,
    )
    expect(manifest.settings).toEqual([
      { key: "K_MODE", label: "Mode", type: "enum", options: ["a", "b"], default: "a" },
      { key: "K_ON", label: "On", type: "boolean" },
    ])
  })

  it("stores a TOML boolean or number default as the string it is stored as", () => {
    const settings = (toml: string) => parseModManifest(`${base}${toml}`).manifest.settings
    expect(settings('[[settings]]\nkey = "K_ON"\nlabel = "On"\ntype = "boolean"\ndefault = true')).toEqual([
      { key: "K_ON", label: "On", type: "boolean", default: "1" },
    ])
    expect(settings('[[settings]]\nkey = "K_OFF"\nlabel = "Off"\ntype = "boolean"\ndefault = false')).toEqual([
      { key: "K_OFF", label: "Off", type: "boolean" },
    ])
    expect(settings('[[settings]]\nkey = "K_N"\nlabel = "N"\ntype = "number"\ndefault = 5')).toEqual([
      { key: "K_N", label: "N", type: "number", default: "5" },
    ])
    expect(() => settings('[[settings]]\nkey = "K_X"\nlabel = "X"\ntype = "string"\ndefault = ""')).toThrow(/default/)
  })

  it("rejects an enum setting without options and unknown types", () => {
    expect(() => parseModManifest(`${base}[[settings]]\nkey = "K"\nlabel = "L"\ntype = "enum"`)).toThrow(/options/)
    expect(() => parseModManifest(`${base}[[settings]]\nkey = "K"\nlabel = "L"\ntype = "list"`)).toThrow(/type/)
  })

  it("parses [[file_handlers]] and validates the action + pattern", () => {
    const withAction = `${base}[[actions]]\nid = "open"\ntitle = "O"\ncommand = ["true"]\n`
    const { manifest } = parseModManifest(
      `${withAction}[[file_handlers]]\npattern = "\\\\.(mp4|mov)$"\naction = "open"`,
    )
    expect(manifest.fileHandlers).toEqual([{ pattern: "\\.(mp4|mov)$", action: "open" }])
    expect(() => parseModManifest(`${withAction}[[file_handlers]]\npattern = "x"\naction = "nope"`)).toThrow(
      /unknown action/,
    )
    expect(() => parseModManifest(`${withAction}[[file_handlers]]\npattern = "("\naction = "open"`)).toThrow(
      /valid regex/,
    )
  })

  it("takes a space's placement, and only warns about what it does not know there", () => {
    const space = (extra: string) => parseModManifest(`${VALID}[[spaces]]\nid = "pad"\ntitle = "Pad"\n${extra}`)
    const said = space('placement = ["chat", "sidebar"]')
    expect([said.manifest.spaces[0]?.placement, said.warnings]).toEqual([["sidebar", "chat"], []])
    expect(space("").manifest.spaces[0]).not.toHaveProperty("placement")
    const later = space('placement = ["corner"]\nfrom_later = 1')
    expect(later.manifest.spaces[0]).toMatchObject({ id: "pad", title: "Pad" })
    expect(later.manifest.spaces[0]).not.toHaveProperty("placement")
    expect(later.warnings).toEqual([expect.stringContaining("from_later"), expect.stringContaining("corner")])
  })
})
