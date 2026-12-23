import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { handleMcpPayload } from "@sma1lboy/rove-api/cli/mcp/server.ts"
import { addMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import { REMOTE_WORKSPACE_FILE, remoteWorkspaceDir } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { localDaemonSocketPath } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import type { ApiEnvelope, ApiParams } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type DaemonServer, startDaemonServer } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import type { McpMode } from "@sma1lboy/rove-daemon/mcp/types.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { setInbound } from "../../src/cli/api/inbound.ts"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator } from "./harness.ts"

const HERE = "01HERETASK00000000000000000"
const LINKED = "01LINKEDTASK000000000000000"
const THERE = "01THERETASK0000000000000000"
const OUTSIDE = "fake text outside the worktree"
const INSIDE = "fake text inside the worktree"

const task = (id: string, worktreePath: string) => ({
  id,
  title: id,
  repo: worktreePath,
  branch: "main",
  worktreePath,
  kind: "task",
  status: "in_progress",
  vendor: "claude",
  createdAt: 0,
  updatedAt: 0,
})

const tasksOf = (...rows: ReturnType<typeof task>[]) =>
  fakeOrchestrator({ listTasks: () => rows, getTask: (id: string) => rows.find((row) => row.id === id) })

let base: string
let worktree: string
let secret: string
let hub: DaemonHarness
let machine: DaemonServer | undefined

beforeEach(async () => {
  base = mkdtempSync(join(tmpdir(), "rove-read-limits-"))
  worktree = join(base, "worktree")
  secret = join(base, "outside", "secret.md")
  mkdirSync(join(worktree, "docs"), { recursive: true })
  mkdirSync(dirname(secret))
  writeFileSync(secret, OUTSIDE)
  writeFileSync(join(worktree, "docs", "note.md"), INSIDE)
  writeFileSync(join(worktree, "gone.md"), INSIDE)
  symlinkSync(secret, join(worktree, "link.md"))
  symlinkSync(dirname(secret), join(worktree, "linkdir"))
  const git = (...args: string[]) => execFileSync("git", args, { cwd: worktree, stdio: "ignore" })
  git("init", "-b", "main")
  git("add", "-A")
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-m", "start")
  unlinkSync(join(worktree, "gone.md"))

  const home = join(base, "hub")
  mkdirSync(home)
  const link = remoteWorkspaceDir("narwhal", worktree, "worktree", home)
  mkdirSync(link, { recursive: true })
  writeFileSync(
    join(link, REMOTE_WORKSPACE_FILE),
    JSON.stringify({ machine: "narwhal", taskId: THERE, path: worktree }),
  )
  hub = await bootDaemonHarness({ home, orchestrator: tasksOf(task(HERE, worktree), task(LINKED, link)) })
})

afterEach(async () => {
  await machine?.close()
  machine = undefined
  await hub.close()
  rmSync(base, { recursive: true, force: true })
})

async function bootMachine(runtime: typeof daemonRuntime = daemonRuntime): Promise<void> {
  addMachine("narwhal", { host: "narwhal", auth: { kind: "key" } })
  const socketPath = localDaemonSocketPath("narwhal", hub.dir)
  mkdirSync(dirname(socketPath), { recursive: true })
  const homeDir = join(base, "narwhal")
  mkdirSync(homeDir)
  machine = await startDaemonServer(() => tasksOf(task(THERE, worktree)), {
    runtime,
    socketPath,
    pidPath: join(homeDir, "daemon.pid"),
    homeDir,
    updatePollMs: 0,
    autoTitlePollMs: 0,
    prStatusPollMs: 0,
    uiPrefsDebounceMs: 0,
    keybindingsDebounceMs: 0,
    worktreeChangesTickMs: 0,
    transcriptActivityTickMs: 0,
  })
}

const invoke = (payload: { verb: string; params: ApiParams; machine?: string; forwarded?: boolean }) =>
  hub.client().request<ApiEnvelope>("api.invoke", payload)

async function mcp(mode: McpMode, verb: string, params: ApiParams, alias?: string): Promise<string> {
  const reply = await handleMcpPayload(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "rove_invoke", arguments: { verb, params, ...(alias ? { machine: alias } : {}) } },
    },
    { mode, invoke: (name, given, to) => invoke({ verb: name, params: given, ...(to ? { machine: to } : {}) }) },
  )
  return (reply as { result: { content: [{ text: string }] } }).result.content[0].text
}

const holds = (text: string, content: string) =>
  text.includes(content) || text.includes(Buffer.from(content).toString("base64"))

const outward = (): string[] => [secret, "../outside/secret.md", "link.md", "linkdir/secret.md"]
const READS = ["worktree-file", "worktree-file-part"]

