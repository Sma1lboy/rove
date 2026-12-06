import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Terminal as HeadlessTerminal } from "@xterm/headless"
import { describe, expect, it } from "vitest"
import {
  DEFAULT_DARK_XTERM_THEME,
  DEFAULT_LIGHT_XTERM_THEME,
  createHarnessThemeWatcher,
  readHarnessTheme,
} from "../pty-theme.mjs"
import {
  DEFAULT_HARNESS_THEME_SNAPSHOT,
  parseHarnessThemeSnapshot,
  resolveEffectiveHarnessTheme,
  wireColorSchemeProtocol,
} from "../src/lib/harness-theme.ts"

function writeState(home: string, state: Record<string, unknown>): void {
  const dir = join(home, ".config", "rove")
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "state.json"), JSON.stringify(state))
}

function makeHome(): string {
  return mkdtempSync(join(tmpdir(), "pty-theme-"))
}

describe("readHarnessTheme", () => {
  it("defaults to claude dark when state.json is absent", () => {
    const home = makeHome()
    const snapshot = readHarnessTheme({ ROVE_HOME_DIR: home })
    expect(snapshot.mode).toBe("dark")
    expect(snapshot.dark.background).toBe("#141413")
    expect(snapshot.dark.foreground).toBe("#eae7df")
    expect(snapshot.light.background).toBe("#faf9f5")
    expect(snapshot.light.foreground).toBe("#1a1917")
    expect(snapshot.light.black).toBe("#1a1917")
  })

  it("reads themeMode and per-mode bundled themes from state.json", () => {
    const home = makeHome()
    writeState(home, {
      themeMode: "light",
      "theme.light": "skylight",
      "theme.dark": "tokyonight",
    })
    const snapshot = readHarnessTheme({ ROVE_HOME_DIR: home })
    expect(snapshot.mode).toBe("light")
    expect(snapshot.light.background).toBe("#fafbfc")
    expect(snapshot.dark.background).toBe("#1a1b26")
  })

  it("resolves user theme files and theme packages with extends", () => {
    const home = makeHome()
    const themesDir = join(home, ".rove", "themes")
    mkdirSync(join(themesDir, "paper-pack"), { recursive: true })
    writeFileSync(
      join(themesDir, "custom.json"),
      JSON.stringify({
        theme: {
          background: { dark: "#101218", light: "#fefdf8" },
          text: { dark: "#f0f2f8", light: "#111216" },
        },
      }),
    )
    writeFileSync(
      join(themesDir, "paper-pack", "theme.json"),
      JSON.stringify({
        extends: "claude",
        theme: {
          background: { dark: "#111111", light: "#fffef9" },
        },
      }),
    )
    writeState(home, {
      themeMode: "auto",
      "theme.light": "paper-pack",
      "theme.dark": "custom",
    })
    const snapshot = readHarnessTheme({ ROVE_HOME_DIR: home })
    expect(snapshot.mode).toBe("auto")
    expect(snapshot.light.background).toBe("#fffef9")
    expect(snapshot.light.foreground).toBe("#1a1917")
    expect(snapshot.dark.background).toBe("#101218")
    expect(snapshot.dark.foreground).toBe("#f0f2f8")
  })

  it("reads updated state through createHarnessThemeWatcher", () => {
    const home = makeHome()
    writeState(home, { themeMode: "dark" })
    const watcher = createHarnessThemeWatcher({
      env: { ROVE_HOME_DIR: home },
      debounceMs: 20,
    })
    try {
      expect(watcher.read().mode).toBe("dark")
      writeState(home, { themeMode: "light" })
      expect(watcher.read().mode).toBe("light")
    } finally {
      watcher.close()
    }
  })
})

describe("resolveEffectiveHarnessTheme", () => {
  it("picks light or dark from explicit mode and follows prefersDark for auto", () => {
    const light = resolveEffectiveHarnessTheme(
      { ...DEFAULT_HARNESS_THEME_SNAPSHOT, mode: "light" },
      true,
      { transparent: false },
    )
    expect(light.effectiveMode).toBe("light")
    expect(light.pageBackground).toBe(DEFAULT_LIGHT_XTERM_THEME.background)
    expect(light.xtermTheme.background).toBe(DEFAULT_LIGHT_XTERM_THEME.background)

    const autoLight = resolveEffectiveHarnessTheme(
      { ...DEFAULT_HARNESS_THEME_SNAPSHOT, mode: "auto" },
      false,
      { transparent: false },
    )
    expect(autoLight.effectiveMode).toBe("light")
    expect(autoLight.pageBackground).toBe(DEFAULT_LIGHT_XTERM_THEME.background)

    const autoDark = resolveEffectiveHarnessTheme(
      { ...DEFAULT_HARNESS_THEME_SNAPSHOT, mode: "auto" },
      true,
      { transparent: false },
    )
    expect(autoDark.effectiveMode).toBe("dark")
    expect(autoDark.pageBackground).toBe(DEFAULT_DARK_XTERM_THEME.background)
  })

  it("honors explicit hostBackground and transparent overrides", () => {
    const overridden = resolveEffectiveHarnessTheme(
      { ...DEFAULT_HARNESS_THEME_SNAPSHOT, mode: "light" },
      false,
      { transparent: true, hostBackground: "#223344" },
    )
    expect(overridden.pageBackground).toBe("#223344")
    expect(overridden.xtermTheme.background).toBe("#223344")
    expect(overridden.xtermTheme.foreground).toBe(
      DEFAULT_LIGHT_XTERM_THEME.foreground,
    )
  })

  it("validates snapshots with parseHarnessThemeSnapshot", () => {
    expect(parseHarnessThemeSnapshot(null)).toBeNull()
    expect(parseHarnessThemeSnapshot({ mode: "bogus" })).toBeNull()
    expect(parseHarnessThemeSnapshot(DEFAULT_HARNESS_THEME_SNAPSHOT)).toEqual(
      DEFAULT_HARNESS_THEME_SNAPSHOT,
    )
  })
})

describe("wireColorSchemeProtocol", () => {
  it("answers DECRQM 2031 / DSR 996 and gates ?997 updates on DECSET 2031", async () => {
    const term = new HeadlessTerminal({
      cols: 80,
      rows: 24,
      allowProposedApi: true,
    })
    const replies: string[] = []
    let mode: "dark" | "light" = "dark"
    const protocol = wireColorSchemeProtocol(
      term,
      () => mode,
      (data) => replies.push(data),
    )
    const write = (seq: string) =>
      new Promise<void>((resolve) => term.write(seq, resolve))
    try {
      protocol.notifyModeChange("light")
      expect(replies).toEqual([])

      await write("\x1b[?2031$p")
      expect(replies).toEqual(["\x1b[?2031;2$y"])

      await write("\x1b[?996n")
      expect(replies.at(-1)).toBe("\x1b[?997;1n")

      await write("\x1b[?2031h")
      await write("\x1b[?2031$p")
      expect(replies.at(-1)).toBe("\x1b[?2031;1$y")

      mode = "light"
      protocol.notifyModeChange("light")
      expect(replies.at(-1)).toBe("\x1b[?997;2n")

      await write("\x1b[?2031l")
      const countBefore = replies.length
      protocol.notifyModeChange("dark")
      expect(replies.length).toBe(countBefore)
    } finally {
      protocol.dispose()
      term.dispose()
    }
  })
})
