import { describe, expect, test } from "bun:test"
import { shouldOpenTermEngineModal, terminalSessionCount } from "../src/terminal/term-engine-notice.ts"
import { resolveTermEngine, termScrollbackRows, urlTermEngine } from "../src/terminal/term-engine.ts"

describe("term-engine", () => {
  test("urlTermEngine recognizes ghostty and xterm query overrides", () => {
    expect(urlTermEngine("")).toBeNull()
    expect(urlTermEngine("?term=ghostty")).toBe("ghostty")
    expect(urlTermEngine("?term=ghostty-worker")).toBe("ghostty")
    expect(urlTermEngine("?term=xterm")).toBe("xterm")
    expect(urlTermEngine("?term=unknown")).toBeNull()
  })

  test("resolveTermEngine prefers URL override over saved preference", () => {
    expect(resolveTermEngine("xterm", "")).toBe("xterm")
    expect(resolveTermEngine("ghostty", "")).toBe("ghostty")
    expect(resolveTermEngine("xterm", "?term=ghostty")).toBe("ghostty")
    expect(resolveTermEngine("ghostty", "?term=xterm")).toBe("xterm")
  })

  test("a client loaded through the relay always gets xterm", () => {
    expect(resolveTermEngine("ghostty", "", true)).toBe("xterm")
    expect(resolveTermEngine("xterm", "?term=ghostty", true)).toBe("xterm")
  })

  test("termScrollbackRows clamps URL override between 100 and 100000", () => {
    expect(termScrollbackRows(5000, "")).toBe(5000)
    expect(termScrollbackRows(1000, "?scrollback=100000")).toBe(100_000)
    expect(termScrollbackRows(1000, "?scrollback=999999")).toBe(100_000)
    expect(termScrollbackRows(1000, "?scrollback=10")).toBe(100)
    expect(termScrollbackRows(1000, "?scrollback=abc")).toBe(1000)
  })

  test("shouldOpenTermEngineModal opens once for existing sessions on ghostty when no dialog is open", () => {
    expect(shouldOpenTermEngineModal(true, 2, "ghostty", false, true)).toBe(true)
    expect(shouldOpenTermEngineModal(true, 2, "ghostty", true, true)).toBe(false)
    expect(shouldOpenTermEngineModal(false, 2, "ghostty", false, true)).toBe(false)
    expect(shouldOpenTermEngineModal(true, 0, "ghostty", false, true)).toBe(false)
    expect(shouldOpenTermEngineModal(true, undefined, "ghostty", false, true)).toBe(false)
    expect(shouldOpenTermEngineModal(true, 2, "xterm", false, true)).toBe(false)
    expect(shouldOpenTermEngineModal(true, 2, "ghostty", false, false)).toBe(false)
  })

  test("someone who only has bots is not asked about the terminal renderer", () => {
    const bots = [{ connector: "bot" }, { connector: "bot" }]
    expect(shouldOpenTermEngineModal(true, terminalSessionCount(bots), "ghostty", false, true)).toBe(false)
    expect(shouldOpenTermEngineModal(true, terminalSessionCount([...bots, {}]), "ghostty", false, true)).toBe(true)
    expect(terminalSessionCount(undefined)).toBeUndefined()
  })
})
