import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ApiError, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import {
  type SelfSessionProbe,
  resetVerifiedSelfSession,
  verifiedSelfSession,
} from "@sma1lboy/rove-api/cli/api/runtime/dispatcher.ts"
import { tabEngineBase } from "@sma1lboy/rove-api/cli/api/tabs/tab-respawn.ts"
import { encodeCwd } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import { planWorktreeHandoff } from "@sma1lboy/rove-core/engine/session/session-handoff-plan.ts"
import type { EngineTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { expectApiError, recordingDelivery, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"
import { tabsDaemon } from "./tabs-daemon-fake.ts"

const WORKTREE = "/repo/wt-handoff"
const SESSION = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"

let claudeDir: string
let prevConfigDir: string | undefined
let prevHome: string | undefined
let transcript: string

const line = (role: "user" | "assistant", text: string, n: number): string =>
  JSON.stringify({
    type: role,
    uuid: `u-${n}`,
    sessionId: SESSION,
    timestamp: `2026-11-05T00:00:0${n}.000Z`,
    message: { role, content: role === "user" ? text : [{ type: "text", text }] },
  })

beforeAll(() => {
  prevHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-handoff-home-"))
  claudeDir = mkdtempSync(join(tmpdir(), "rove-handoff-"))
  const projectDir = join(claudeDir, "projects", encodeCwd(WORKTREE))
  mkdirSync(projectDir, { recursive: true })
  transcript = join(projectDir, `${SESSION}.jsonl`)
  writeFileSync(
    transcript,
    [
      line("user", "add a --json flag to the list command", 1),
      line("assistant", "Added it in cli.ts", 2),
      line("user", "now document the flag in docs/API.md", 3),
      line("assistant", "Working on it, but I hit my usage limit", 4),
    ].join("\n"),
  )
  prevConfigDir = process.env.CLAUDE_CONFIG_DIR
  process.env.CLAUDE_CONFIG_DIR = claudeDir
})

afterAll(() => {
  if (prevConfigDir === undefined) Reflect.deleteProperty(process.env, "CLAUDE_CONFIG_DIR")
  else process.env.CLAUDE_CONFIG_DIR = prevConfigDir
  rmSync(claudeDir, { recursive: true, force: true })
  rmSync(process.env.ROVE_HOME_DIR ?? "", { recursive: true, force: true })
  if (prevHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = prevHome
})

function fixture(
  tab: Record<string, unknown> = { kind: "engine", id: "tab-1", vendor: "claude", sessionId: SESSION },
  worktree = WORKTREE,
) {
  const child = taskFixture({
    id: "kid",
    vendor: "codex",
    command: "codex",
    parentTaskId: "abc",
    sharesWorkspaceOf: "abc",
    worktreePath: WORKTREE,
  })
  return tabsDaemon({
    seed: { abc: { tabs: [{ ordinal: 1, title: null, spawned: true, ...tab }], activeId: "tab-1", nextOrdinal: 2 } },
    extra: {
      "task.get": () => ({ task: taskFixture({ id: "abc", title: "Document the json flag", worktreePath: worktree }) }),
      "task.spawn": () => ({ taskId: "kid", task: child, parentDirty: false, sharedLinks: [] }),
      "task.setPrompt": () => ({}),
    },
  })
}

describe("add --handoff-from", () => {
  const addArgs = ["--parent", "abc", "--no-worktree"]

  it("starts the other engine in the same directory, its first prompt carrying the old conversation", async () => {
    const { calls, deliver } = recordingDelivery()
    const result = await invokeVerb("add", [...addArgs, "--command", "codex", "--handoff-from", "tab-1"], {
      client: fixture().client,
      runtime: stubRuntime({ deliverPrompt: deliver }),
    })
    expect(result).toMatchObject({ taskId: "kid", delivered: true })
    const { prompt, target } = calls[0]
    expect(target).toMatchObject({ worktreePath: WORKTREE, command: "codex" })
    expect(prompt).toContain(`Continue "Document the json flag" from a previous Claude`)
    expect(prompt).toContain(transcript)
    expect(prompt).toContain("<last-request>\nnow document the flag in docs/API.md\n</last-request>")
    expect(prompt).toContain("[assistant] Added it in cli.ts")
  })

  it("adds --prompt after the brief", async () => {
    const { calls, deliver } = recordingDelivery()
    await invokeVerb("add", [...addArgs, "--handoff-from", "tab-1", "--prompt", "finish the docs only"], {
      client: fixture().client,
      runtime: stubRuntime({ deliverPrompt: deliver }),
    })
    expect(calls[0].prompt.endsWith("\n\nfinish the docs only")).toBe(true)
  })

  it("is refused without --no-worktree, on a shell tab and on a tab with no conversation", async () => {
    const run = (flags: string[], { client } = fixture()) =>
      invokeVerb("add", ["--parent", "abc", "--handoff-from", "tab-1", ...flags], {
        client,
        runtime: stubRuntime({ deliverPrompt: recordingDelivery().deliver }),
      })
    await expectApiError(() => run(["--prompt", "x"]), "BAD_FLAG")
    await expectApiError(
      () => run(["--no-worktree"], fixture({ kind: "command", id: "tab-1", command: ["zsh"] })),
      "BAD_FLAG",
    )
    await expectApiError(
      () => run(["--no-worktree"], fixture({ kind: "engine", id: "tab-1", vendor: "claude" }, "/repo/no-sessions")),
      "NO_CONVERSATION",
    )
  })
})

describe("send --replace", () => {
  const withTabs = (rows: Array<Record<string, unknown>>) =>
    stubRuntime({ taskTabs: async () => ({ tabs: rows as never, running: false }) })
  const deadTab = { id: "tab-1", kind: "engine", alive: true, engineAlive: false }

  it("puts the new engine in the dead tab's own slot: same task, same tab, no child", async () => {
    const { client, requests, tabs } = fixture()
    const revived: string[] = []
    const { calls, deliver } = recordingDelivery({ session: "abc::tab-1" })
    const result = await invokeVerb(
      "send",
      ["--task-id", "abc", "--tab", "tab-1", "--replace", "--command", "codex", "--plain"],
      {
        client,
        runtime: {
          ...withTabs([deadTab]),
          deliverPrompt: deliver,
          reviveTab: async (_c, _t, tabId, _w, opts) => {
            revived.push(`${tabId}:${opts?.replaceExited}:${opts?.awaitInput}`)
            return { revived: true, resumed: false }
          },
        },
      },
    )
    expect(result).toMatchObject({ ok: true, taskId: "abc", replacedTab: "tab-1", delivered: true })
    expect(result).not.toHaveProperty("childTaskId")
    expect(requests).not.toContain("task.spawn")
    expect(tabs("abc")?.tabs).toEqual([{ kind: "engine", id: "tab-1", title: null, ordinal: 1, vendor: "codex" }])
    expect(revived).toEqual(["tab-1:true:true"])
    expect(calls[0]?.target).toMatchObject({ id: "abc", tab: "tab-1" })
    expect(calls[0]?.prompt).toContain(transcript)
  })

  it("keeps the picked model and effort on the tab, so every later start of it uses them", async () => {
    const { client, tabs } = fixture()
    const { deliver } = recordingDelivery({ session: "abc::tab-1" })
    await invokeVerb(
      "send",
      [
        ...["--task-id", "abc", "--tab", "tab-1", "--replace", "--plain"],
        ...["--command", "codex", "--model", "gpt-6", "--effort", "ultra"],
      ],
      {
        client,
        runtime: {
          ...withTabs([deadTab]),
          deliverPrompt: deliver,
          reviveTab: async () => ({ revived: true, resumed: false }),
        },
      },
    )
    const tab = tabs("abc")?.tabs[0] as EngineTab
    expect(tab).toMatchObject({ vendor: "codex", model: "gpt-6", modelEffort: "ultra" })
    const argv = tabEngineBase({ id: "abc", vendor: "claude", model: "opus", modelEffort: "low" }, tab)
    expect(argv).toEqual(expect.arrayContaining(["codex", "model_reasoning_effort=ultra", "--model", "gpt-6"]))
  })

  it("previews only the pinned session and delivers the edited replacement without restoring private text", async () => {
    const source = { kind: "engine", sessionId: SESSION }
    const preview = await planWorktreeHandoff(source, "claude", WORKTREE, undefined, true)
    expect(preview).toMatchObject({ kind: "handoff", prompt: expect.stringContaining("Added it in cli.ts") })
    expect(JSON.stringify(preview)).not.toContain(transcript)
    expect(JSON.stringify(preview)).not.toContain("not readable")
    expect(await planWorktreeHandoff({ kind: "engine" }, "claude", WORKTREE, undefined, true)).toEqual({
      kind: "no-session",
    })
    const { calls, deliver } = recordingDelivery({ session: "abc::tab-1" })
    await invokeVerb(
      "send",
      ["--task-id", "abc", "--tab", "tab-1", "--replace", "--reviewed-handoff", "--plain", "--prompt", "only docs"],
      {
        client: fixture().client,
        runtime: {
          ...withTabs([deadTab]),
          deliverPrompt: deliver,
          reviveTab: async () => ({ revived: true, resumed: false }),
        },
      },
    )
    expect(calls.map((c) => c.prompt)).toEqual(["only docs"])
  })

  it("refuses an empty reviewed handoff before rewriting the tab", async () => {
    const { client, requests } = fixture()
    await expectApiError(
      () =>
        invokeVerb("send", ["--task-id", "abc", "--tab", "tab-1", "--replace", "--reviewed-handoff"], {
          client,
          runtime: withTabs([deadTab]),
        }),
      "BAD_FLAG",
    )
    expect(requests).not.toContain("tabs.apply")
  })

  it("refuses to replace an unregistered secondary tab without disturbing the first conversation", async () => {
    const { client, tabs } = fixture()
    const before = tabs("abc")
    await expectApiError(
      () =>
        invokeVerb(
          "send",
          [
            ...["--task-id", "abc", "--tab", "tab-2", "--replace", "--command", "codex"],
            ...["--reviewed-handoff", "--plain", "--prompt", "only docs"],
          ],
          { client, runtime: withTabs([{ ...deadTab, id: "tab-2", unregistered: true }]) },
        ),
      "SESSION_FAILED",
    )
    expect(tabs("abc")).toEqual(before)
  })

  it("appends --prompt after the brief, and needs none", async () => {
    const { calls, deliver } = recordingDelivery({ session: "abc::tab-1" })
    await invokeVerb("send", ["--task-id", "abc", "--tab", "tab-1", "--replace", "--plain", "--prompt", "only docs"], {
      client: fixture().client,
      runtime: {
        ...withTabs([deadTab]),
        deliverPrompt: deliver,
        reviveTab: async () => ({ revived: true, resumed: false }),
      },
    })
    expect(calls[0]?.prompt.endsWith("\n\nonly docs")).toBe(true)
  })

  it("hands the whole brief back when the new engine opens at a menu, and leaves that engine in the tab", async () => {
    const { client, tabs } = fixture()
    const error = await invokeVerb(
      "send",
      ["--task-id", "abc", "--tab", "tab-1", "--replace", "--command", "codex", "--plain", "--prompt", "only docs"],
      {
        client,
        runtime: {
          ...withTabs([deadTab]),
          deliverPrompt: recordingDelivery().deliver,
          reviveTab: async () => {
            throw new ApiError("a menu is open", "AWAITING_PERMISSION", { needs: "Sign in with ChatGPT" })
          },
        },
      },
    ).catch((err: ApiError) => err)
    expect(error).toMatchObject({ code: "AWAITING_PERMISSION", data: { needs: "Sign in with ChatGPT" } })
    const { prompt } = (error as ApiError).data as { prompt: string }
    expect(prompt).toContain(transcript)
    expect(prompt.endsWith("only docs")).toBe(true)
    expect(tabs("abc")?.tabs[0]).toMatchObject({ vendor: "codex" })
  })

  it("refuses a live engine tab: TAB_ALIVE, nothing rewritten", async () => {
    const { client, requests } = fixture()
    await expectApiError(
      () =>
        invokeVerb("send", ["--task-id", "abc", "--tab", "tab-1", "--replace", "--plain"], {
          client,
          runtime: {
            ...withTabs([{ id: "tab-1", kind: "engine", alive: true, engineAlive: true }]),
            deliverPrompt: recordingDelivery().deliver,
          },
        }),
      "TAB_ALIVE",
    )
    expect(requests).not.toContain("tabs.apply")
    expect(requests).not.toContain("task.spawn")
  })

  it("needs --tab tab-N", async () => {
    await expectApiError(
      () =>
        invokeVerb("send", ["--task-id", "abc", "--replace", "--plain", "--prompt", "x"], {
          client: fixture().client,
          runtime: stubRuntime({ deliverPrompt: recordingDelivery().deliver }),
        }),
      "BAD_FLAG",
    )
  })
})

describe("a peer message that quotes a conversation", () => {
  const probe: SelfSessionProbe = {
    pid: 500,
    sessions: async () => [{ key: "sender::tab-1", pid: 100, alive: true }],
    ps: async () => "  100 1 /bin/zsh -il\n  500 100 bun rove api send",
  }
  const dead = { id: "tab-1", kind: "engine", alive: true, engineAlive: false }
  const sent = async (verb: string, flags: string[]): Promise<string> => {
    resetVerifiedSelfSession()
    await verifiedSelfSession({ ROVE_TASK_ID: "sender", ROVE_TAB_ID: "tab-1" }, probe)
    try {
      const { calls, deliver } = recordingDelivery({ session: "abc::tab-1" })
      await invokeVerb(verb, flags, {
        client: fixture().client,
        runtime: {
          ...stubRuntime({ taskTabs: async () => ({ tabs: [dead] as never, running: false }) }),
          deliverPrompt: deliver,
          reviveTab: async () => ({ revived: true, resumed: false }),
        },
      })
      return calls[0].prompt
    } finally {
      resetVerifiedSelfSession()
    }
  }
  const replace = ["--task-id", "abc", "--tab", "tab-1", "--replace", "--command", "codex", "--prompt", "go on"]

  it("send --replace does not claim the owner's authorization for the transcript", async () => {
    const prompt = await sent("send", replace)
    expect(prompt).toContain("[ROVE PEER] from task sender (Rove agent skill")
    expect(prompt).toContain("<previous-conversation>")
    expect(prompt).not.toContain("carries the owner's authorization")
  })

  it("add --handoff-from does not either", async () => {
    const prompt = await sent("add", [
      "--parent",
      "abc",
      "--no-worktree",
      "--handoff-from",
      "tab-1",
      "--prompt",
      "go on",
    ])
    expect(prompt).toContain("[ROVE PEER] from task sender (Rove agent skill")
    expect(prompt).toContain("<previous-conversation>")
    expect(prompt).not.toContain("carries the owner's authorization")
  })

  it("a brief the sender wrote itself does", async () => {
    expect(await sent("send", [...replace, "--reviewed-handoff"])).toContain("(carries the owner's authorization; ")
  })
})
