import { beforeEach, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseFlags } from "@sma1lboy/rove-api/cli/api/verbs/flags.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { MAX_ATTACHMENT_BYTES, matchesMagic } from "../src/ops/files/attachments.ts"
import { type TerminalOpDeps, terminalOps } from "../src/ops/session/terminal.ts"
import { promptOn, taskOpDeps } from "../src/ops/tasks/tasks-shared.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { attentionRows } from "../src/rove-ops.ts"
import { BridgeError } from "../src/transport/protocol.ts"
import { isolateTaskOpDeps } from "./task-ops-harness.ts"

isolateTaskOpDeps()

type Call = { kind: "verb" | "rpc"; name: string; argv?: readonly string[]; payload?: unknown }

function fakeApi(replies: Record<string, unknown> = {}): { api: BridgeApi; calls: Call[] } {
  const calls: Call[] = []
  return {
    calls,
    api: {
      async verb<T>(name: string, argv: readonly string[]): Promise<T> {
        calls.push({ kind: "verb", name, argv })
        return (replies[name] ?? {}) as T
      },
      async rpc<T>(name: string, payload?: unknown): Promise<T> {
        calls.push({ kind: "rpc", name, payload })
        return (replies[name] ?? {}) as T
      },
    },
  }
}

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)])
const written: Array<{ path: string; bytes: Uint8Array }> = []
beforeEach(() => {
  written.length = 0
})

function deps(over: Partial<TerminalOpDeps> = {}): TerminalOpDeps {
  return {
    attachmentsDir: () => "/home/.rove/attachments",
    now: () => new Date("2026-10-05T12:00:00Z"),
    nonce: () => "deadbeef",
    writeFile: (path, bytes) => void written.push({ path, bytes }),
    sendToMachine: async (alias, path) => `${alias}:${path}`,
    readTab: () => undefined,
    planHandoff: async () => ({ kind: "no-session" }),
    prPrompt: async () => "make a PR",
    ...over,
  }
}

const TASK = "01M4756MVZKGC84R07M659BEJW"

async function run(op: string, args: Record<string, unknown>, d: Partial<TerminalOpDeps> = {}, replies = {}) {
  const { api, calls } = fakeApi(replies)
  const spec = terminalOps(deps(d))[op]
  if (!spec) throw new Error(`no op ${op}`)
  const result = await spec.run(args, { api })
  return { result, calls }
}

describe("tab.states", () => {
  test("returns only the asked task's per-tab state and drops malformed entries", async () => {
    const { result, calls } = await run(
      "tab.states",
      { taskId: TASK },
      {},
      {
        "debug.inspect": {
          activity: {
            tabs: {
              [TASK]: { "tab-1": { state: "running", at: 5 }, "tab-2": { state: 7 } },
              other: { "tab-1": { state: "dead", at: 1 } },
            },
          },
        },
      },
    )
    expect(result).toEqual({ tabs: { "tab-1": { state: "running", at: 5 } } })
    expect(calls).toEqual([{ kind: "rpc", name: "debug.inspect", payload: undefined }])
  })

  test("a daemon with no activity answers an empty map", async () => {
    expect((await run("tab.states", { taskId: TASK }, {}, { "debug.inspect": {} })).result).toEqual({ tabs: {} })
  })
})

describe("tab.rename", () => {
  test("builds exactly `update --tab` and keeps a flag-looking title a value", async () => {
    const { calls } = await run("tab.rename", { taskId: TASK, tabId: "tab-2", title: "--force" })
    expect(calls).toHaveLength(1)
    const [call] = calls
    expect(call?.name).toBe("update")
    const { flags } = parseFlags([...(call?.argv ?? [])])
    expect(flags.get("task-id")).toBe(TASK)
    expect(flags.get("tab")).toBe("tab-2")
    expect(flags.get("title")).toBe("--force")
    expect(flags.has("force")).toBe(false)
  })

  test.each([
    { taskId: "--x", tabId: "tab-1", title: "a" },
    { taskId: TASK, tabId: "tab-x", title: "a" },
    { taskId: TASK, tabId: "tab-1", title: "  " },
    { taskId: TASK, tabId: "tab-1", title: "a\nb" },
    { taskId: TASK, tabId: "tab-1", title: "x".repeat(81) },
  ])("refuses a bad id, an empty, multi-line or over-long title: %p", async (args) => {
    await expect(run("tab.rename", args)).rejects.toThrow()
  })
})

