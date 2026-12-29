import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  listPiModels,
  parseCodexModelCatalog,
  parseDevinModelJson,
  parseOmpModelJson,
  parsePiModelTable,
} from "@sma1lboy/rove-core/engine/routing/model-lists.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

describe("parsePiModelTable", () => {
  it("skips the header and keys each row by provider/model, labelled by the bare model", () => {
    const table = [
      "provider    model                      context  max-out  thinking  images",
      "cliproxy    claude-fable-5             1M       128K     yes       yes   ",
      "openai      gpt-5.3-codex-spark        128K     32K      yes       yes   ",
      "",
    ].join("\n")
    expect(parsePiModelTable(table)).toEqual([
      { id: "cliproxy/claude-fable-5", label: "claude-fable-5" },
      { id: "openai/gpt-5.3-codex-spark", label: "gpt-5.3-codex-spark" },
    ])
  })
})

describe("parseOmpModelJson", () => {
  it("reads `selector` as the id and `name` as the label", () => {
    const json = JSON.stringify({
      models: [
        {
          provider: "anthropic",
          id: "claude-opus-4-8",
          selector: "anthropic/claude-opus-4-8",
          name: "Claude Opus 4.8",
        },
        { provider: "x", id: "nameless", selector: "x/nameless" },
        { provider: "bad" },
      ],
    })
    expect(parseOmpModelJson(json)).toEqual([
      { id: "anthropic/claude-opus-4-8", label: "Claude Opus 4.8" },
      { id: "x/nameless" },
    ])
  })

  it("rejects a payload with no models array rather than answering an empty catalog", () => {
    expect(() => parseOmpModelJson("{}")).toThrow(/models/)
  })
})

describe("parseCodexModelCatalog", () => {
  it("lists Codex's own slugs first, then gateway entries grouped by prefix, skipping hidden ones", () => {
    const json = JSON.stringify({
      models: [
        { slug: "gpt-6.3-astra", display_name: "GPT-6.3-Astra", visibility: "list" },
        { slug: "auto/claude-fable-5-2", display_name: "Claude Fable 5.2", visibility: "list" },
        { slug: "claude/claude-opus-5-5", visibility: "list" },
        { slug: "gpt-6-luna", visibility: "list" },
        { slug: "auto/gemini-4-neon", visibility: "list" },
        { slug: "gpt-5.6-sol", visibility: "hide" },
        { slug: "codex/gpt-6.3-astra", visibility: "hide" },
        { display_name: "no slug" },
      ],
    })
    expect(parseCodexModelCatalog(json).map((m) => m.id)).toEqual([
      "gpt-6.3-astra",
      "gpt-6-luna",
      "auto/claude-fable-5-2",
      "auto/gemini-4-neon",
      "claude/claude-opus-5-5",
    ])
    expect(parseCodexModelCatalog(json)[0]).toEqual({ id: "gpt-6.3-astra", label: "GPT-6.3-Astra" })
  })

  it("rejects an unexpected shape so the caller falls back to the built-in list", () => {
    expect(() => parseCodexModelCatalog("[]")).toThrow(/models/)
    expect(() => parseCodexModelCatalog(JSON.stringify({ models: [{ slug: "x", visibility: "hide" }] }))).toThrow(
      /empty/,
    )
  })
})

