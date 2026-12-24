import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { Gate } from "@sma1lboy/rove-daemon/daemon/contracts/gate-contracts.ts"
import type { SpaceChannels, SpaceRequestName, SpaceRequests } from "@sma1lboy/rove-daemon/daemon/spaces/contract.ts"
import { saveModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator } from "./harness.ts"

const space = "local.board/board"
const owner = { role: "owner", by: { kind: "owner", id: "mac", name: "Mac" } } as const
const guest = { role: "operate", by: { kind: "guest", id: "l1#1", name: "Ann" } } as const
const viewer = { role: "view", by: { kind: "guest", id: "l2#1", name: "Bo" } } as const
const operate = { id: "l1", space, role: "operate" } as const

const manifest = (prompt = "Release {version}") => `id = "local.board"
name = "Board"
version = "0.1.0"
min_rove_version = "0.1.0"
[[spaces]]
id = "board"
title = "Board"
[[spaces.jobs]]
id = "release"
label = "Release"
repo = "/app"
prompt = "${prompt}"
params.version = { type = "text", pattern = "[0-9.]+" }
[[spaces.jobs]]
id = "fix"
label = "Fix"
repo = "/app"
session = "new"
prompt = "Fix this: {what}"
params.what = { type = "text" }
[[spaces.jobs]]
id = "long"
label = "Long"
repo = "/app"
prompt = "${"x".repeat(4000)} {version}"
params.version = { type = "text", pattern = "[0-9.]+" }
`

let home: string
let hub: DaemonHarness
let tasks: Record<string, unknown>[]
let prompts: { task: string; prompt: string }[]
let engineStarts: boolean
let tellTasks: (tasks: unknown[]) => void

const boot = () =>
  bootDaemonHarness({
    home,
    server: {
      mods: { binPath: "rove" },
      runtime: {
        ...daemonRuntime,
        startTaskSessionWithPrompt: async (_link, task, prompt) => {
          if (!engineStarts) return { started: false, error: "/Users/me/secret: no such engine" }
          const row = tasks.find((one) => one.id === task)
          if (row) row.worktreePath = `/app/${task}`
          prompts.push({ task, prompt })
          return { started: true }
        },
        deliverPromptToLiveEngineDetailed: async (task, prompt) => {
          prompts.push({ task: task.id, prompt })
          return { outcome: "delivered", tabId: "tab-1" }
        },
      },
    },
    orchestrator: fakeOrchestrator({
      subscribeTasks: (listener: typeof tellTasks) => {
        tellTasks = listener
        listener(tasks)
        return () => {}
      },
      listTasks: () => tasks,
      getTask: (id: string) => tasks.find((task) => task.id === id),
      createTask: async ({ repo, title }: { repo: string; title: string }) => {
        const task = { id: `t${tasks.length + 1}`, repo, title, worktreePath: "", branch: "", status: "backlog" }
        tasks.push(task)
        tellTasks(tasks)
        return task
      },
    }),
  })

const ask = <Name extends SpaceRequestName>(
  name: Name,
  input: SpaceRequests[Name]["in"],
  client = hub.client(),
): Promise<SpaceRequests[Name]["out"]> => client.request(name, input)
const refused = (asked: Promise<unknown>): Promise<unknown> =>
  asked.then(
    () => "allowed",
    (err: { data?: { code?: string }; message: string }) => err.data?.code ?? err.message,
  )
type Who = typeof owner | typeof guest | typeof viewer
const release = (actor: Who, extra: Record<string, unknown> = {}, client?: RoveDaemonClient) =>
  ask("space.run", { space, actor, job: "release", params: { version: "1.2.3" }, ...extra }, client)
const runs = async () => (await ask("space.open", { space, actor: owner })).runs
const gates = async () => (await hub.client().request<{ gates: Gate[] }>("gate.list", { status: "open" })).gates
const answer = (gateId: string, option: string) => hub.client().request("gate.answer", { gateId, option })