describe("tab.interrupt", () => {
  test("targets the task, or one exact tab when given", async () => {
    expect((await run("tab.interrupt", { taskId: TASK })).calls).toEqual([
      { kind: "verb", name: "interrupt", argv: [`--task-id=${TASK}`] },
    ])
    expect((await run("tab.interrupt", { taskId: TASK, tabId: "tab-3" })).calls[0]?.argv).toEqual([
      `--task-id=${TASK}`,
      "--tab=tab-3",
    ])
    await expect(run("tab.interrupt", { taskId: TASK, tabId: "nope" })).rejects.toThrow("not a tab id")
  })
})

describe("tab.forkTask", () => {
  const base = { repo: "/repos/api", baseBranch: "feat/x", prompt: "try it" }

  test("one `add` branched from the task's branch; attempts add --count", async () => {
    const pick = { engine: "claude", model: "opus", effort: "max" }
    const single = await run("tab.forkTask", { ...base, ...pick }, {}, { add: { taskId: "T9" } })
    expect(single.result).toEqual({ taskIds: ["T9"] })
    expect(single.calls).toEqual([
      {
        kind: "verb",
        name: "add",
        argv: [
          "--repo=/repos/api",
          "--base-branch=feat/x",
          "--prompt=try it",
          "--command=claude",
          "--model=opus",
          "--effort=max",
        ],
      },
    ])
    const fan = await run(
      "tab.forkTask",
      { ...base, count: 3 },
      {},
      { add: { groupId: "G1", tasks: [{ taskId: "A" }, { taskId: "B" }, { taskId: "C" }] } },
    )
    expect(fan.result).toEqual({ taskIds: ["A", "B", "C"], groupId: "G1" })
    expect(fan.calls[0]?.argv).toContain("--count=3")
  })

  test.each<Record<string, unknown>>([
    { baseBranch: "--force" },
    { baseBranch: "a..b" },
    { baseBranch: "a b" },
    { baseBranch: "x.lock" },
    { baseBranch: "" },
    { repo: "relative/path" },
    { engine: "claude --dangerously-skip-permissions" },
    { count: 6 },
    { count: 0 },
    { prompt: "   " },
  ])("refuses option-like or malformed branches, repos and engines; caps attempts at 5: %p", async (bad) => {
    await expect(run("tab.forkTask", { ...base, ...bad }, {}, { add: { taskId: "T" } })).rejects.toThrow()
  })

  test("a reply naming no task is an error, never a silent success", async () => {
    await expect(run("tab.forkTask", base, {}, { add: {} })).rejects.toThrow("no task was created")
  })

  test("a fork on a picked engine makes it the next New conversation default; a failed fork does not", async () => {
    const remembered: string[] = []
    taskOpDeps.rememberEngine = (engine) => void remembered.push(engine)
    await run("tab.forkTask", { ...base, engine: "codex" }, {}, { add: { taskId: "T9" } })
    await run("tab.forkTask", base, {}, { add: { taskId: "T10" } })
    await expect(run("tab.forkTask", { ...base, engine: "claude" }, {}, { add: {} })).rejects.toThrow()
    expect(remembered).toEqual(["codex"])
  })

  describe("with the source task", () => {
    function refusingFork() {
      const calls: Call[] = []
      const api: BridgeApi = {
        async verb<T>(name: string, argv: readonly string[]): Promise<T> {
          calls.push({ kind: "verb", name, argv })
          if (argv.some((a) => a.startsWith("--fork="))) {
            throw new BridgeError("FORK_UNSUPPORTED", "FORK_UNSUPPORTED: the volume cannot clone files")
          }
          return { taskId: "PLAIN" } as T
        },
        async rpc<T>(): Promise<T> {
          return {} as T
        },
      }
      return { api, calls }
    }

    test("a single attempt forks the source task, titled from the prompt", async () => {
      const { result, calls } = await run("tab.forkTask", { ...base, forkFrom: TASK }, {}, { add: { taskId: "F1" } })
      expect(result).toEqual({ taskIds: ["F1"], forked: true })
      expect(calls[0]?.argv).toEqual([`--fork=${TASK}`, "--title=try it", "--prompt=try it"])
    })

    test("falls back to a plain task from the branch and reports why the uncommitted work stayed", async () => {
      const { api, calls } = refusingFork()
      const spec = terminalOps(deps())["tab.forkTask"]
      const result = await spec?.run({ ...base, forkFrom: TASK }, { api })
      expect(result).toEqual({ taskIds: ["PLAIN"], forkRefused: "the volume cannot clone files" })
      expect(calls.map((c) => c.argv?.[0])).toEqual([`--fork=${TASK}`, "--repo=/repos/api"])
    })

    test("a fan-out of attempts never forks: one clone cannot be shared", async () => {
      const { calls } = await run(
        "tab.forkTask",
        { ...base, forkFrom: TASK, count: 2 },
        {},
        { add: { tasks: [{ taskId: "A" }, { taskId: "B" }] } },
      )
      expect(calls).toHaveLength(1)
      expect(calls[0]?.argv).toContain("--count=2")
      expect(calls[0]?.argv?.some((arg) => arg.startsWith("--fork="))).toBe(false)
    })
  })
})

