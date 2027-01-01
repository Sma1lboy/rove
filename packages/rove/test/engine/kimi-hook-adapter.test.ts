import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  KimiHookAdapter,
  ROVE_KIMI_HOOK_EVENTS,
  mergeKimiHooks,
  removeKimiHookBlock,
  renderKimiHookBlock,
} from "@sma1lboy/rove-core/engine/adapters/kimi-local/hook-adapter.ts"
import { ROVE_HOOK_VERSION } from "@sma1lboy/rove-core/engine/hooks/json-hooks.ts"
import { LEGACY_PRE_RENAME_RUNTIME_NAME as OLD } from "@sma1lboy/rove-daemon/daemon/infra/pre-rename-runtime.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { hookLine } from "./hook-line.ts"

vi.mock("@sma1lboy/rove-core/lib/node/process/invocation.ts", () => ({
  roveCliInvocation: () => ["rove"],
  roveHookInvocation: () => ["rove"],
}))

describe("KimiHookAdapter", () => {
  const adapter = new KimiHookAdapter()

  it("wires the load-bearing Kimi events and keeps Notification out", () => {
    expect(ROVE_KIMI_HOOK_EVENTS).toEqual(
      expect.arrayContaining([
        "SessionStart",
        "UserPromptSubmit",
        "Stop",
        "StopFailure",
        "Interrupt",
        "PermissionRequest",
      ]),
    )
    expect(ROVE_KIMI_HOOK_EVENTS).not.toContain("Notification")
  })

  it("classifies PermissionRequest as a permission wait and reads tool names", () => {
    expect(adapter.activityDetailFromPayload("awaiting-input", {})).toEqual({ waiting: "permission" })
    expect(adapter.activityDetailFromPayload("tool-pre", { tool_name: "Bash" })).toEqual({ tool: { name: "Bash" } })
    expect(adapter.activityDetailFromPayload("turn-complete", {})).toBeUndefined()
  })

  it("extracts session identity from the stdin payload", () => {
    expect(adapter.sessionFromPayload({ session_id: "s1" })).toEqual({ sessionId: "s1" })
    expect(adapter.sessionFromPayload({})).toBeUndefined()
  })
})

describe("mergeKimiHooks (pure TOML block merge)", () => {
  const inv = ["rove"] as const

  it("appends a marker-delimited block with one table per non-gated event", () => {
    const out = mergeKimiHooks("", true, inv)
    expect(out).toContain("# >>> rove hooks")
    expect(out).toContain("# <<< rove hooks")
    expect(out).toContain('event = "Interrupt"')
    expect(out).toContain(
      `command = ${JSON.stringify(hookLine(`rove hook turn-interrupted --engine kimi --hook-version ${ROVE_HOOK_VERSION}`))}`,
    )
    expect(out).not.toContain('event = "PreToolUse"')
    expect(mergeKimiHooks("", true, inv, { toolEvents: true })).toContain('event = "PreToolUse"')
  })

  it("preserves the user's config outside the block, byte-for-byte", () => {
    const user = 'default_model = "kimi-code/k3"\n\n[thinking]\nenabled = true\n'
    const installed = mergeKimiHooks(user, true, inv)
    expect(installed.startsWith('default_model = "kimi-code/k3"')).toBe(true)
    expect(removeKimiHookBlock(installed)).toContain("[thinking]")
    expect(mergeKimiHooks(installed, false, inv).trim()).toBe(user.trim())
  })

  it("keeps the user's own [[hooks]] tables (only Rove's own commands are owned)", () => {
    const user = '[[hooks]]\nevent = "Stop"\ncommand = "my-own-hook"\n'
    const installed = mergeKimiHooks(user, true, inv)
    expect(installed).toContain('command = "my-own-hook"')
    const removed = mergeKimiHooks(installed, false, inv)
    expect(removed).toContain('command = "my-own-hook"')
    expect(removed).not.toContain("# >>> rove hooks")
  })
})

describe("mergeKimiHooks on a file another tool has rewritten", () => {
  const inv = ["rove"] as const
  const block = renderKimiHookBlock(inv)
  const body = block.split("\n").slice(1, -1).join("\n")
  const count = (text: string, needle: string) => text.split(needle).length - 1
  const tables = count(block, "[[hooks]]")
  const other = '[[hooks]]\nevent = "Stop"\ncommand = "my-own-hook"\n# <<< other tool'
  const models = '[models."magpie/a"]\nprovider = "magpie"'

  it.each([
    [
      "only end markers, fifteen copies",
      `${models}\n\n${Array(15).fill(`${body}\n# <<< rove hooks`).join("\n\n")}\n\n${models}\n`,
    ],
    ["only the begin marker", `${models}\n\n# >>> rove hooks\n${body}\n${other}\n`],
    ["no markers, tables moved apart", `${body.replace("\n\n", `\n\n${other}\n\n`)}\n${models}\n`],
    [
      "the pre-rename binary's tables",
      `[[hooks]]\nevent = "Stop"\ncommand = "'${OLD}' 'hook' 'turn-complete' '--engine' 'kimi'"\n\n${other}\n`,
    ],
  ])("converges to one block: %s", (_name, damaged) => {
    const once = mergeKimiHooks(damaged, true, inv)
    expect(count(once, "[[hooks]]") - count(damaged, "my-own-hook")).toBe(tables)
    expect(count(once, "# >>> rove hooks")).toBe(1)
    expect(count(once, "# <<< rove hooks")).toBe(1)
    expect(count(once, "my-own-hook")).toBe(count(damaged, "my-own-hook"))
    expect(count(once, "# <<< other tool")).toBe(count(damaged, "# <<< other tool"))
    expect(count(once, "[models.")).toBe(count(damaged, "[models."))
    expect(once).not.toContain(OLD)
    expect(once).not.toMatch(/\n\n\n/)
    expect(mergeKimiHooks(once, true, inv)).toBe(once)
  })
})

describe("KimiHookAdapter install/remove roundtrip (real file)", () => {
  let dir: string
  let file: string
  const adapter = new KimiHookAdapter()

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "rove-kimi-hooks-"))
    file = join(dir, "config.toml")
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("creates a missing config.toml inside an existing kimi dir", async () => {
    await adapter.installActivityHooks(file)
    const text = await readFile(file, "utf8")
    expect(text).toContain('event = "SessionStart"')
    expect(text).toContain('event = "Interrupt"')
  })

  it("skips entirely when the kimi config dir does not exist", async () => {
    const missing = join(dir, "no-such-dir", "config.toml")
    await adapter.installActivityHooks(missing)
    await expect(readFile(missing, "utf8")).rejects.toThrow()
  })

  it("reinstall on an already-installed file skips the write (mtime stable)", async () => {
    await adapter.installActivityHooks(file)
    const before = await readFile(file, "utf8")
    await adapter.installActivityHooks(file)
    expect(await readFile(file, "utf8")).toBe(before)
  })
})

describe("renderKimiHookBlock", () => {
  it("bounds every hook with an explicit sub-30s timeout", () => {
    const block = renderKimiHookBlock(["rove"])
    const tables = block.split("[[hooks]]").length - 1
    const timeouts = block.split("timeout = 10").length - 1
    expect(tables).toBeGreaterThan(0)
    expect(timeouts).toBe(tables)
  })
})