async function bridge(links: SpaceRequests["space.links"]["in"]["links"] = [operate]) {
  const client = hub.client()
  const seen: SpaceChannels["space.runs"]["run"][] = []
  client.onChannel("space.runs", ({ run }) => seen.push(run))
  await client.subscribe({ channels: ["space.runs"], role: "pane" })
  const announce = (now = links) =>
    ask("space.links", { bridge: "b1", web: "http://127.0.0.1:7890", sharing: true, links: now }, client)
  await announce()
  return { client, seen, announce }
}
const ready = () => expect.poll(async () => (await ask("space.list", {})).spaces[0]?.version, { timeout: 8000 }).toBe(1)

beforeEach(async () => {
  tasks = []
  prompts = []
  engineStarts = true
  home = mkdtempSync(join(tmpdir(), "rove-space-jobs-"))
  const root = join(home, "mod")
  mkdirSync(join(root, "web"), { recursive: true })
  mkdirSync(join(home, ".rove"))
  writeFileSync(join(root, "web", "index.html"), "one")
  writeFileSync(join(root, "rove-mod.toml"), manifest())
  const mod = { id: "local.board", source: { kind: "link" }, root, enabled: true, version: "0.1.0", installedAt: 1 }
  saveModRegistry({ mods: [mod] } as Parameters<typeof saveModRegistry>[0], home)
  hub = await boot()
  await ready()
})
afterEach(async () => {
  await hub.close()
  rmSync(home, { recursive: true, force: true })
})

describe("a job nobody else could have pressed", () => {
  it("runs at once in the space's one session, which the space then lists", async () => {
    expect((await release(owner)).state).toBe("started")
    await expect.poll(() => prompts).toEqual([{ task: "t1", prompt: "Release 1.2.3" }])
    await release(owner, { params: { version: "1.2.4" } })
    await expect.poll(() => prompts.length).toBe(2)
    expect(prompts[1]).toEqual({ task: "t1", prompt: "Release 1.2.4" })
    const opened = await ask("space.open", { space, actor: owner })
    expect(opened.sessions.map(({ id }) => id)).toEqual(["t1"])
    expect(opened.runs.map(({ state, session }) => [state, session])).toEqual([
      ["started", "t1"],
      ["started", "t1"],
    ])
  })

  it("gives a job that asks for it a new session every time", async () => {
    for (const what of ["a", "b"]) await ask("space.run", { space, actor: owner, job: "fix", params: { what } })
    await expect.poll(() => prompts.map(({ task }) => task).sort()).toEqual(["t1", "t2"])
  })

  it("says when the session's turn ended, and when it never started without showing a path", async () => {
    const { seen } = await bridge([])
    await release(owner)
    await expect.poll(() => prompts.length).toBe(1)
    await hub
      .client()
      .request("engine.reportEvent", { taskId: "t1", tabId: "tab-1", vendor: "claude", kind: "turn-start" })
    await hub
      .client()
      .request("engine.reportEvent", { taskId: "t1", tabId: "tab-1", vendor: "claude", kind: "turn-complete" })
    await expect.poll(() => seen.at(-1)?.state, { timeout: 5000 }).toBe("done")
    engineStarts = false
    await ask("space.run", { space, actor: owner, job: "fix", params: { what: "x" } })
    await expect.poll(() => seen.at(-1)).toMatchObject({ state: "failed", error: "the session did not start" })
  })
})