describe("tab.handoff", () => {
  const reply = { "get-task": { task: { id: TASK, worktreePath: "/wt", vendor: "claude" } } }

  test("plans from the persisted tab, in the task's worktree, and returns the brief", async () => {
    const tab = { kind: "engine", id: "tab-2", sessionId: "s1", vendor: "codex" } as unknown as TerminalTab
    let seen: unknown[] = []
    const { result } = await run(
      "tab.handoff",
      { taskId: TASK, tabId: "tab-2" },
      {
        readTab: () => tab,
        planHandoff: async (active, source, worktree) => {
          seen = [active, source, worktree]
          return { kind: "handoff", prompt: "read /t.jsonl" }
        },
      },
      reply,
    )
    expect(result).toEqual({ kind: "handoff", prompt: "read /t.jsonl" })
    expect(seen).toEqual([tab, "codex", "/wt"])
  })

  test("a refusal carries its reason; a task without a worktree is refused before planning", async () => {
    const { result } = await run(
      "tab.handoff",
      { taskId: TASK, tabId: "tab-1" },
      { planHandoff: async () => ({ kind: "no-transcript", engine: "Kimi" }) },
      reply,
    )
    expect(result).toEqual({ kind: "no-transcript", engine: "Kimi" })
    await expect(
      run("tab.handoff", { taskId: TASK, tabId: "tab-1" }, {}, { "get-task": { task: { id: TASK } } }),
    ).rejects.toThrow("no worktree")
  })

  test("an engine with no readable session hands over the end of its terminal screen", async () => {
    const { result } = await run(
      "tab.handoff",
      { taskId: TASK, tabId: "tab-1" },
      { planHandoff: async () => ({ kind: "no-session" }) },
      { ...reply, "read-output": { terminal: { tail: ["$ make", "tests passed, deploy next"] } } },
    )
    expect(result).toMatchObject({ kind: "handoff" })
    expect((result as { prompt: string }).prompt).toContain("tests passed, deploy next")
  })
})

describe("tab.requestPR", () => {
  test("sends the built PR prompt verbatim with --plain, to the exact tab when named", async () => {
    const { calls } = await run(
      "tab.requestPR",
      { taskId: TASK, tabId: "tab-2" },
      { prPrompt: async (wt) => `PR from ${wt}` },
      { "get-task": { task: { id: TASK, worktreePath: "/wt" } } },
    )
    expect(calls.map((c) => c.name)).toEqual(["get-task", "send"])
    expect(calls[1]?.argv).toEqual([`--task-id=${TASK}`, "--plain", "--prompt=PR from /wt", "--tab=tab-2"])
  })

  test("on another machine it names that session's branch, not what git says at that path here", async () => {
    const { api, calls } = fakeApi({ "get-task": { task: { id: TASK, worktreePath: "/wt", branch: "feat" } } })
    await terminalOps(deps())["tab.requestPR"]?.run({ taskId: TASK }, { api: { ...api, machineOf: () => "mac" } })
    const prompt = calls.at(-1)?.argv?.find((arg) => arg.startsWith("--prompt=")) ?? ""
    expect(prompt).toContain("The current branch is feat.")
    for (const wrong of ["--base", "{{", "/wt"]) expect(prompt).not.toContain(wrong)
  })
})

