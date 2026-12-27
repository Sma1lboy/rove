import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import {
  type SelfSessionProbe,
  resetVerifiedSelfSession,
  verifiedSelfSession,
} from "@sma1lboy/rove-api/cli/api/runtime/dispatcher.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { FakeClient, expectApiError, recordingDelivery, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const RUNS = ["--prompt", "--prompt-file", "--start", "--worktree-only", "--count", "--agents"]

const root = taskFixture({ id: "root", repo: "/work/web" })
const kid = taskFixture({ id: "kid", repo: "/work/web", parentTaskId: "root", sharesWorkspaceOf: "root" })
const elsewhere = taskFixture({ id: "api-task", repo: "/work/api" })

const kidProbe: SelfSessionProbe = {
  pid: 500,
  sessions: async () => [{ key: "kid::tab-1", pid: 100, alive: true }],
  ps: async () => ["  100     1 /bin/zsh -il", "  200   100 claude", "  500   200 bun rove api add"].join("\n"),
}
const asKid = () => verifiedSelfSession({ ROVE_TASK_ID: "kid", ROVE_TAB_ID: "tab-1" }, kidProbe)

function createClient(tasks: Record<string, unknown>[] = [root, kid], spawnTask?: Record<string, unknown>) {
  return new FakeClient({
    "task.list": () => ({ tasks }),
    "task.get": (payload) => {
      const taskId = payload && typeof payload === "object" && "taskId" in payload ? payload.taskId : undefined
      return { task: tasks.find((t) => t.id === taskId) }
    },
    "tabs.get": () => ({
      state: { tabs: [{ kind: "engine", id: "tab-1", spawned: true }], activeId: "tab-1" },
      rev: 1,
    }),
    "task.openDir": () => ({ taskId: "d1", task: taskFixture({ id: "d1", kind: "dir" }) }),
    "task.create": (_p, i) => ({ taskId: `c${i + 1}`, task: taskFixture({ id: `c${i + 1}` }) }),
    "task.spawn": (_p, i) => ({
      taskId: spawnTask ? String(spawnTask.id) : `s${i + 1}`,
      task: spawnTask ?? taskFixture({ id: `s${i + 1}` }),
      parentDirty: i === 0,
      sharedLinks: [],
    }),
    "task.setPrompt": () => ({}),
    "task.delete": () => ({}),
  })
}

const run = (client: FakeClient, argv: string[], deliver = recordingDelivery().deliver, isRepo = true) =>
  invokeVerb("add", RUNS.some((flag) => argv.includes(flag)) ? argv : [...argv, "--start"], {
    client,
    runtime: stubRuntime({
      deliverPrompt: deliver,
      isUsableRepo: async () => isRepo,
      openTab: async () => ({
        tab: { kind: "engine" as const, id: "tab-1", title: null, ordinal: 1 },
        session: "t1::tab-1",
      }),
    }),
  })

beforeEach(() => {
  resetVerifiedSelfSession()
  Reflect.deleteProperty(process.env, "ROVE_TASK_ID")
  Reflect.deleteProperty(process.env, "ROVE_TAB_ID")
})
afterEach(resetVerifiedSelfSession)