describe("where a caller may read files", () => {
  it("lets the owner open any file on this computer, by path or through a link", async () => {
    setInbound("terminals", false)
    for (const verb of READS) {
      for (const path of outward()) {
        const reply = await invoke({ verb, params: { "task-id": HERE, path } })
        expect(holds(JSON.stringify(reply), OUTSIDE), `${verb} ${path}`).toBe(true)
      }
    }
  })

  it.each(["readonly", "standard"] as const)("keeps a %s MCP client inside the worktree", async (mode) => {
    for (const verb of READS) {
      for (const path of [...outward(), join(dirname(secret), "missing.md")]) {
        const text = await mcp(mode, verb, { "task-id": HERE, path })
        expect(holds(text, OUTSIDE), `${verb} ${path}`).toBe(false)
        expect(text, `${verb} ${path}`).toContain("MCP_FORBIDDEN")
        expect(text).toContain("--mode full")
      }
      for (const path of ["docs/note.md", join(worktree, "docs", "note.md"), "docs/../docs/note.md"]) {
        expect(holds(await mcp(mode, verb, { "task-id": HERE, path }), INSIDE), `${verb} ${path}`).toBe(true)
      }
    }
  })

  it("keeps a limited MCP client from reading a linked file through the diff view, and still diffs a deleted one", async () => {
    for (const path of ["link.md", "linkdir/secret.md"]) {
      const text = await mcp("readonly", "worktree-diff-file", { "task-id": HERE, path, scope: "working" })
      expect(holds(text, OUTSIDE), path).toBe(false)
      expect(text, path).toContain("MCP_FORBIDDEN")
    }
    expect(
      await mcp("readonly", "worktree-diff-file", { "task-id": HERE, path: "gone.md", scope: "working" }),
    ).toContain(INSIDE)
  })

  it("applies to a direct MCP tool, and a client cannot lift it by naming the limit itself", async () => {
    const reply = await handleMcpPayload(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "rove_worktree_diff_file",
          arguments: { "task-id": HERE, path: "link.md", scope: "working" },
        },
      },
      { mode: "standard", invoke: (verb, params) => invoke({ verb, params }) },
    )
    expect(JSON.stringify(reply)).toContain("MCP_FORBIDDEN")
    const text = await mcp("readonly", "worktree-file", { "task-id": HERE, path: secret, "inside-worktree": "" })
    expect(text).toContain("MCP_FORBIDDEN")
  })

  it("leaves a full MCP client as it was", async () => {
    for (const verb of READS) {
      for (const path of outward()) {
        expect(holds(await mcp("full", verb, { "task-id": HERE, path }), OUTSIDE), `${verb} ${path}`).toBe(true)
      }
    }
  })

  it("keeps another machine inside the worktree once this one denies terminals, batch included", async () => {
    const read = (verb: string, path: string) =>
      invoke({ verb, params: { "task-id": HERE, path }, forwarded: true }).then((reply) => JSON.stringify(reply))
    const batch = (path: string) =>
      invoke({
        verb: "batch",
        params: { ops: JSON.stringify([{ verb: "worktree-file-part", params: { "task-id": HERE, path } }]) },
        forwarded: true,
      }).then((reply) => JSON.stringify(reply))
    for (const verb of READS) expect(holds(await read(verb, secret), OUTSIDE), verb).toBe(true)
    expect(holds(await batch(secret), OUTSIDE)).toBe(true)

    setInbound("terminals", false)
    for (const path of outward()) {
      for (const text of [
        await read("worktree-file", path),
        await read("worktree-file-part", path),
        await batch(path),
      ]) {
        expect(holds(text, OUTSIDE), path).toBe(false)
        expect(text, path).toContain("INBOUND_DENIED")
        expect(text).toContain("rove machine inbound allow terminals")
      }
    }
    for (const verb of READS) expect(holds(await read(verb, join(worktree, "docs", "note.md")), INSIDE)).toBe(true)
  })

  it("takes the MCP limit along to the machine that has the files", async () => {
    await bootMachine()
    const routes: [string, string | undefined][] = [
      [LINKED, undefined],
      [THERE, undefined],
      [THERE, "narwhal"],
    ]
    for (const [id, alias] of routes) {
      for (const verb of READS) {
        for (const path of outward()) {
          const text = await mcp("standard", verb, { "task-id": id, path }, alias)
          expect(holds(text, OUTSIDE), `${id} ${verb} ${path}`).toBe(false)
          expect(text, `${id} ${verb} ${path}`).toContain("MCP_FORBIDDEN")
          expect(text, `${id} ${verb} ${path}`).toContain("--mode full")
        }
        expect(holds(await mcp("standard", verb, { "task-id": id, path: "docs/note.md" }, alias), INSIDE)).toBe(true)
        expect(holds(await mcp("full", verb, { "task-id": id, path: secret }, alias), OUTSIDE)).toBe(true)
      }
    }
  })

  it("refuses a limited read on a machine whose Rove does not know the limit, and says to update it", async () => {
    await bootMachine({
      ...daemonRuntime,
      invokeApi: async (verb, params) => {
        const unknown = Object.keys(params).find((name) => !["task-id", "path", "offset", "length"].includes(name))
        return unknown
          ? {
              apiVersion: 1,
              ok: false,
              error: { code: "BAD_FLAG", message: `unknown flag --${unknown} for "${verb}"` },
            }
          : { apiVersion: 1, ok: true, result: { text: OUTSIDE } }
      },
    })
    for (const id of [LINKED, THERE]) {
      const text = await mcp("readonly", "worktree-file-part", { "task-id": id, path: secret })
      expect(holds(text, OUTSIDE), id).toBe(false)
      expect(text, id).toContain("MACHINE_VERSION_SKEW")
      expect(text, id).toContain("rove update")
      expect(holds(await mcp("full", "worktree-file-part", { "task-id": id, path: secret }), OUTSIDE), id).toBe(true)
    }
  })
})