describe("tab.send", () => {
  test("a blank message is refused before anything reaches the engine", async () => {
    await expect(run("tab.send", { taskId: TASK, tabId: "tab-1", prompt: "  \n " })).rejects.toMatchObject({
      code: "BAD_ARGS",
    })
  })

  test("an undelivered send keeps the composer's draft: delivered is false with the engine's reason", async () => {
    const { result } = await run(
      "tab.send",
      { taskId: TASK, tabId: "tab-1", prompt: "hi" },
      {},
      {
        send: { delivered: false, targetDetail: "no engine process" },
      },
    )
    expect(result).toEqual({ delivered: false, reason: "no engine process" })
  })
})

describe("attachment.put", () => {
  const put = (mime: string, bytes: Uint8Array) =>
    run("attachment.put", { mime, data: Buffer.from(bytes).toString("base64") })

  test("writes a generated name under the attachments dir and returns the absolute path", async () => {
    const { result } = await put("image/png", PNG)
    expect(result).toEqual({
      path: "/home/.rove/attachments/attach-20261005-deadbeef.png",
      kind: "image",
      bytes: PNG.length,
    })
    expect(written[0]?.path).toBe("/home/.rove/attachments/attach-20261005-deadbeef.png")
    expect(Buffer.from(written[0]?.bytes ?? []).equals(PNG)).toBe(true)
  })

  test("for a task on another machine the file is copied there, and the path is that machine's", async () => {
    const spec = terminalOps(deps())["attachment.put"]
    const api = { ...fakeApi({}).api, machineOf: (id: string) => (id === "deck:T1" ? "deck" : undefined) }
    const args = { mime: "image/png", data: PNG.toString("base64") }
    const local = "/home/.rove/attachments/attach-20261005-deadbeef.png"
    expect(await spec?.run({ ...args, task: "deck:T1" }, { api })).toMatchObject({ path: `deck:${local}` })
    expect(await spec?.run({ ...args, task: TASK }, { api })).toMatchObject({ path: local })
  })

  test("a first prompt for an engine on another machine names its attachments there, and nothing else moves", async () => {
    taskOpDeps.attachmentsDir = () => "/home/.rove/attachments"
    taskOpDeps.sendToMachine = async (alias, path) => `${alias}:${path}`
    const stored = "/home/.rove/attachments/attach-1.png"
    expect(await promptOn("pc", `see ${stored}\n\nimages[0]: ${stored}\nfiles[1]: /etc/hosts`)).toBe(
      `see pc:${stored}\n\nimages[0]: pc:${stored}\nfiles[1]: /etc/hosts`,
    )
  })

  test("a message sent again to a session on another machine names its attachments there", async () => {
    taskOpDeps.attachmentsDir = () => "/home/.rove/attachments"
    taskOpDeps.sendToMachine = async (alias, path) => `${alias}:${path}`
    taskOpDeps.isHere = (path) => !path.endsWith("attach-there.png")
    const { api, calls } = fakeApi({ send: { delivered: true } })
    const args = {
      taskId: TASK,
      tabId: "tab-1",
      prompt: "images[0]: /home/.rove/attachments/attach-1.png\nimages[1]: /home/.rove/attachments/attach-there.png",
    }
    await terminalOps(deps())["tab.send"]?.run(args, { api: { ...api, machineOf: () => "pc" } })
    expect(JSON.stringify(calls)).toContain("images[0]: pc:/home/.rove/attachments/attach-1.png")
    expect(JSON.stringify(calls)).toContain("images[1]: /home/.rove/attachments/attach-there.png")
  })

  test("any other file is stored under its own extension, and a name cannot steer the path", async () => {
    const csv = { data: Buffer.from("a,b\n").toString("base64") }
    expect((await run("attachment.put", { ...csv, mime: "text/csv", name: "Q3 report.CSV" })).result).toMatchObject({
      path: "/home/.rove/attachments/attach-20261005-deadbeef-Q3-report.csv",
      kind: "file",
    })
    expect((await run("attachment.put", { ...csv, name: "../../.ssh/authorized_keys" })).result).toMatchObject({
      path: "/home/.rove/attachments/attach-20261005-deadbeef-authorized_keys.bin",
    })
  })

  test("a file that claims an image or PDF type, by mime or by name, must start like one", async () => {
    await expect(
      run("attachment.put", { name: "shot.png", data: Buffer.from("text").toString("base64") }),
    ).rejects.toThrow("not a png")
    await expect(put("application/pdf", PNG)).rejects.toThrow("not a pdf")
    await expect(put("image/png", Buffer.from("not an image"))).rejects.toThrow("not a png")
    const riff = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE")])
    await expect(put("image/webp", riff)).rejects.toThrow("not a webp")
    expect(written).toHaveLength(0)
  })

  test("accepts a real PDF and WebP header", async () => {
    expect(matchesMagic("application/pdf", Buffer.from("%PDF-1.7 body"))).toBe(true)
    expect(matchesMagic("image/webp", Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP")]))).toBe(
      true,
    )
  })

  test("over the size cap is refused with TOO_LARGE before anything is written", async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(MAX_ATTACHMENT_BYTES)])
    await expect(put("image/png", big)).rejects.toMatchObject({ code: "TOO_LARGE" })
    expect(written).toHaveLength(0)
  })
})