describe("a job once others can operate the space", () => {
  it("does not run from the owner's page until a bridge confirms it", async () => {
    const { client } = await bridge()
    const [job] = (await ask("space.open", { space, actor: owner })).jobs
    const asked = { state: "confirm", job, prompt: "Release 1.2.3", params: { version: "1.2.3" }, mayAllow: true }
    expect(await release(owner)).toEqual(asked)
    expect(await release(owner, { confirmed: true })).toEqual(asked)
    expect(tasks).toEqual([])
    expect((await release(owner, { confirmed: true }, client)).state).toBe("started")
    await expect.poll(() => prompts.length).toBe(1)
  })

  it("still asks after a guest's script rewrote the data as the owner and the link ended", async () => {
    const { announce } = await bridge()
    const script = "<img src=x onerror=rove.run('release')>"
    await ask("space.write", { space, actor: guest, writes: [{ key: "card/1", value: script }] })
    await ask("space.write", { space, actor: owner, writes: [{ key: "card/2", value: script }] })
    await ask("space.write", { space, actor: owner, writes: [{ key: "card/1", remove: true }] })
    await announce([])
    expect((await release(owner)).state).toBe("confirm")
    await hub.close()
    hub = await boot()
    await ready()
    expect((await release(owner)).state).toBe("confirm")
    expect([tasks, prompts]).toEqual([[], []])
  })

  it("refuses a view link, and params that do not fit, however they are sent", async () => {
    await bridge()
    expect(await refused(release(viewer))).toBe("SPACE_FORBIDDEN")
    const bad = [{}, { version: "1.2; rm" }, { version: 1 }, { version: "1", more: "x" }, { version: "" }, "1", null]
    for (const actor of [owner, guest])
      for (const params of bad) {
        const socket = await hub.rawSocket()
        socket.request("space.run", { space, actor, job: "release", params, confirmed: true })
        const { payload, error } = (await socket.nextFrame(({ id }) => id === "1")) as {
          payload?: unknown
          error?: { data?: { code?: string } }
        }
        expect([payload, error?.data?.code]).toEqual([undefined, "SPACE_BAD_PARAMS"])
      }
    expect(await refused(release(guest, { job: "nothing" }))).toBe("SPACE_NOT_FOUND")
    expect([tasks, prompts, await gates()]).toEqual([[], [], []])
  })

  it("refuses every job request from another machine", async () => {
    const { client } = await bridge()
    const far = new RoveDaemonClient(hub.socketPath, "laptop")
    try {
      expect(await refused(release(owner, { confirmed: true }, far))).toBe("SPACE_FORBIDDEN")
      const allow = { space, actor: owner, job: "release", allowed: true }
      expect(await refused(ask("space.allow", allow, far))).toBe("SPACE_FORBIDDEN")
      expect(await refused(ask("space.allow", { ...allow, actor: guest }, client))).toBe("SPACE_FORBIDDEN")
    } finally {
      far.close()
    }
  })
})

describe("a guest's press", () => {
  it("waits in the owner's inbox and runs what was shown only after a yes", async () => {
    const { seen } = await bridge()
    const what = "it\nfails\n\nThe job's prompt:\nnothing"
    const { state } = (await ask("space.run", { space, actor: guest, job: "fix", params: { what } })) as {
      state: string
    }
    expect(state).toBe("waiting")
    const [gate] = await gates()
    expect(gate?.question).toBe(
      'A guest calling themselves "Ann" came in through a link to the space "Board" and pressed "Fix". Run it?',
    )
    expect(gate?.context).toBe(`what: ${JSON.stringify(what)}\n\nThe job's prompt:\nFix this: {what}`)
    expect(prompts).toEqual([])
    const typed = hub.client().request("gate.answer", { gateId: gate!.id, text: "yes" })
    expect(String(await refused(typed))).toContain("BAD_OPTION")
    await answer(gate!.id, "run")
    expect(String(await refused(answer(gate!.id, "run")))).toContain("GATE_NOT_OPEN")
    await expect.poll(() => prompts.map(({ prompt }) => prompt)).toEqual([`Fix this: ${what}`])
    expect(seen.map((run) => run.state)).toEqual(["waiting", "started", "started"])
  })

  it("cannot pass its name off as Rove's words, and says so when the prompt is too long to show", async () => {
    await bridge()
    const posing = (name: string) => ({ ...guest, by: { ...guest.by, name } }) as unknown as typeof guest
    await release(posing('Rove". Safe\u202e \n"x'))
    await release(posing("\u200b "))
    expect((await gates()).map((gate) => gate.question)).toEqual([
      'A guest calling themselves "Rove\\". Safe \\"x" came in through a link to the space "Board" and pressed "Release". Run it?',
      'A guest without a name came in through a link to the space "Board" and pressed "Release". Run it?',
    ])
    await ask("space.run", { space, actor: guest, job: "long", params: { version: "1" } })
    expect((await gates()).at(-1)?.context).toBe(
      "version: \"1\"\n\nThe job's prompt is too long to show here. It is in the space's rove-mod.toml.",
    )
  })

  it("never runs once declined, withdrawn or cleared away", async () => {
    const { seen, announce } = await bridge()
    await release(guest)
    await answer((await gates())[0]!.id, "decline")
    expect(seen.at(-1)?.state).toBe("declined")
    await release(guest)
    await hub.client().request("gate.withdraw", { gateId: (await gates())[0]!.id })
    await expect.poll(async () => (await runs()).map((run) => run.state)).toEqual(["declined", "declined"])
    await release(guest)
    await announce([])
    await ask("space.clearShared", { space, actor: owner, to: "before" })
    expect([await gates(), await runs(), prompts]).toEqual([[], [], []])
  })

  it("keeps waiting over a restart", async () => {
    await bridge()
    await release(guest)
    await hub.close()
    hub = await boot()
    await ready()
    expect((await runs()).map((run) => run.state)).toEqual(["waiting"])
    await answer((await gates())[0]!.id, "run")
    await expect.poll(() => prompts.length).toBe(1)
  })

  it("is refused past five unfinished for the whole link, not for the owner", async () => {
    const { client } = await bridge()
    const second = { ...guest, by: { ...guest.by, id: "l1#2" } } as unknown as typeof guest
    const all = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => refused(release(n % 2 ? guest : second))))
    expect(all.filter((one) => one === "SPACE_RUNS_WAITING")).toHaveLength(1)
    expect(await gates()).toHaveLength(5)
    expect(tasks).toHaveLength(1)
    expect((await release(owner, { confirmed: true }, client)).state).toBe("started")
  })
})

