import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { handleMcpPayload } from "@sma1lboy/rove-api/cli/mcp/server.ts"
import { addMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import { REMOTE_WORKSPACE_FILE, remoteWorkspaceDir } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { localDaemonSocketPath } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import type { ApiEnvelope, ApiParams } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type DaemonServer, startDaemonServer } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import type { McpMode } from "@sma1lboy/rove-daemon/mcp/types.ts"
import { afterEach, beforeEach } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator } from "./harness.ts"

export const HERE = "01HERETASK00000000000000000"
export const LINKED = "01LINKEDTASK000000000000000"
export const BELOW = "01BELOWTASK0000000000000000"
export const THERE = "01THERETASK0000000000000000"
export const OUTSIDE = "fake text outside the worktree"
export const INSIDE = "fake text inside the worktree"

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

export const changed: string[] = []
const change = (what: string, place: unknown) => {
  changed.push(`${what} ${place}`)
  return task("01CHANGEDTASK00000000000000", String(place))
}

const PART = "01PARTTASK0000000000000000"
const added: ReturnType<typeof task>[] = []
export const sessionIn = (dir: string) => added.push({ ...task(PART, dir), kind: "dir" })

const tasksOf = (...rows: ReturnType<typeof task>[]) =>
  fakeOrchestrator({
    adoptWorktree: async (input: { repo: string }) => change("adopt", input.repo),
    createTask: async (input: { repo: string }) => change("create", input.repo),
    openDirectoryTask: async (input: { dir: string }) => change("open", input.dir),
    ensureProject: async (repo: string) => change("ensure", repo).repo,
    moveTaskToProject: async (_id: string, repo: string | null) => {
      change("move", repo)
      return { repo, moved: [] }
    },
    listTasks: () => [...rows, ...added],
    getTask: (id: string) => [...rows, ...added].find((row) => row.id === id),
    discoverAdoptableWorktrees: (repo: string) => new GitWorktreeManager().listAll(repo),
  })

export let base: string
export let worktree: string
export let secret: string
export let hub: DaemonHarness
let machine: DaemonServer | undefined

beforeEach(async () => {
  changed.length = 0
  added.length = 0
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
  hub = await bootDaemonHarness({
    home,
    orchestrator: tasksOf(task(HERE, worktree), task(BELOW, join(worktree, "docs")), task(LINKED, link)),
  })
})

afterEach(async () => {
  await machine?.close()
  machine = undefined
  await hub.close()
  rmSync(base, { recursive: true, force: true })
})

export async function bootMachine(runtime: typeof daemonRuntime = daemonRuntime): Promise<void> {
  addMachine("narwhal", { host: "narwhal", auth: { kind: "key" } })
  const socketPath = localDaemonSocketPath("narwhal", hub.dir, { host: "narwhal" })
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

export const invoke = (payload: { verb: string; params: ApiParams; machine?: string; forwarded?: boolean }) =>
  hub.client().request<ApiEnvelope>("api.invoke", payload)

export async function mcp(mode: McpMode, verb: string, params: ApiParams, alias?: string): Promise<string> {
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

export const holds = (text: string, content: string) =>
  text.includes(content) || text.includes(Buffer.from(content).toString("base64"))

export const outward = (): string[] => [secret, "../outside/secret.md", "link.md", "linkdir/secret.md"]