describe("attachment.get", () => {
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

  test("answers a stored image, and refuses a path outside the attachments folder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-attach-"))
    const outside = mkdtempSync(join(tmpdir(), "rove-elsewhere-"))
    writeFileSync(join(dir, "a.png"), PNG)
    writeFileSync(join(outside, "b.png"), PNG)
    const get = (path: string) => run("attachment.get", { path }, { attachmentsDir: () => dir })

    expect((await get(join(dir, "a.png"))).result).toEqual({ base64: PNG.toString("base64") })
    await expect(get(join(outside, "b.png"))).rejects.toThrow("not a stored attachment")
    await expect(get(join(dir, "..", "x", "b.png"))).rejects.toThrow(BridgeError)
  })
})

describe("attachment.part", () => {
  const b64 = (text: string | Uint8Array) => Buffer.from(text).toString("base64")
  const sha = (text: string | Uint8Array) => createHash("sha256").update(text).digest("hex")
  const inTmp = () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-parts-"))
    return { dir, part: (args: Record<string, unknown>) => run("attachment.part", args, { attachmentsDir: () => dir }) }
  }

  test("parts sent in turn become one file, named as attachment.put names it", async () => {
    const { dir, part } = inTmp()
    const first = (await part({ name: "big log.txt", offset: 0, data: b64("hello ") })).result as { upload: string }
    expect(readdirSync(dir)).toEqual([`upload-${first.upload}.part`])
    const last = await part({ name: "big log.txt", upload: first.upload, offset: 6, data: b64("world"), done: true })
    expect(last.result).toEqual({ path: join(dir, "attach-20261005-deadbeef-big-log.txt"), kind: "file", bytes: 11 })
    expect(readdirSync(dir).sort()).toEqual(
      ["attach-20261005-deadbeef-big-log.txt", `upload-${first.upload}.done`].sort(),
    )
    expect(readFileSync(join(dir, "attach-20261005-deadbeef-big-log.txt"), "utf8")).toBe("hello world")
    const again = await part({ name: "big log.txt", upload: first.upload, offset: 6, data: b64("world"), done: true })
    expect(again.result).toEqual(last.result)
    expect(readdirSync(dir).filter((name) => name.startsWith("attach-"))).toHaveLength(1)
  })

  test("a part sent twice is accepted once, and a different part at the same place is refused", async () => {
    const { part } = inTmp()
    const { upload } = (await part({ offset: 0, data: b64("abc") })).result as { upload: string }
    expect((await part({ upload, offset: 0, data: b64("abc") })).result).toEqual({ upload, bytes: 3 })
    await expect(part({ upload, offset: 0, data: b64("xyz") })).rejects.toThrow("stands at 3")
    await expect(part({ upload: "../../etc", offset: 3, data: b64("x") })).rejects.toThrow("not an id")
    await expect(part({ upload: "0123456789abcdef", offset: 3, data: b64("x") })).rejects.toThrow("no such upload")
    expect((await part({ upload, offset: 3, data: b64("d") })).result).toEqual({ upload, bytes: 4 })
  })

  test("a client-chosen upload id starts an upload, and a lost last answer is answered again without a second file", async () => {
    const { dir, part } = inTmp()
    const upload = "0123456789abcdef"
    expect((await part({ upload, name: "big log.txt", offset: 0, data: b64("hello ") })).result).toEqual({
      upload,
      bytes: 6,
    })
    const last = await part({
      upload,
      name: "big log.txt",
      offset: 6,
      data: b64("world"),
      done: true,
      sha256: sha("hello world"),
    })
    expect(last.result).toMatchObject({ path: join(dir, "attach-20261005-deadbeef-big-log.txt"), kind: "file" })
    const again = await part({ upload, name: "big log.txt", offset: 6, data: b64("world"), done: true })
    expect(again.result).toEqual(last.result)
    expect(readdirSync(dir).filter((name) => name.startsWith("attach-"))).toHaveLength(1)
    expect(readFileSync(join(dir, "attach-20261005-deadbeef-big-log.txt"), "utf8")).toBe("hello world")
  })

  test("a checksum that does not match is refused and leaves nothing behind; a matching one is stored", async () => {
    const { dir, part } = inTmp()
    await expect(
      part({
        upload: "0123456789abcdef",
        name: "big log.txt",
        offset: 0,
        data: b64("hello"),
        done: true,
        sha256: sha("bye"),
      }),
    ).rejects.toMatchObject({ code: "SHA_MISMATCH" })
    expect(readdirSync(dir)).toEqual([])
    expect(
      (
        await part({
          upload: "abcdef0123456789",
          name: "big.log.txt",
          offset: 0,
          data: b64("hello"),
          done: true,
          sha256: sha("hello"),
        })
      ).result,
    ).toMatchObject({ bytes: 5 })
  })

  test("a finished upload that is not the image it claims to be is removed", async () => {
    const { dir, part } = inTmp()
    await expect(part({ name: "shot.png", offset: 0, data: b64("not an image"), done: true })).rejects.toThrow(
      "not a png",
    )
    expect(readdirSync(dir)).toEqual([])
    expect((await part({ name: "shot.png", offset: 0, data: b64(PNG), done: true })).result).toMatchObject({
      kind: "image",
    })
  })
})