describe("listPiModels", () => {
  const before = { PATH: process.env.PATH, ROVE_HOME_DIR: process.env.ROVE_HOME_DIR }
  let binDir = ""

  function fakePi(model: string, mtimeSeconds: number): void {
    const script = `#!/bin/sh\nprintf 'provider model\\np ${model}\\n'\n`
    writeFileSync(join(binDir, "pi"), script, { mode: 0o755 })
    chmodSync(join(binDir, "pi"), 0o755)
    utimesSync(join(binDir, "pi"), mtimeSeconds, mtimeSeconds)
  }

  beforeEach(() => {
    binDir = mkdtempSync(join(tmpdir(), "rove-pi-bin-"))
    process.env.PATH = `${binDir}:${before.PATH ?? ""}`
    process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-pi-home-"))
  })

  afterEach(() => {
    process.env.PATH = before.PATH
    process.env.ROVE_HOME_DIR = before.ROVE_HOME_DIR
  })

  it("answers from the cache until the binary changes", async () => {
    fakePi("m1", 1_700_000_000)
    expect(await listPiModels()).toEqual([{ id: "p/m1", label: "m1" }])

    fakePi("m2", 1_700_000_000)
    expect(await listPiModels()).toEqual([{ id: "p/m1", label: "m1" }])

    fakePi("m2", 1_700_000_100)
    expect(await listPiModels()).toEqual([{ id: "p/m2", label: "m2" }])
  })

  it("does not cache a failed probe as an empty catalog", async () => {
    writeFileSync(join(binDir, "pi"), "#!/bin/sh\nexit 3\n", { mode: 0o755 })
    chmodSync(join(binDir, "pi"), 0o755)
    await expect(listPiModels()).rejects.toThrow()
    await expect(listPiModels()).rejects.toThrow()
  })

  it("asks a CLI that hangs once: callers waiting together share the run, later ones are refused at once, a model menu asks again, and a list once known outlives a hang", async () => {
    const runs = join(binDir, "runs")
    writeFileSync(
      join(binDir, "pi"),
      `#!/bin/sh\necho run >> "${runs}"\n[ -f "${binDir}/signed-in" ] || exec sleep 60\necho p m1\n`,
      { mode: 0o755 },
    )
    chmodSync(join(binDir, "pi"), 0o755)
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    try {
      const together = Promise.allSettled([listPiModels(), listPiModels()])
      while (!existsSync(runs) || readFileSync(runs, "utf8") !== "run\n")
        await new Promise((turn) => setImmediate(turn))
      await vi.advanceTimersByTimeAsync(15_000)
      expect((await together).map((r) => r.status)).toEqual(["rejected", "rejected"])
      await expect(listPiModels()).rejects.toThrow(/timed out/)
      expect(readFileSync(runs, "utf8")).toBe("run\n")

      writeFileSync(join(binDir, "signed-in"), "")
      await expect(listPiModels()).rejects.toThrow(/timed out/)
      expect(await listPiModels("again")).toEqual([{ id: "p/m1", label: "m1" }])
      expect(await listPiModels()).toEqual([{ id: "p/m1", label: "m1" }])

      rmSync(join(binDir, "signed-in"))
      utimesSync(join(binDir, "pi"), 1_700_000_200, 1_700_000_200)
      expect(await listPiModels("kept")).toEqual([{ id: "p/m1", label: "m1" }])
      const hung = listPiModels()
      while (readFileSync(runs, "utf8") !== "run\nrun\nrun\n") await new Promise((turn) => setImmediate(turn))
      await vi.advanceTimersByTimeAsync(15_000)
      expect(await hung).toEqual([{ id: "p/m1", label: "m1" }])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("parseDevinModelJson", () => {
  it("reads a bare array or a `models` array of strings or objects, labelling by display name", () => {
    expect(parseDevinModelJson(JSON.stringify(["opus", "swe-1-6-fast"]))).toEqual([
      { id: "opus" },
      { id: "swe-1-6-fast" },
    ])
    const json = JSON.stringify({
      models: [{ id: "claude-opus-5-5", display_name: "Claude Opus 5.5" }, { name: "swe-1-6-fast" }, { family: "x" }],
    })
    expect(parseDevinModelJson(json)).toEqual([
      { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
      { id: "swe-1-6-fast" },
    ])
  })

  it("rejects a payload with no models so the caller falls back to the alias list", () => {
    expect(() => parseDevinModelJson("{}")).toThrow(/model/)
  })
})
