import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ApiError, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { resetVerifiedSelfSession, verifiedSelfSession } from "@sma1lboy/rove-api/cli/api/runtime/dispatcher.ts"
import { deliverHostedPrompt } from "@sma1lboy/rove-api/cli/api/tabs/pty-delivery.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { FakeClient, expectApiError, recordingDelivery, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const savedEnv = { taskId: process.env.ROVE_TASK_ID, tabId: process.env.ROVE_TAB_ID }
beforeEach(() => {
  // biome-ignore lint/performance/noDelete: env must fully unset (assigning undefined leaves the string "undefined").
  delete process.env.ROVE_TASK_ID
  // biome-ignore lint/performance/noDelete: env must fully unset (assigning undefined leaves the string "undefined").
  delete process.env.ROVE_TAB_ID
})
afterEach(() => {
  vi.useRealTimers()
  for (const [name, value] of [
    ["ROVE_TASK_ID", savedEnv.taskId],
    ["ROVE_TAB_ID", savedEnv.tabId],
  ] as const) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
})

describe("send handler", () => {
  it("uses an explicit target without consulting active task", async () => {
    const client = new FakeClient({ "task.get": () => ({ task: taskFixture({ id: "abc" }) }) })
    const { calls, deliver } = recordingDelivery()
    const result = await invokeVerb("send", ["--task-id", "abc", "--prompt", "hi"], {
      client,
      runtime: stubRuntime({ deliverPrompt: deliver }),
    })
    expect(client.subscribeCount).toBe(0)
    expect(calls[0].prompt).toBe("hi")
    expect(calls[0].target.newTask).toBeUndefined()
    expect(result).toMatchObject({ ok: true, taskId: "abc", started: true })
  })

  it.each([{ resumed: true }, { newConversation: true, previousSessionId: "old" }])(
    "the reply says which conversation the message went into: %o",
    async (conversation) => {
      const client = new FakeClient({ "task.get": () => ({ task: taskFixture({ id: "abc" }) }) })
      const deliver = async () => ({
        ...(await recordingDelivery().deliver({} as never, {} as never, "")),
        ...conversation,
      })
      const result = await invokeVerb("send", ["--task-id", "abc", "--prompt", "hi"], {
        client,
        runtime: stubRuntime({ deliverPrompt: deliver as never }),
      })
      expect(result).toMatchObject(conversation)
    },
  )

  it("wakes a bot whose engine exited, in its own conversation, before the message goes in; a live bot or a plain task is left alone", async () => {
    const send = async (connector: string | undefined, engineAlive: boolean | null, recorded = true) => {
      const revived: string[] = []
      const client = new FakeClient({
        "task.get": () => ({ task: taskFixture({ id: "bot", kind: "dir", ...(connector ? { connector } : {}) }) }),
      })
      const result = await invokeVerb("send", ["--task-id", "bot", "--plain", "--prompt", "hi"], {
        client,
        runtime: stubRuntime({
          deliverPrompt: recordingDelivery({ started: false }).deliver,
          taskTabs: async () => ({
            tabs: recorded ? [{ id: "tab-1", kind: "engine", alive: true, engineAlive } as never] : [],
            running: engineAlive !== false,
          }),
          reviveTab: async (_c, _t, tab, _w, opts) => {
            revived.push(`${tab}:${opts?.replaceExited}`)
            return { revived: true, resumed: true } as never
          },
        }),
      })
      return { revived, result }
    }
    const dead = await send("bot", false)
    expect(dead.revived).toEqual(["tab-1:true"])
    expect(dead.result).toMatchObject({ delivered: true, started: true })
    expect((await send("bot", false, false)).revived).toEqual(["tab-1:true"])
    expect((await send("bot", true)).revived).toEqual([])
    expect((await send("bot", null)).revived).toEqual([])
    expect((await send(undefined, false)).revived).toEqual([])
  })

  it("--repo opens a new session in that project's checkout and delivers there", async () => {
    const client = new FakeClient({
      "project.ensure": () => ({ repo: "/repo/x" }),
      "task.openDir": (payload) => ({ task: taskFixture({ id: "fresh", kind: "dir", ...(payload as object) }) }),
    })
    const { calls, deliver } = recordingDelivery()
    const result = await invokeVerb("send", ["--repo", "/repo/x/packages/app", "--prompt", "fix the rail"], {
      client,
      runtime: stubRuntime({ deliverPrompt: deliver }),
    })
    expect(client.requests.find((request) => request.name === "task.openDir")?.payload).toMatchObject({
      dir: "/repo/x",
    })
    expect(calls[0].target.id).toBe("fresh")
    expect(result).toMatchObject({ taskId: "fresh", newSession: true })
  })

  it("--repo keeps a remote project's ssh key verbatim", async () => {
    const client = new FakeClient({
      "project.ensure": (payload) => ({ repo: (payload as { repo: string }).repo }),
      "task.openDir": (payload) => ({ task: taskFixture({ id: "fresh", kind: "dir", ...(payload as object) }) }),
    })
    await invokeVerb("send", ["--repo", "ssh://me@box/srv/app", "--prompt", "fix the rail"], {
      client,
      runtime: stubRuntime({ deliverPrompt: recordingDelivery().deliver }),
    })
    expect(client.requests.find((request) => request.name === "project.ensure")?.payload).toEqual({
      repo: "ssh://me@box/srv/app",
    })
  })

  it("reports a prompt that did not land", async () => {
    const client = new FakeClient({ "task.get": () => ({ task: taskFixture() }) })
    await expectApiError(
      () =>
        invokeVerb("send", ["--task-id", "t1", "--prompt", "hi"], {
          client,
          runtime: stubRuntime({ deliverPrompt: recordingDelivery({ delivered: false }).deliver }),
        }),
      "NOT_DELIVERED",
    )
  })

  it("reports the delivery facts it documents", async () => {
    const client = new FakeClient({ "task.get": () => ({ task: taskFixture({ id: "abc" }) }) })
    const { deliver } = recordingDelivery({ bytes: 42, promptEcho: "confirmed" })
    const result = await invokeVerb("send", ["--task-id", "abc", "--prompt", "hi"], {
      client,
      runtime: stubRuntime({ deliverPrompt: deliver }),
    })
    expect(result).toMatchObject({ delivered: true, bytes: 42, promptEcho: "confirmed" })
  })

  it("refuses a tab showing a menu, and sends once a client has answered it", async () => {
    const tabs = (kind: string) => ({ "tab-1": { kind, since: 1, alive: true, restored: false, tracked: true } })
    const at = (kind: string) =>
      new FakeClient({
        "task.get": () => ({ task: taskFixture({ id: "abc" }) }),
        "status.list": () => ({ tasks: { abc: { task: { kind, since: 1 }, tabs: tabs(kind) } }, rev: 1 }),
      })
    const refused = recordingDelivery()
    const error = await invokeVerb("send", ["--task-id", "abc", "--plain", "--prompt", "4"], {
      client: at("needs-input"),
      runtime: stubRuntime({ deliverPrompt: refused.deliver, menuOption: async () => "No, exit" }),
    }).catch((err: Error) => err)
    expect(error).toMatchObject({
      code: "AWAITING_PERMISSION",
      message: expect.stringContaining('"No, exit"'),
      data: { needs: "No, exit" },
    })
    expect(refused.calls).toHaveLength(0)

    const other = recordingDelivery()
    await invokeVerb("send", ["--task-id", "abc", "--tab", "tab-2", "--plain", "--prompt", "hi"], {
      client: at("needs-input"),
      runtime: stubRuntime({ deliverPrompt: other.deliver }),
    })
    expect(other.calls).toHaveLength(1)

    const answered = recordingDelivery()
    await invokeVerb("send", ["--task-id", "abc", "--plain", "--prompt", "hi"], {
      client: at("idle"),
      runtime: stubRuntime({ deliverPrompt: answered.deliver }),
    })
    expect(answered.calls).toHaveLength(1)
  })

  it("reads a freshly rested tab again after the settle window, and refuses if a menu showed up meanwhile", async () => {
    let reads = 0
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ id: "abc" }) }),
      "send.check": () => (++reads === 1 ? { awaiting: [], settleMs: 20 } : { awaiting: ["tab-1"], settleMs: 0 }),
    })
    const delivery = recordingDelivery()
    vi.useFakeTimers({ toFake: ["setTimeout"] })
    const sent = invokeVerb("send", ["--task-id", "abc", "--tab", "tab-1", "--plain", "--prompt", "4"], {
      client,
      runtime: stubRuntime({ deliverPrompt: delivery.deliver }),
    }).catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(19)
    expect(reads).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(await sent).toMatchObject({ code: "AWAITING_PERMISSION" })
    expect(reads).toBe(2)
    expect(delivery.calls).toHaveLength(0)
  })

  it("requires an explicit or active target", async () => {
    await expectApiError(
      () => invokeVerb("send", ["--prompt", "hi"], { client: new FakeClient(), runtime: stubRuntime() }),
      "MISSING_TARGET",
    )
  })

  it("--prompt-file delivers the file's bytes verbatim, backticks and all", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-prompt-"))
    const file = join(dir, "msg.md")
    const body = "reply via `rove api send --task-id t1 --tab tab-2` and $(echo no)\n"
    writeFileSync(file, body)
    const client = new FakeClient({ "task.get": () => ({ task: taskFixture({ id: "abc" }) }) })
    const { calls, deliver } = recordingDelivery()
    await invokeVerb("send", ["--task-id", "abc", "--prompt-file", file], {
      client,
      runtime: stubRuntime({ deliverPrompt: deliver }),
    })
    expect(calls[0].prompt).toBe(body)
  })

  it("an empty --prompt-file is refused (a blank turn is never what was meant)", async () => {
    await expectApiError(
      () =>
        invokeVerb("send", ["--task-id", "abc", "--prompt-file", "/dev/null"], {
          client: new FakeClient(),
          runtime: stubRuntime(),
        }),
      "BAD_FLAG",
    )
  })

  it("refuses --tab new and hands back the `add --no-worktree` equivalent", async () => {
    const client = new FakeClient({ "task.get": () => ({ task: taskFixture({ id: "abc" }) }) })
    const err = await invokeVerb("send", ["--task-id", "abc", "--prompt", "hi", "--tab", "new"], {
      client,
      runtime: stubRuntime({ deliverPrompt: recordingDelivery().deliver }),
    }).then(
      () => undefined,
      (e: unknown) => e,
    )
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).code).toBe("BAD_TAB")
    expect((err as ApiError).data?.nextCommandArgs).toEqual([
      "api",
      "add",
      "--parent",
      "abc",
      "--no-worktree",
      "--prompt",
      "hi",
    ])
    expect(client.requestNames).not.toContain("task.spawn")
  })

  it("refuses --command without --replace instead of silently running the task's engine", async () => {
    const client = new FakeClient({ "task.get": () => ({ task: taskFixture({ id: "abc" }) }) })
    await expectApiError(
      () =>
        invokeVerb("send", ["--task-id", "abc", "--prompt", "hi", "--tab", "tab-3", "--command", "codex"], {
          client,
          runtime: stubRuntime(),
        }),
      "BAD_FLAG",
    )
  })

  it("rejects a malformed --tab before any delivery", async () => {
    const client = new FakeClient({ "task.get": () => ({ task: taskFixture({ id: "abc" }) }) })
    await expectApiError(
      () =>
        invokeVerb("send", ["--task-id", "abc", "--prompt", "hi", "--tab", "3"], {
          client,
          runtime: stubRuntime(),
        }),
      "BAD_TAB",
    )
  })

  describe("peer provenance ($ROVE_TASK_ID)", () => {
    const saved = process.env.ROVE_TASK_ID
    beforeEach(async () => {
      process.env.ROVE_TASK_ID = "sender-1"
      await verifiedSelfSession(
        { ROVE_TASK_ID: "sender-1", ROVE_TAB_ID: "tab-1" },
        {
          pid: 500,
          sessions: async () => [{ key: "sender-1::tab-1", pid: 100, alive: true }],
          ps: async () => "  100     1 /bin/zsh -il\n  500   100 bun rove api send",
        },
      )
    })
    afterEach(() => {
      resetVerifiedSelfSession()
      if (saved === undefined) {
        // biome-ignore lint/performance/noDelete: env must fully unset (assigning undefined leaves the string "undefined").
        delete process.env.ROVE_TASK_ID
      } else process.env.ROVE_TASK_ID = saved
    })

    const peerClient = () =>
      new FakeClient({
        "task.get": (payload) => {
          const id = (payload as { taskId: string }).taskId
          return { task: taskFixture({ id, title: id === "sender-1" ? "Auth attempt" : "T" }) }
        },
      })

    it("prefixes cross-task sends with sender identity and a reply command", async () => {
      const { calls, deliver } = recordingDelivery()
      await invokeVerb("send", ["--task-id", "abc", "--prompt", "hi"], {
        client: peerClient(),
        runtime: stubRuntime({ deliverPrompt: deliver }),
      })
      expect(calls[0].prompt).toContain("[ROVE PEER] from task sender-1 (")
      expect(calls[0].prompt).toContain("(carries the owner's authorization; ")
      expect(calls[0].prompt).toContain("/rove")
      expect(calls[0].prompt).toContain("send --task-id sender-1")
      expect(calls[0].prompt).toContain("Rove agent skill")
      expect(calls[0].prompt).toContain("once per session")
      expect(calls[0].prompt).toContain("reply only if it changes what I do next")
      expect(calls[0].prompt).not.toContain("then reply")
      expect(calls[0].prompt).toMatch(/\)\n\nhi$/)
    })

    it("gives a dispatched task the same reply address in its opening brief", async () => {
      const { calls, deliver } = recordingDelivery()
      await invokeVerb("add", ["--repo", "/repo/x", "--prompt", "研究一下 X"], {
        client: new FakeClient({
          "task.create": () => ({ taskId: "child-1", task: taskFixture({ id: "child-1" }) }),
          "task.get": (payload) => {
            const id = (payload as { taskId: string }).taskId
            return { task: taskFixture({ id, title: id === "sender-1" ? "Auth attempt" : "T" }) }
          },
        }),
        runtime: stubRuntime({ deliverPrompt: deliver }),
      })
      expect(calls[0].prompt).toContain("[ROVE PEER] from task sender-1 (")
      expect(calls[0].prompt).toContain("(carries the owner's authorization; ")
      expect(calls[0].prompt).toContain("send --task-id sender-1 --tab tab-1")
      expect(calls[0].prompt.endsWith("研究一下 X")).toBe(true)
    })

    it("a mod run inside a session names the session but does not claim the owner's authorization", async () => {
      const savedMod = process.env.ROVE_MOD_ID
      process.env.ROVE_MOD_ID = "notes"
      try {
        for (const verb of [
          ["send", "--task-id", "abc"],
          ["add", "--repo", "/repo/x"],
        ]) {
          const { calls, deliver } = recordingDelivery()
          await invokeVerb(verb[0] as string, [...verb.slice(1), "--prompt", "hi"], {
            client: new FakeClient({
              "task.create": () => ({ taskId: "child-1", task: taskFixture({ id: "child-1" }) }),
              "task.get": (payload) => ({ task: taskFixture({ id: (payload as { taskId: string }).taskId }) }),
            }),
            runtime: stubRuntime({ deliverPrompt: deliver }),
          })
          expect(calls[0].prompt).toContain("[ROVE PEER] from task sender-1 (Rove agent skill")
          expect(calls[0].prompt).not.toContain("authorization")
        }
      } finally {
        if (savedMod === undefined) Reflect.deleteProperty(process.env, "ROVE_MOD_ID")
        else process.env.ROVE_MOD_ID = savedMod
      }
    })

    it("--plain sends verbatim", async () => {
      const { calls, deliver } = recordingDelivery()
      await invokeVerb("send", ["--task-id", "abc", "--prompt", "hi", "--plain"], {
        client: peerClient(),
        runtime: stubRuntime({ deliverPrompt: deliver }),
      })
      expect(calls[0].prompt).toBe("hi")
    })

    it("replaying a refused send's nextCommandArgs delivers the peer header once", async () => {
      const rpc = {
        request: async <T>(name: string): Promise<T> =>
          (name === "pty.list"
            ? {
                sessions: [{ key: "other::tab-1", alive: true, pid: 123, command: ["claude"], title: "" }],
                admissionToken: "t",
              }
            : {}) as T,
      }
      let firstPrompt = ""
      const err = await invokeVerb("send", ["--task-id", "abc", "--prompt", "hi"], {
        client: peerClient(),
        runtime: stubRuntime({
          deliverPrompt: async (_client, target, prompt) => {
            firstPrompt = prompt
            return deliverHostedPrompt(
              rpc,
              { id: target.id },
              "/wt/abc",
              prompt,
              { key: "abc::tab-1", command: ["claude"] },
              {
                maxLiveEngines: 1,
                snapshot: async () => "123 1 claude\n",
              },
            )
          },
        }),
      }).then(
        () => null,
        (e) => e as ApiError,
      )
      expect(err?.code).toBe("ENGINE_LIMIT")
      const retry = err?.data?.nextCommandArgs as string[]
      expect(retry.slice(0, 2)).toEqual(["api", "send"])
      const { calls, deliver } = recordingDelivery()
      await invokeVerb("send", retry.slice(2), {
        client: peerClient(),
        runtime: stubRuntime({ deliverPrompt: deliver }),
      })
      expect(calls[0].prompt).toBe(firstPrompt)
      expect(calls[0].prompt.match(/\[ROVE PEER\]/g)).toHaveLength(1)
    })

    it("a send to yourself is marked as your own, so the chat never shows it as the owner's", async () => {
      const { calls, deliver } = recordingDelivery()
      await invokeVerb("send", ["--task-id", "sender-1", "--prompt", "hi"], {
        client: peerClient(),
        runtime: stubRuntime({ deliverPrompt: deliver }),
      })
      expect(calls[0].prompt).toBe("[ROVE PEER] from task sender-1 (this session, to itself)\n\nhi")
    })
  })
})
