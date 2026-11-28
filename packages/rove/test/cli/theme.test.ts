/**
 * `rove theme <list|add|remove>` (`runThemeSubcommand`). Real filesystem
 * under a per-test ROVE_HOME_DIR tempdir — `userThemesDir()` resolves off
 * that env var (roveStateDir() honours it), so list/add/remove exercise
 * real reads/writes. `fetch` is stubbed for the URL-source branch.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BUNDLED_THEME_JSONS } from "@sma1lboy/rove-core/theme/bundled.ts"
import { resolveThemeSlotHex } from "@sma1lboy/rove-core/theme/hex.ts"
import { loadUserThemes } from "@sma1lboy/rove-core/theme/loader.ts"
import { type MockInstance, afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { runThemeSubcommand } from "../../src/cli/theme.ts"

const VALID_THEME = {
  defs: { bg: "#000000", fg: "#ffffff" },
  theme: {
    background: "bg",
    foreground: "fg",
  },
}

let home: string
let originalHome: string | undefined
let outSpy: MockInstance<typeof process.stdout.write>
let errSpy: MockInstance<typeof process.stderr.write>
let exitSpy: MockInstance<typeof process.exit>

function themesDir(): string {
  return join(home, ".rove", "themes")
}

beforeEach(() => {
  originalHome = process.env.ROVE_HOME_DIR
  home = mkdtempSync(join(tmpdir(), "rove-theme-"))
  process.env.ROVE_HOME_DIR = home

  outSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true)
  errSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true)
  exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
    throw new Error(`exit ${code}`)
  }) as never)
})

afterEach(() => {
  if (originalHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = originalHome
  rmSync(home, { recursive: true, force: true })
  outSpy.mockRestore()
  errSpy.mockRestore()
  exitSpy.mockRestore()
  vi.unstubAllGlobals()
})

function out(): string {
  return outSpy.mock.calls.map((c) => String(c[0])).join("")
}
function err(): string {
  return errSpy.mock.calls.map((c) => String(c[0])).join("")
}

describe("runThemeSubcommand list", () => {
  it("lists a user theme, flagging one that overrides a bundled name", async () => {
    const dir = themesDir()
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "my-theme.json"), '{"theme":{}}', "utf8")
    writeFileSync(join(dir, "claude.json"), '{"theme":{}}', "utf8")
    await runThemeSubcommand(["list"])
    const text = out()
    expect(text).toContain("my-theme")
    expect(text).toContain("claude (overrides built-in)")
  })

  it("installs a package directory, lists it beside a broken one, and removes it", async () => {
    const src = join(home, "cards")
    mkdirSync(src, { recursive: true })
    writeFileSync(join(src, "theme.json"), '{"extends":"claude","layout":{"frame":"cards"}}', "utf8")
    await runThemeSubcommand(["add", src])
    mkdirSync(join(themesDir(), "bad"), { recursive: true })
    writeFileSync(join(themesDir(), "bad", "theme.json"), '{"theme":{},"layout":{"frame":"round"}}', "utf8")

    await runThemeSubcommand(["list"])
    expect(out()).toMatch(/cards {2}\[package\]/)
    expect(out()).toMatch(/bad {2}\[broken\].*layout\.frame/)

    await runThemeSubcommand(["remove", "cards"])
    expect(existsSync(join(themesDir(), "cards"))).toBe(false)
  })

  // `theme list` must name every bundled theme, not a copy of the list that
  // happened to be true when it was written. Hand-mirroring the names leaves
  // two files and a "keep in sync" comment as the only thing holding them
  // together. This asserts against the map that owns the JSON imports, so
  // adding a bundled
  // theme without the CLI picking it up fails here.
  it("lists every bundled theme in the canonical map", async () => {
    await runThemeSubcommand(["list"])
    const text = out()
    expect(Object.keys(BUNDLED_THEME_JSONS).filter((name) => !text.includes(name))).toEqual([])
  })
})

describe("runThemeSubcommand add (local path)", () => {
  it("installs a valid theme from a local file, defaulting the name to the basename", async () => {
    const src = join(home, "mytheme.json")
    writeFileSync(src, JSON.stringify(VALID_THEME), "utf8")
    await runThemeSubcommand(["add", src])
    const dest = join(themesDir(), "mytheme.json")
    expect(JSON.parse(readFileSync(dest, "utf8"))).toEqual(VALID_THEME)
    expect(out()).toContain(`installed theme "mytheme" -> ${dest}`)
  })

  it("--name overrides the default name", async () => {
    const src = join(home, "src.json")
    writeFileSync(src, JSON.stringify(VALID_THEME), "utf8")
    await runThemeSubcommand(["add", src, "--name", "custom"])
    expect(readFileSync(join(themesDir(), "custom.json"), "utf8")).toContain('"bg"')
  })

  it("refuses to overwrite an existing theme without --force", async () => {
    const src = join(home, "src.json")
    writeFileSync(src, JSON.stringify(VALID_THEME), "utf8")
    await runThemeSubcommand(["add", src, "--name", "dup"])
    await expect(runThemeSubcommand(["add", src, "--name", "dup"])).rejects.toThrow("exit 1")
    expect(err()).toContain("already exists (pass --force to overwrite)")
  })

  it("--force overwrites an existing theme", async () => {
    const src = join(home, "src.json")
    writeFileSync(src, JSON.stringify(VALID_THEME), "utf8")
    await runThemeSubcommand(["add", src, "--name", "dup"])
    await runThemeSubcommand(["add", src, "--name", "dup", "--force"])
    expect(out()).toContain('installed theme "dup"')
  })

  it("fails with exit 1 on a schema-invalid theme", async () => {
    const src = join(home, "invalid.json")
    writeFileSync(src, JSON.stringify({ nope: true }), "utf8")
    await expect(runThemeSubcommand(["add", src])).rejects.toThrow("exit 1")
    expect(err()).toContain("not a valid Rove theme")
  })

  it("rejects an invalid theme name", async () => {
    const src = join(home, "src.json")
    writeFileSync(src, JSON.stringify(VALID_THEME), "utf8")
    await expect(runThemeSubcommand(["add", src, "--name", "bad name!"])).rejects.toThrow("exit 1")
    expect(err()).toContain("invalid theme name")
  })
})

describe("runThemeSubcommand add (terminal color scheme)", () => {
  function installed(name: string) {
    const found = loadUserThemes().find((t) => t.name === name)
    if (!found) throw new Error(`theme ${name} did not load`)
    return (slot: string) => resolveThemeSlotHex(found.theme, slot)
  }

  it("turns a `key = value` scheme with a palette into a theme the TUI loads", async () => {
    const src = join(home, "Night Owl.conf")
    writeFileSync(
      src,
      [
        "# a scheme",
        "background = #011627",
        "foreground = d6deeb",
        "palette = 1=#ef5350",
        "palette = 2=#22da6e",
        "palette = 4=#82aaff",
        "palette = 12=#5ca7e4",
      ].join("\n"),
      "utf8",
    )
    await runThemeSubcommand(["add", src, "--name", "night"])
    expect(out()).toContain('installed theme "night" from a terminal color scheme')
    const slot = installed("night")
    expect(slot("background")).toBe("#011627")
    expect(slot("text")).toBe("#d6deeb")
    expect(slot("error")).toBe("#ef5350")
    expect(slot("diffAdded")).toBe("#22da6e")
    expect(slot("primary")).toBe("#82aaff")
  })

  it("reads `colorN value` lines, names the theme after the file without its extension, and leaves unset hues out", async () => {
    const src = join(home, "paper.conf")
    writeFileSync(src, "background #f2eede\nforeground #000000\ncolor1 #cc3e28 # red\n", "utf8")
    await runThemeSubcommand(["add", src])
    const slot = installed("paper")
    expect(slot("error")).toBe("#cc3e28")
    // No blue in the file: primary is absent and the theme's fallback (text) applies.
    expect(slot("primary")).toBeNull()
    expect(slot("backgroundPanel")).not.toBe(slot("background"))
  })

  it("reads `*.key: value` resource lines", async () => {
    const src = join(home, "res")
    writeFileSync(src, "! comment\n*.background: #1d1f21\n*.foreground: #c5c8c6\n*.color4: #81a2be\n", "utf8")
    await runThemeSubcommand(["add", src])
    expect(installed("res")("primary")).toBe("#81a2be")
  })

  it("refuses a file that is neither a theme JSON nor a scheme", async () => {
    const src = join(home, "notes.txt")
    writeFileSync(src, "just some notes\nnothing here\n", "utf8")
    await expect(runThemeSubcommand(["add", src])).rejects.toThrow("exit 1")
    expect(err()).toContain("neither a Rove theme JSON nor a terminal color scheme")
  })

  it("imports Alacritty TOML and WezTerm Lua files via `add` and activates when --use is passed", async () => {
    const alacritty = join(home, "alacritty.toml")
    writeFileSync(
      alacritty,
      '[font.normal]\nfamily = "Fira Code"\n[colors.primary]\nbackground = "#1e1e2e"\nforeground = "#cdd6f4"\n[colors.cursor]\ncursor = "#f5e0dc"\n',
      "utf8",
    )
    await runThemeSubcommand(["add", alacritty, "--use"])
    expect(out()).toContain('installed theme "alacritty" from a terminal color scheme (active)')
    const loaded = loadUserThemes().find((t) => t.name === "alacritty")
    expect(loaded?.theme.fontFamily).toBe("Fira Code")
    expect(resolveThemeSlotHex(loaded!.theme, "cursor")).toBe("#f5e0dc")

    const wezterm = join(home, "nord.lua")
    writeFileSync(
      wezterm,
      'return { colors = { background = "#2e3440", foreground = "#d8dee9", cursor_bg = "#88c0d0", ansi = { "#3b4252", "#bf616a" } } }\n',
      "utf8",
    )
    await runThemeSubcommand(["add", wezterm])
    expect(installed("nord")("cursor")).toBe("#88c0d0")
    expect(installed("nord")("error")).toBe("#bf616a")
  })
})

describe("runThemeSubcommand import", () => {
  let origXdg: string | undefined

  beforeEach(() => {
    origXdg = process.env.XDG_CONFIG_HOME
    process.env.XDG_CONFIG_HOME = join(home, "xdg")
  })

  afterEach(() => {
    if (origXdg === undefined) Reflect.deleteProperty(process.env, "XDG_CONFIG_HOME")
    else process.env.XDG_CONFIG_HOME = origXdg
  })

  it("detects, lists, and imports a local Kitty config", async () => {
    const kittyDir = join(home, "xdg", "kitty")
    mkdirSync(kittyDir, { recursive: true })
    writeFileSync(
      join(kittyDir, "kitty.conf"),
      "font_family JetBrains Mono\nbackground #1a1b26\nforeground #c0caf5\ncursor #c0caf5\ncolor4 #7aa2f7\n",
      "utf8",
    )
    await runThemeSubcommand(["import", "--list"])
    expect(out()).toContain("kitty")
    expect(out()).toContain('font="JetBrains Mono"')

    await runThemeSubcommand(["import", "kitty"])
    expect(out()).toContain('imported theme "kitty" from Kitty')
    expect(out()).toContain("(active)")
    const loaded = loadUserThemes().find((t) => t.name === "kitty")
    expect(loaded?.theme.fontFamily).toBe("JetBrains Mono")
    expect(resolveThemeSlotHex(loaded!.theme, "primary")).toBe("#7aa2f7")
  })
})

describe("runThemeSubcommand add (URL source)", () => {
  it("fetches, validates, and installs from an http(s) URL, naming from the URL basename", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: () => Promise.resolve(JSON.stringify(VALID_THEME)),
    })
    vi.stubGlobal("fetch", fetchMock)
    await runThemeSubcommand(["add", "https://example.com/themes/cool.json?token=abc"])
    expect(fetchMock).toHaveBeenCalledWith("https://example.com/themes/cool.json?token=abc")
    expect(readFileSync(join(themesDir(), "cool.json"), "utf8")).toContain('"bg"')
  })

  it("fails with exit 1 on a non-OK HTTP response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404, statusText: "Not Found" }))
    await expect(runThemeSubcommand(["add", "https://example.com/x.json"])).rejects.toThrow("exit 1")
    expect(err()).toContain("HTTP 404 Not Found")
  })
})

describe("runThemeSubcommand remove", () => {
  it("removes a user theme", async () => {
    mkdirSync(themesDir(), { recursive: true })
    writeFileSync(join(themesDir(), "gone.json"), "{}", "utf8")
    await runThemeSubcommand(["remove", "gone"])
    expect(out()).toContain('removed theme "gone"')
    expect(() => readFileSync(join(themesDir(), "gone.json"), "utf8")).toThrow()
  })

  it("refuses to remove a bundled theme name", async () => {
    await expect(runThemeSubcommand(["remove", "claude"])).rejects.toThrow("exit 1")
    expect(err()).toContain("is a built-in theme and cannot be removed")
  })

  /**
   * `join()` resolves `..`, so a theme name is a relative path unless
   * something says otherwise. `add` validated its name from the start; `remove`
   * went straight from the argument to `unlinkSync`, so
   * `rove theme remove '../../precious/notes'` printed `removed theme` and
   * deleted a file two directories outside the themes dir. The `BUNDLED_NAMES`
   * check it did have only answers a different question.
   */
  it("refuses a name that escapes the themes directory", async () => {
    mkdirSync(join(home, "precious"), { recursive: true })
    const outside = join(home, "precious", "notes.json")
    writeFileSync(outside, '{"secret":"keep me"}', "utf8")

    await expect(runThemeSubcommand(["remove", "../../precious/notes"])).rejects.toThrow("exit 1")
    expect(err()).toContain('invalid theme name "../../precious/notes"')
    expect(readFileSync(outside, "utf8")).toBe('{"secret":"keep me"}')
  })
})
