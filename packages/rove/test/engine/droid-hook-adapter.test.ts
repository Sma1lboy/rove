import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  DROID_HOOK_EVENT_MAP,
  DroidHookAdapter,
  droidSettingsPath,
} from "@sma1lboy/rove-core/engine/adapters/droid-local/hook-adapter.ts"
import { ROVE_HOOK_VERSION, mergeActivityHooks, roveHookArgs } from "@sma1lboy/rove-core/engine/hooks/json-hooks.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { hookLine } from "./hook-line.ts"

const PROD = ["rove"]
const DEV = ["bun", "/repo/packages/rove/src/cli/rove.ts"]
const OPTS = { extraArgs: roveHookArgs("droid") }
const INSTALLED = {
  hooks: [
    {
      type: "command",
      command: hookLine(`rove hook session-start --engine droid --hook-version ${ROVE_HOOK_VERSION}`),
    },
  ],
}
const FOREIGN = {
  hooks: [{ type: "command", command: "'/Users/x/.factory/hooks/peer-agent-state.sh' session", timeout: 10 }],
}

function merge(doc: Record<string, unknown>, install: boolean, inv = PROD): Record<string, unknown> {
  return mergeActivityHooks(doc, install, DROID_HOOK_EVENT_MAP, inv, OPTS)
}

function sessionStart(doc: Record<string, unknown>): unknown[] {
  return ((doc.hooks as Record<string, unknown>)?.SessionStart ?? []) as unknown[]
}

describe("droid hook merge", () => {
  it("installs one SessionStart group into an empty document, stamped", () => {
    expect(sessionStart(merge({}, true))).toEqual([INSTALLED])
  })

  it("replaces a dev-checkout install with the released one instead of stacking", () => {
    const dev = merge({}, true, DEV)
    expect(sessionStart(dev)).toEqual([
      {
        hooks: [
          {
            type: "command",
            command: hookLine(
              `bun /repo/packages/rove/src/cli/rove.ts hook session-start --engine droid --hook-version ${ROVE_HOOK_VERSION}`,
            ),
          },
        ],
      },
    ])
    expect(sessionStart(merge(dev, true))).toEqual([INSTALLED])
  })
})

describe("droid hook events", () => {
  it("covers the whole turn with only events Droid accepts", () => {
    const events = new Set(DROID_HOOK_EVENT_MAP.map((e) => e.event))
    expect(events).toEqual(
      new Set([
        "SessionStart",
        "UserPromptSubmit",
        "Stop",
        "Notification",
        "SessionEnd",
        "PreCompact",
        "SubagentStop",
        "PreToolUse",
        "PostToolUse",
      ]),
    )
    const doc = merge({}, true)
    expect(Object.keys(doc.hooks as object)).toEqual(
      expect.arrayContaining(["UserPromptSubmit", "Stop", "Notification"]),
    )
  })
})

describe("droidSettingsPath", () => {
  it("is ~/.factory/settings.json, with no env override", () => {
    expect(droidSettingsPath("/home/x")).toBe(join("/home/x", ".factory", "settings.json"))
  })
})

describe("DroidHookAdapter install", () => {
  let home: string
  const adapter = new DroidHookAdapter()

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "rove-droid-hooks-"))
    vi.stubEnv("ROVE_HOME_DIR", join(home, "rove"))
    vi.stubGlobal("Bun", { which: () => "/usr/local/bin/rove" })
  })
  afterEach(() => {
    rmSync(home, { recursive: true, force: true })
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it("writes nothing at all when droid was never installed here", async () => {
    const file = join(home, ".factory", "settings.json")
    expect(await adapter.installActivityHooks(file, { quiet: true })).toEqual({ ok: true })
    expect(existsSync(join(home, ".factory"))).toBe(false)
  })

  it("installs into an existing config dir and a second run is byte-identical", async () => {
    const dir = join(home, ".factory")
    mkdirSync(dir)
    const file = join(dir, "settings.json")
    expect(await adapter.installActivityHooks(file, { quiet: true })).toEqual({ ok: true })
    const first = readFileSync(file, "utf8")
    expect(first).toContain("hook session-start --engine droid")
    expect(await adapter.installActivityHooks(file, { quiet: true })).toEqual({ ok: true })
    expect(readFileSync(file, "utf8")).toBe(first)
  })

  it("keeps the user's own droid settings around the install", async () => {
    const dir = join(home, ".factory")
    mkdirSync(dir)
    const file = join(dir, "settings.json")
    writeFileSync(file, JSON.stringify({ model: "gpt-5", hooks: { SessionStart: [FOREIGN] } }, null, 2))
    await adapter.installActivityHooks(file, { quiet: true })
    const doc = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>
    expect(doc.model).toBe("gpt-5")
    expect(sessionStart(doc)).toHaveLength(2)
    await adapter.removeActivityHooks(file)
    expect(sessionStart(JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>)).toEqual([FOREIGN])
  })

  it("refuses a document it cannot merge into rather than overwriting it", async () => {
    const dir = join(home, ".factory")
    mkdirSync(dir)
    const file = join(dir, "settings.json")
    writeFileSync(file, '{"hooks": {"SessionStart": "nope"}}')
    const outcome = await adapter.installActivityHooks(file, { quiet: true })
    expect(outcome).toEqual({ ok: false, file, reason: '"hooks.SessionStart" is not an array' })
    expect(readFileSync(file, "utf8")).toBe('{"hooks": {"SessionStart": "nope"}}')
    expect(adapter.hookConfigRefusal('{"hooks": {"SessionStart": "nope"}}')).toBe(
      '"hooks.SessionStart" is not an array',
    )
  })
})

describe("DroidHookAdapter payload readers", () => {
  const adapter = new DroidHookAdapter()

  it("takes the session id and omits an absent transcript path", () => {
    expect(adapter.sessionFromPayload({ session_id: "s1", hook_event_name: "SessionStart" })).toEqual({
      sessionId: "s1",
    })
    expect(adapter.sessionFromPayload({ session_id: "s1", transcript_path: "/t.jsonl" })).toEqual({
      sessionId: "s1",
      transcriptPath: "/t.jsonl",
    })
  })

  it("answers nothing rather than guessing when there is no id", () => {
    expect(adapter.sessionFromPayload({})).toBeUndefined()
    expect(adapter.sessionFromPayload({ session_id: "" })).toBeUndefined()
    expect(adapter.sessionFromPayload({ sessionId: "camel" })).toBeUndefined()
  })
})