describe("add from a verified rove session", () => {
  it("nests under the calling task, cuts from its tip, and still records the exact task and tab as dispatcher", async () => {
    await asKid()
    const client = createClient()

    const reply = (await run(client, ["--repo", "/work/web"])) as { parentDirty: boolean }

    const [spawn] = client.requests.filter((r) => r.name === "task.spawn")
    expect(client.requestNames).not.toContain("task.create")
    expect(spawn?.payload).toMatchObject({
      parentTaskId: "kid",
      worktree: true,
      lazy: true,
      dispatcherTaskId: "kid",
      dispatcherTabId: "tab-1",
    })
    expect(spawn?.payload).not.toHaveProperty("repo")
    expect(reply.parentDirty).toBe(true)
  })

  it("--no-parent stays top level", async () => {
    await asKid()
    const client = createClient()

    await run(client, ["--repo", "/work/web", "--no-parent"])

    const [create] = client.requests.filter((r) => r.name === "task.create")
    expect(client.requestNames).not.toContain("task.spawn")
    expect(create?.payload).not.toHaveProperty("parentTaskId")
    expect(create?.payload).toMatchObject({ dispatcherTaskId: "kid" })
  })

  it("stays top level when the caller's tree lives in another repo", async () => {
    await asKid()
    const client = createClient()

    await run(client, ["--repo", "/work/api"])

    const [create] = client.requests.filter((r) => r.name === "task.create")
    expect(create?.payload).not.toHaveProperty("parentTaskId")
  })

  it("stays top level under a routine session", async () => {
    await asKid()
    const client = createClient([{ ...root, routine: { id: "r1" } }, kid])

    await run(client, ["--repo", "/work/web"])

    expect(client.requestNames).not.toContain("task.spawn")
    expect(client.requests.find((r) => r.name === "task.create")?.payload).not.toHaveProperty("parentTaskId")
  })

  it("nests without cutting from the tip when --base-branch names the fork point", async () => {
    await asKid()
    const client = createClient()

    await run(client, ["--repo", "/work/web", "--base-branch", "release"])

    const [create] = client.requests.filter((r) => r.name === "task.create")
    expect(client.requestNames).not.toContain("task.spawn")
    expect(create?.payload).toMatchObject({ parentTaskId: "kid", baseRef: "release" })
  })

  it("nests a --workspace task through task.create, so its backend is not dropped by a cut from the tip", async () => {
    await asKid()
    const client = createClient()

    await run(client, ["--repo", "/work/web", "--workspace", "layerfs"])

    const [create] = client.requests.filter((r) => r.name === "task.create")
    expect(client.requestNames).not.toContain("task.spawn")
    expect(create?.payload).toMatchObject({ parentTaskId: "kid", workspace: "layerfs" })
  })

  it("gives every --count sibling the parent", async () => {
    await asKid()
    const client = createClient()

    await run(client, ["--repo", "/work/web", "--prompt", "go", "--count", "3"])

    const sibling = expect.objectContaining({ parentTaskId: "kid", lazy: true })
    expect(client.requests.filter((r) => r.name === "task.spawn").map((r) => r.payload)).toEqual([
      sibling,
      sibling,
      sibling,
    ])
  })
})

