import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ClaudeHookAdapter } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/hook-adapter.ts"
import { CLAUDE_HOOK_EVENT_MAP } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/hook-adapter.ts"
import { mergeCursorHooks } from "@sma1lboy/rove-core/engine/adapters/cursor-local/hook-adapter.ts"
import {
  ROVE_HOOK_VERSION,
  buildActivityHooks,
  mergeActivityHooks,
  roveHookArgs,
} from "@sma1lboy/rove-core/engine/hooks/json-hooks.ts"
import { engineIntegrations, readHookInstallState } from "@sma1lboy/rove-core/engine/routing/integration-status.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@sma1lboy/rove-core/lib/node/process/invocation.ts", () => ({
  roveCliInvocation: () => ["rove"],
  roveHookInvocation: () => ["rove"],
}))

describe("readHookInstallState", () => {
  it("calls an entry stamped with an older version outdated", () => {
    const text = `command = "rove hook turn-complete --engine kimi --hook-version ${ROVE_HOOK_VERSION - 1}"`
    expect(readHookInstallState(text)).toBe("outdated")
  })

  it("calls an UNSTAMPED entry outdated, not installed", () => {
    expect(readHookInstallState(`"command": "rove hook turn-complete --engine claude"`)).toBe("outdated")
    expect(readHookInstallState(`"command": "rove hook turn-complete"`)).toBe("outdated")
  })

  it("calls a file with one stale entry among current ones outdated", () => {
    const text = [
      `rove hook turn-complete --engine claude --hook-version ${ROVE_HOOK_VERSION}`,
      "rove hook turn-start --engine claude",
    ].join("\n")
    expect(readHookInstallState(text)).toBe("outdated")
  })

  it("calls a file with no Rove hook at all not-installed", () => {
    expect(readHookInstallState(JSON.stringify({ hooks: { Stop: [] }, model: "opus" }))).toBe("not-installed")
    expect(readHookInstallState("")).toBe("not-installed")
  })

  it("reads the pi-family extension's own stamp, and its unstamped ancestor", () => {
    expect(readHookInstallState(`/**\n * ROVE_HOOK_VERSION=${ROVE_HOOK_VERSION}\n */`)).toBe("installed")
    expect(readHookInstallState(`/**\n * ROVE_HOOK_VERSION=${ROVE_HOOK_VERSION - 1}\n */`)).toBe("outdated")
    expect(readHookInstallState("/**\n * Rove activity hook — GENERATED\n */")).toBe("outdated")
  })

  it("ignores a user's own command that merely mentions a hook", () => {
    expect(readHookInstallState(`"command": "make hooks && echo turn-complete"`)).toBe("not-installed")
  })
})

describe("the installed shape carries the stamp", () => {
  it("every built command names the engine and the version", () => {
    const built = buildActivityHooks(CLAUDE_HOOK_EVENT_MAP, ["rove"], { extraArgs: roveHookArgs("claude") })
    const commands = Object.values(built).flatMap((groups) =>
      (groups as { hooks: { command: string }[] }[]).flatMap((group) => group.hooks.map((h) => h.command)),
    )
    expect(commands.length).toBeGreaterThan(0)
    expect(commands.filter((c) => !c.includes("--engine claude"))).toEqual([])
    expect(commands.filter((c) => !c.includes(`--hook-version ${ROVE_HOOK_VERSION}`))).toEqual([])
  })

  it("replaces an UNSTAMPED entry rather than installing a second one", () => {
    const legacy = {
      hooks: { Stop: [{ hooks: [{ type: "command", command: "rove hook turn-complete --engine claude" }] }] },
    }
    const merged = mergeActivityHooks(legacy, true, CLAUDE_HOOK_EVENT_MAP, ["rove"], {
      extraArgs: roveHookArgs("claude"),
    })
    const stop = (merged.hooks as Record<string, { hooks: { command: string }[] }[]>).Stop
    expect(stop).toHaveLength(1)
    expect(stop[0]?.hooks[0]?.command).toContain(`--hook-version ${ROVE_HOOK_VERSION}`)
  })

  it("a SECOND install replaces its own stamped entry instead of stacking a duplicate", () => {
    const opts = { extraArgs: roveHookArgs("claude") }
    const once = mergeActivityHooks({}, true, CLAUDE_HOOK_EVENT_MAP, ["rove"], opts)
    const twice = mergeActivityHooks(once, true, CLAUDE_HOOK_EVENT_MAP, ["rove"], opts)
    const stop = (twice.hooks as Record<string, { hooks: { command: string }[] }[]>).Stop
    expect(stop).toHaveLength(1)
    expect(stop[0]?.hooks).toHaveLength(1)
    expect(twice).toEqual(once)
  })
})

describe("a contrib engine that declares a hook adapter", () => {
  it("reports hooks on cursor's row, not the screen-only shape of the rest of the catalog", () => {
    const [cursor, cline] = engineIntegrations(["cursor", "cline"])
    expect(cursor?.hooksSupported).toBe(true)
    expect(cursor?.hookFile).toContain("hooks.json")
    expect(cursor?.screen).toBe(true)
    expect(cline?.hooksSupported).toBe(false)
    expect(cline?.screen).toBe(true)
  })

  it("stamps its install so the panel can age it like any other engine", () => {
    const installed = mergeCursorHooks({}, true, ["rove"])
    const text = JSON.stringify(installed)
    expect(readHookInstallState(text)).toBe("installed")
    expect(readHookInstallState(text.replaceAll(/ --hook-version \d+/g, ""))).toBe("outdated")
  })
})

describe("outdated → install → installed, through the real adapter", () => {
  let dir: string
  let file: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "rove-hookver-"))
    file = join(dir, "settings.json")
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("reads an old install as outdated, then as installed once the adapter rewrites it", async () => {
    await writeFile(
      file,
      `${JSON.stringify(
        {
          model: "opus",
          hooks: { Stop: [{ hooks: [{ type: "command", command: "rove hook turn-complete --engine claude" }] }] },
        },
        null,
        2,
      )}\n`,
    )
    expect(readHookInstallState(await readFile(file, "utf8"))).toBe("outdated")

    const outcome = await new ClaudeHookAdapter().installActivityHooks(file)
    expect(outcome.ok).toBe(true)

    const after = await readFile(file, "utf8")
    expect(readHookInstallState(after)).toBe("installed")
    expect(JSON.parse(after).model).toBe("opus")
  })

  it("a refused install prints to stderr at launch, and not a byte when quiet", async () => {
    await writeFile(file, `${JSON.stringify({ hooks: [] })}\n`)
    const written: string[] = []
    const real = process.stderr.write.bind(process.stderr)
    process.stderr.write = ((chunk: string) => {
      written.push(String(chunk))
      return true
    }) as typeof process.stderr.write
    try {
      await new ClaudeHookAdapter().installActivityHooks(file, { quiet: true })
      expect(written).toEqual([])
      await new ClaudeHookAdapter().installActivityHooks(file)
      expect(written.join("")).toContain("skipped")
    } finally {
      process.stderr.write = real
    }
  })
})