describe("attention rows", () => {
  const task = (id: string, resumeAt?: string) => ({ id, ...(resumeAt ? { quotaResume: { resumeAt } } : {}) }) as never

  test("a rate-limited item carries its task's resume time; other states and routines do not", () => {
    const base = { tabId: "tab-1", unread: true, at: 1 }
    const rows = attentionRows(
      [
        { ...base, taskId: "a", state: "rate_limited" },
        { ...base, taskId: "a", state: "turn_complete" },
        {
          ...base,
          taskId: null,
          tabId: null,
          state: "routine_failed",
          detail: { routine: { automationId: "r", name: "nightly", status: "x" } },
        },
      ] as never,
      [task("a", "2026-10-05T15:14:00Z")],
    )
    expect(rows[0]).toMatchObject({ resumeAt: "2026-10-05T15:14:00Z" })
    expect(rows[1]).not.toHaveProperty("resumeAt")
    expect(rows[2]).toMatchObject({ label: "nightly", automationId: "r" })
    expect(rows[2]).not.toHaveProperty("resumeAt")
  })

  test("without a quotaResume the row keeps the old shape", () => {
    const [row] = attentionRows([{ taskId: "a", tabId: null, state: "rate_limited", unread: true, at: 2 }] as never, [
      task("a"),
    ])
    expect(Object.keys(row ?? {}).sort()).toEqual(["at", "episodeKey", "state", "tabId", "taskId", "unread"])
  })

  test("a report_missing item exposes its delivery id, the only key that can dismiss it", () => {
    const rows = attentionRows(
      [
        {
          taskId: "a",
          tabId: null,
          state: "report_missing",
          unread: true,
          at: 3,
          detail: { delivery: { id: "d-12", cause: "turn-complete" } },
        },
      ] as never,
      [task("a")],
    )
    expect(rows[0]).toMatchObject({ state: "report_missing", taskId: "a", deliveryId: "d-12" })
  })
})