describe("add from a bot", () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "rove-scout-")))
  const work = join(home, "work", "trial")
  mkdirSync(work, { recursive: true })
  const bot = taskFixture({ id: "bot", kind: "dir", repo: home, connector: "bot" })
  const coordinator = taskFixture({ id: "kid", kind: "dir", repo: work, parentTaskId: "bot" })
  const saved = taskFixture({ id: "web", repo: "/work/web" })
  const asBot = (vendor: string) => {
    const probe: SelfSessionProbe = {
      pid: 500,
      sessions: async () => [{ key: "bot::tab-1", pid: 100, alive: true }],
      ps: async () => ["  100     1 /bin/zsh -il", "  500   100 bun rove api add"].join("\n"),
    }
    return verifiedSelfSession({ ROVE_TASK_ID: "bot", ROVE_TAB_ID: "tab-1" }, probe).then(() => ({ ...bot, vendor }))
  }
  const plain = mkdtempSync(join(tmpdir(), "rove-try-"))

  it.each(["claude", "codex"])("a %s bot keeps a folder that is not a project under itself", async (vendor) => {
    const client = createClient([await asBot(vendor), saved])
    await run(client, ["--repo", "/work/new-idea"])
    expect(client.requests.find((r) => r.name === "task.create")?.payload).toMatchObject({
      parentTaskId: "bot",
      dispatcherTaskId: "bot",
    })

    const opened = createClient([await asBot(vendor), saved])
    await run(opened, ["--repo", plain], undefined, false)
    expect(opened.requests.find((r) => r.name === "task.openDir")?.payload).toMatchObject({
      dir: plain,
      parentTaskId: "bot",
      dispatcherTaskId: "bot",
    })
  })

  it("keeps what a bot's own session starts in a new folder under that bot", async () => {
    await asKid()
    const client = createClient([bot, coordinator, saved])
    await run(client, ["--repo", "/work/new-idea"])
    expect(client.requests.find((r) => r.name === "task.create")?.payload).toMatchObject({ parentTaskId: "kid" })
  })

  it("keeps a coordinator's workers in the bot's folder even with --no-parent or a prior top-level session", async () => {
    await asKid()
    const previous = taskFixture({ id: "previous", kind: "dir", repo: work })
    const client = createClient([bot, coordinator, previous])
    const first = await run(client, ["--repo", work, "--no-parent"], undefined, false)
    const next = await run(client, ["--repo", work], undefined, false)
    expect(first).toMatchObject({ warnings: [expect.stringContaining("--no-parent")] })
    expect(next).not.toHaveProperty("warnings")
    const worker = expect.objectContaining({ dir: work, parentTaskId: "kid", dispatcherTaskId: "kid" })
    expect(client.requests.filter((r) => r.name === "task.openDir").map((r) => r.payload)).toEqual([worker, worker])
  })

  it("keeps a Git round under the bot without changing --no-parent's branch base or requiring a dispatcher", async () => {
    await asKid()
    const client = createClient([bot, coordinator])
    const round = await run(client, [
      "--repo",
      work,
      "--no-parent",
      "--no-dispatcher",
      "--count",
      "2",
      "--prompt",
      "compare",
    ])
    expect(round).toMatchObject({ warnings: [expect.stringContaining("--no-parent")] })
    const creates = client.requests.filter((r) => r.name === "task.create")
    expect(creates).toHaveLength(2)
    for (const { payload } of creates) {
      expect(payload).toMatchObject({ repo: work, parentTaskId: "kid" })
      expect(payload).not.toHaveProperty("dispatcherTaskId")
    }
  })

  it("follows a link into the bot's home but does not claim a link out of it", async () => {
    const into = join(plain, "into")
    const out = join(home, "out")
    symlinkSync(work, into, "junction")
    symlinkSync(plain, out, "junction")
    const client = createClient([
      await asBot("codex"),
      taskFixture({ id: "outside", kind: "dir", repo: realpathSync(plain) }),
    ])
    await run(client, ["--repo", into, "--no-parent"], undefined, false)
    await run(client, ["--repo", out], undefined, false)
    const [inside, outside] = client.requests.filter((r) => r.name === "task.openDir")
    expect(inside?.payload).toMatchObject({ parentTaskId: "bot" })
    expect(outside?.payload).not.toHaveProperty("parentTaskId")
  })

  it("lets a coordinator keep temporary workers in an existing project under its bot with --parent", async () => {
    await asKid()
    const client = createClient([bot, coordinator, saved])
    await run(client, ["--repo", "/work/web"])
    await run(client, ["--repo", "/work/web", "--parent", "kid"])
    const [project, temporary] = client.requests.filter((r) => r.name === "task.create")
    expect(project?.payload).not.toHaveProperty("parentTaskId")
    expect(temporary?.payload).toMatchObject({ repo: "/work/web", parentTaskId: "kid", dispatcherTaskId: "kid" })
  })

  it("leaves a session for an existing project, or with --no-parent, at the top level", async () => {
    for (const argv of [
      ["--repo", "/work/web"],
      ["--repo", "/work/new-idea", "--no-parent"],
      ["--repo", `${home}-other/work/trial`, "--no-parent"],
    ]) {
      const client = createClient([await asBot("codex"), saved])
      await run(client, argv)
      expect(client.requests.find((r) => r.name === "task.create")?.payload).not.toHaveProperty("parentTaskId")
    }
  })
})

describe("add outside a verified session", () => {
  it("stays top level when the env does not verify, without reading the tree", async () => {
    process.env.ROVE_TASK_ID = "kid"
    const client = createClient()

    await run(client, ["--repo", "/work/web"])

    expect(client.requestNames).not.toContain("task.list")
    expect(client.requests.find((r) => r.name === "task.create")?.payload).not.toHaveProperty("parentTaskId")
  })

  it("--parent nests under that task, in any repo, without a session", async () => {
    const client = createClient([root, kid, elsewhere])

    await run(client, ["--repo", "/work/web", "--parent", "api-task"])

    const [create] = client.requests.filter((r) => r.name === "task.create")
    expect(create?.payload).toMatchObject({ parentTaskId: "api-task", repo: "/work/web" })
    expect(create?.payload).not.toHaveProperty("dispatcherTaskId")
  })

  it("--parent in the task's own repo cuts from that task's tip", async () => {
    const client = createClient()

    await run(client, ["--repo", "/work/web", "--parent", "root"])

    expect(client.requests.find((r) => r.name === "task.spawn")?.payload).toMatchObject({ parentTaskId: "root" })
  })

  it("--parent naming no task is PARENT_NOT_FOUND, with nothing created", async () => {
    const client = new FakeClient({
      "task.get": () => {
        throw new Error("task not found: ghost")
      },
    })

    await expectApiError(() => run(client, ["--repo", "/work/web", "--parent", "ghost"]), "PARENT_NOT_FOUND")
    expect(client.requestNames).toEqual(["task.get"])
  })
})