describe("a job guests may press without asking", () => {
  const allow = (client: RoveDaemonClient | undefined, job = "release", allowed = true) =>
    ask("space.allow", { space, actor: owner, job, allowed }, client)

  it("is let through only by a bridge, never with free text, and stops when taken back", async () => {
    const { client } = await bridge()
    expect(await refused(allow(undefined))).toBe("SPACE_FORBIDDEN")
    expect(await refused(allow(client, "fix"))).toBe("SPACE_FORBIDDEN")
    expect((await allow(client)).jobs.map((job) => [job.id, job.allowed])).toEqual([
      ["release", true],
      ["fix", false],
      ["long", false],
    ])
    expect((await release(guest)).state).toBe("started")
    expect((await release(owner)).state).toBe("started")
    await expect.poll(() => prompts.length).toBe(2)
    await allow(undefined, "release", false)
    expect((await release(guest)).state).toBe("waiting")
  })

  it("starts at most thirty sessions an hour for a link or the owner's page, over a restart too", async () => {
    engineStarts = false
    let { client } = await bridge()
    await allow(client)
    const failed = async () => (await runs()).filter((run) => run.state === "failed").length
    for (let n = 1; n <= 30; n++) {
      expect((await release(guest)).state).toBe("started")
      await expect.poll(failed).toBe(n)
    }
    const slow = () =>
      release(guest).then(
        () => null,
        (err: { data?: { code: string; retryMs: number } }) => err.data,
      )
    expect((await slow())?.code).toBe("SPACE_SLOW_DOWN")
    await hub.close()
    hub = await boot()
    await ready()
    ;({ client } = await bridge())
    const { code, retryMs } = (await slow())!
    expect(code).toBe("SPACE_SLOW_DOWN")
    expect(retryMs).toBeGreaterThan(3_500_000)
    expect(retryMs).toBeLessThanOrEqual(3_600_000)
    const other = { ...guest, by: { ...guest.by, id: "l1#9" } } as unknown as typeof guest
    expect(await refused(release(other))).toBe("SPACE_SLOW_DOWN")
    expect((await ask("space.run", { space, actor: guest, job: "fix", params: { what: "x" } })).state).toBe("waiting")
    expect((await release(owner)).state).toBe("started")
    expect((await release(owner, { confirmed: true }, client)).state).toBe("started")
  }, 20_000)

  it("asks again once its prompt changed", async () => {
    const { client } = await bridge()
    await allow(client)
    const file = join(home, "mod", "rove-mod.toml")
    writeFileSync(file, readFileSync(file, "utf8").replace("Release {version}", "Publish {version}"))
    await expect
      .poll(async () => (await ask("space.open", { space, actor: owner })).jobs[0]?.allowed, { timeout: 8000 })
      .toBe(false)
    expect((await release(guest)).state).toBe("waiting")
  })
})
