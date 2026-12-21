import {
  ClaudeBinaryNotFoundError,
  type BinaryDiscoveryDeps as ClaudeDeps,
  findClaudeBinary,
} from "@sma1lboy/rove-core/engine/adapters/claude-code-local/binary.ts"
import {
  CodexBinaryNotFoundError,
  type BinaryDiscoveryDeps as CodexDeps,
  findCodexBinary,
} from "@sma1lboy/rove-core/engine/adapters/codex-local/binary.ts"
import { describe, expect, it } from "vitest"

function claudeDeps(over: Partial<ClaudeDeps> = {}): ClaudeDeps {
  return {
    fileExists: () => false,
    env: () => undefined,
    home: () => "/home/u",
    which: () => undefined,
    readdir: () => [],
    ...over,
  }
}

function codexDeps(over: Partial<CodexDeps> = {}): CodexDeps {
  return {
    fileExists: () => false,
    env: () => undefined,
    home: () => "/home/u",
    which: () => undefined,
    readdir: () => [],
    ...over,
  }
}

describe("findClaudeBinary", () => {
  it("prefers the which() PATH hit when it exists on disk", async () => {
    const d = claudeDeps({ which: () => "/usr/bin/claude", fileExists: (p) => p === "/usr/bin/claude" })
    expect(await findClaudeBinary(d)).toBe("/usr/bin/claude")
  })

  it("ignores a which() hit that doesn't actually exist on disk, falls through", async () => {
    const d = claudeDeps({
      which: () => "/usr/bin/claude",
      fileExists: (p) => p === "/home/u/.claude/local/claude",
    })
    expect(await findClaudeBinary(d)).toBe("/home/u/.claude/local/claude")
  })

  it("checks NVM_BIN before scanning all nvm versions", async () => {
    const d = claudeDeps({
      env: (n) => (n === "NVM_BIN" ? "/nvm/active/bin" : undefined),
      fileExists: (p) => p === "/nvm/active/bin/claude",
    })
    expect(await findClaudeBinary(d)).toBe("/nvm/active/bin/claude")
  })

  it("scans nvm versions newest-first, numerically (a single-digit major must not shadow newer nodes)", async () => {
    const d = claudeDeps({
      readdir: (p) => (p === "/home/u/.nvm/versions/node" ? ["v8.17.0", "v18.0.0", "v20.0.0", "v16.0.0"] : []),
      fileExists: (p) =>
        p === "/home/u/.nvm/versions/node/v20.0.0/bin/claude" || p === "/home/u/.nvm/versions/node/v8.17.0/bin/claude",
    })
    expect(await findClaudeBinary(d)).toBe("/home/u/.nvm/versions/node/v20.0.0/bin/claude")
  })

  it("falls through to homebrew/system paths", async () => {
    const d = claudeDeps({ fileExists: (p) => p === "/opt/homebrew/bin/claude" })
    expect(await findClaudeBinary(d)).toBe("/opt/homebrew/bin/claude")
  })

  it("falls through to misc per-user install paths last", async () => {
    const d = claudeDeps({ fileExists: (p) => p === "/home/u/.bun/bin/claude" })
    expect(await findClaudeBinary(d)).toBe("/home/u/.bun/bin/claude")
  })

  it("throws ClaudeBinaryNotFoundError listing every checked path when nothing matches", async () => {
    const d = claudeDeps()
    await expect(findClaudeBinary(d)).rejects.toThrow(ClaudeBinaryNotFoundError)
    try {
      await findClaudeBinary(d)
      throw new Error("unreachable")
    } catch (err) {
      expect(err).toBeInstanceOf(ClaudeBinaryNotFoundError)
      const notFound = err as ClaudeBinaryNotFoundError
      expect(notFound.checkedPaths.length).toBeGreaterThan(0)
      expect(notFound.message).toContain("Claude Code binary not found")
    }
  })

  it("skips to the next search step when which() yields nothing (no alias, no output)", async () => {
    const d = claudeDeps({ which: () => undefined, fileExists: (p) => p === "/usr/local/bin/claude" })
    expect(await findClaudeBinary(d)).toBe("/usr/local/bin/claude")
  })
})

describe("findCodexBinary", () => {
  it("prefers the which() PATH hit when it exists on disk", async () => {
    const d = codexDeps({ which: () => "/usr/bin/codex", fileExists: (p) => p === "/usr/bin/codex" })
    expect(await findCodexBinary(d)).toBe("/usr/bin/codex")
  })

  it("falls through to homebrew paths before NVM_BIN (codex's own order)", async () => {
    const d = codexDeps({ fileExists: (p) => p === "/opt/homebrew/bin/codex" })
    expect(await findCodexBinary(d)).toBe("/opt/homebrew/bin/codex")
  })

  it("checks NVM_BIN after the homebrew/system list", async () => {
    const d = codexDeps({
      env: (n) => (n === "NVM_BIN" ? "/nvm/active/bin" : undefined),
      fileExists: (p) => p === "/nvm/active/bin/codex",
    })
    expect(await findCodexBinary(d)).toBe("/nvm/active/bin/codex")
  })

  it("falls through to misc per-user install paths last", async () => {
    const d = codexDeps({ fileExists: (p) => p === "/home/u/.bun/bin/codex" })
    expect(await findCodexBinary(d)).toBe("/home/u/.bun/bin/codex")
  })

  it("throws CodexBinaryNotFoundError listing every checked path when nothing matches", async () => {
    const d = codexDeps()
    try {
      await findCodexBinary(d)
      throw new Error("unreachable")
    } catch (err) {
      expect(err).toBeInstanceOf(CodexBinaryNotFoundError)
      const notFound = err as CodexBinaryNotFoundError
      expect(notFound.checkedPaths.length).toBeGreaterThan(0)
      expect(notFound.message).toContain("Codex CLI binary not found")
    }
  })
})