describe("add under an archived tree", () => {
  const archivedRoot = taskFixture({ id: "root", repo: "/work/web", archived: true, title: "Old coordinator" })

  it("--parent naming an archived task (or a child of one) is PARENT_ARCHIVED, with nothing created", async () => {
    for (const parent of ["root", "kid"]) {
      const client = createClient([archivedRoot, kid])
      await expectApiError(() => run(client, ["--repo", "/work/web", "--parent", parent]), "PARENT_ARCHIVED")
      expect(client.requestNames).not.toContain("task.create")
      expect(client.requestNames).not.toContain("task.spawn")
    }
  })

  it("the implicit caller parent is skipped, not refused, when its tree is archived", async () => {
    await asKid()
    const client = createClient([archivedRoot, kid])

    await run(client, ["--repo", "/work/web"])

    expect(client.requestNames).not.toContain("task.spawn")
    expect(client.requests.find((r) => r.name === "task.create")?.payload).not.toHaveProperty("parentTaskId")
  })
})

describe("add --no-worktree and --isolate-in", () => {
  it("--no-worktree shares the parent's directory instead of cutting one", async () => {
    const client = createClient()

    await run(client, ["--parent", "root", "--no-worktree"])

    const [spawn] = client.requests.filter((r) => r.name === "task.spawn")
    expect(spawn?.payload).toMatchObject({ parentTaskId: "root", worktree: false })
    expect(spawn?.payload).not.toHaveProperty("lazy")
  })

  it("--no-worktree takes the calling session as its parent, whatever the directory it runs from", async () => {
    await asKid()
    const client = createClient()

    await run(client, ["--no-worktree"])

    expect(client.requests.find((r) => r.name === "task.spawn")?.payload).toMatchObject({
      parentTaskId: "kid",
      worktree: false,
    })
  })

  it("--isolate-in rides the lazy worktree child to the daemon", async () => {
    const client = createClient()

    await run(client, ["--parent", "root", "--isolate-in", "shared-lib"])

    expect(client.requests.find((r) => r.name === "task.spawn")?.payload).toMatchObject({
      parentTaskId: "root",
      worktree: true,
      isolateIn: "shared-lib",
    })
  })

  it("--no-worktree without any parent is MISSING_TARGET", async () => {
    const client = createClient()

    await expectApiError(() => run(client, ["--no-worktree"]), "MISSING_TARGET", /--no-worktree needs a parent/)
    expect(client.requestNames).toEqual([])
  })

  it.each([
    [["--repo", "/work/web", "--parent", "root", "--no-parent"]],
    [["--parent", "root", "--no-worktree", "--no-parent"]],
    [["--parent", "root", "--no-worktree", "--isolate-in", "lib"]],
    [["--parent", "root", "--no-worktree", "--repo", "/work/web"]],
    [["--parent", "root", "--no-worktree", "--base-branch", "dev"]],
    [["--parent", "root", "--no-worktree", "--count", "2", "--prompt", "p"]],
    [["--parent", "root", "--isolate-in", "lib", "--fork", "root"]],
    [["--parent", "root", "--no-worktree", "--workspace", "layerfs"]],
  ])("%j conflicts before anything is created", async (argv) => {
    const client = createClient()

    await expectApiError(() => run(client, argv), "CONFLICTING_FLAGS")
    expect(client.requests).toEqual([])
  })
})

describe("a full disk on the first start", () => {
  it("removes the task it just created, so the same add after a cleanup is not a second row", async () => {
    const client = createClient([])
    const full = async () => {
      throw new Error("git worktree add /w exited with code 128: fatal: write error: No space left on device")
    }
    await expect(run(client, ["--repo", "/work/web", "--no-parent", "--prompt", "go"], full)).rejects.toThrow(
      /No space left/,
    )
    expect(client.requests.filter((r) => r.name === "task.delete").map((r) => r.payload)).toEqual([{ taskId: "c1" }])
  })
})
