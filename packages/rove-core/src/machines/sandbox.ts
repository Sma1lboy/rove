import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { roveStateDir } from "../env.ts"
import { roveCliInvocation } from "../lib/node/process/invocation.ts"
import { quoteShellArgv } from "../lib/pure/shell-command.ts"
import { installRoveCommand } from "./add/setup.ts"
import { discoverMachine, learnedFrom } from "./discover.ts"
import {
  type MachineConfig,
  type MachineEntry,
  addMachine,
  getMachine,
  listMachines,
  removeMachine,
  updateMachine,
} from "./registry.ts"
import { sandboxExecShim } from "./ssh-args.ts"

export const SANDBOX_PROVIDERS = ["e2b"] as const
export type SandboxProvider = (typeof SANDBOX_PROVIDERS)[number]

export const SANDBOX_TIMEOUT_MS = 60 * 60_000
const INSTALL_TIMEOUT_MS = 5 * 60_000

export type E2bKeySource = "env" | "saved" | "dotenv"

interface E2bSettings {
  readonly apiKey?: string
  readonly github?: boolean
}

const settingsFile = (): string => join(roveStateDir(), "e2b.json")

function readSettings(): E2bSettings {
  try {
    const raw = JSON.parse(readFileSync(settingsFile(), "utf8")) as E2bSettings
    return {
      ...(typeof raw.apiKey === "string" && raw.apiKey ? { apiKey: raw.apiKey } : {}),
      ...(typeof raw.github === "boolean" ? { github: raw.github } : {}),
    }
  } catch {
    return {}
  }
}

function writeSettings(patch: E2bSettings, base: E2bSettings = readSettings()): void {
  const file = settingsFile()
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(file, `${JSON.stringify({ ...base, ...patch }, null, 2)}\n`, { mode: 0o600 })
  chmodSync(file, 0o600)
}

function e2bKey(): { readonly key: string; readonly source: E2bKeySource } | undefined {
  const fromEnv = process.env.E2B_API_KEY?.trim()
  if (fromEnv) return { key: fromEnv, source: "env" }
  const saved = readSettings().apiKey
  if (saved) return { key: saved, source: "saved" }
  const file = join(homedir(), ".env")
  if (!existsSync(file)) return undefined
  const match = /^\s*(?:export\s+)?E2B_API_KEY\s*=\s*["']?([^"'\s#]+)/m.exec(readFileSync(file, "utf8"))
  return match?.[1] ? { key: match[1], source: "dotenv" } : undefined
}

export const e2bApiKey = (): string | undefined => e2bKey()?.key

export function e2bStatus(): { readonly key: E2bKeySource | null; readonly github: boolean | null } {
  return { key: e2bKey()?.source ?? null, github: readSettings().github ?? null }
}

export async function saveE2bKey(raw: string): Promise<void> {
  const apiKey = raw.trim()
  if (!apiKey) throw new Error("the E2B key is empty")
  const { Sandbox } = await import("e2b")
  try {
    await Sandbox.list({ apiKey, limit: 1 }).nextItems()
  } catch (err) {
    const why = err instanceof Error ? err.message.replaceAll(apiKey, "…") : "no answer"
    throw new Error(`E2B did not accept this key (${why})`)
  }
  writeSettings({ apiKey })
}

export function forgetE2bKey(): void {
  const open = listMachines().filter((m) => m.sandbox).length
  if (open > 0) {
    throw new Error(
      `${open} sandbox${open === 1 ? " is" : "es are"} still open, and without the key Rove cannot reach or close ${open === 1 ? "it" : "them"}: close ${open === 1 ? "it" : "them"} first`,
    )
  }
  const { apiKey: _, ...rest } = readSettings()
  writeSettings({}, rest)
}

export function setE2bGithub(allow: boolean): void {
  writeSettings({ github: allow })
}

export const NO_GITHUB_IN_SANDBOX =
  "this machine's GitHub login is not passed into E2B sandboxes, so a private repo cannot clone there. Allow it with `rove machine sandbox github allow` or in Connectors → E2B; it applies to sandboxes opened after that"

async function e2b() {
  const apiKey = e2bApiKey()
  if (!apiKey) throw new Error("no E2B key: run `rove machine sandbox login e2b` or set E2B_API_KEY")
  const { Sandbox } = await import("e2b")
  return { Sandbox, apiKey }
}

function hubGithubToken(): string | undefined {
  const res = spawnSync("gh", ["auth", "token"], { encoding: "utf8", timeout: 10_000 })
  return res.status === 0 ? res.stdout.trim() || undefined : undefined
}

export async function createSandboxMachine(opts: {
  readonly home?: string
  readonly onProgress?: (line: string) => void
}): Promise<MachineEntry> {
  const { Sandbox, apiKey } = await e2b()
  const token = readSettings().github === true ? hubGithubToken() : undefined
  const sandbox = await Sandbox.create({
    apiKey,
    timeoutMs: SANDBOX_TIMEOUT_MS,
    metadata: { createdBy: "rove" },
    ...(token ? { envs: { GH_TOKEN: token } } : {}),
  })
  const alias = `e2b-${sandbox.sandboxId.slice(0, 8)}`
  try {
    opts.onProgress?.(`installing Rove in sandbox ${alias}`)
    const install = installRoveCommand(["--next"])
    const setup = token ? `${install} && gh auth setup-git` : install
    await sandbox.commands.run(setup, { timeoutMs: INSTALL_TIMEOUT_MS })
    const shim = sandboxExecShim(alias, opts.home)
    mkdirSync(dirname(shim), { recursive: true, mode: 0o700 })
    writeFileSync(shim, shimScript(), { mode: 0o700 })
    const config: MachineConfig = {
      host: sandbox.sandboxId,
      auth: { kind: "key" },
      sandbox: { provider: "e2b", id: sandbox.sandboxId },
    }
    const found = await discoverMachine(alias, config, opts)
    if (!found.ok) throw new Error(`sandbox ${alias} did not start Rove: ${found.message}`)
    const full: MachineConfig = { ...config, ...learnedFrom(found) }
    addMachine(alias, full)
    return { alias, ...full }
  } catch (err) {
    await sandbox.kill().catch(() => undefined)
    throw err
  }
}

function shimScript(): string {
  return [
    "#!/bin/sh",
    `exec ${quoteShellArgv([...roveCliInvocation({ sameInstall: true }), "machine", "sandbox-exec"])} "$@"`,
    "",
  ].join("\n")
}

export function ownSandbox(alias: string, added: unknown): void {
  const { taskId, remoteTaskId } = (added ?? {}) as { taskId?: unknown; remoteTaskId?: unknown }
  const sandbox = getMachine(alias)?.sandbox
  if (!sandbox || typeof taskId !== "string") return
  updateMachine(alias, {
    sandbox: { ...sandbox, owner: taskId, ...(typeof remoteTaskId === "string" ? { ownerRemote: remoteTaskId } : {}) },
  })
}

export async function disposeSandboxMachine(alias: string): Promise<void> {
  const config = getMachine(alias)
  if (!config?.sandbox) return
  try {
    const { Sandbox, apiKey } = await e2b()
    await Sandbox.kill(config.sandbox.id, { apiKey })
  } catch (err) {
    const closeFailed = err instanceof Error ? err.message : String(err)
    updateMachine(alias, { sandbox: { ...config.sandbox, closeFailed } })
    throw err
  }
  removeMachine(alias)
}

async function runningSandboxIds(): Promise<Set<string>> {
  const { Sandbox, apiKey } = await e2b()
  const ids = new Set<string>()
  const pages = Sandbox.list({ apiKey, query: { metadata: { createdBy: "rove" } } })
  while (pages.hasNext) for (const box of await pages.nextItems()) ids.add(box.sandboxId)
  return ids
}

export async function sandboxRunning(alias: string): Promise<boolean> {
  const id = getMachine(alias)?.sandbox?.id
  return id !== undefined && (await runningSandboxIds()).has(id)
}

export async function pruneSandboxMachines(): Promise<MachineEntry[]> {
  const boxes = listMachines().filter((m) => m.sandbox)
  if (boxes.length === 0 || !e2bApiKey()) return boxes
  const running = await runningSandboxIds()
  for (const m of boxes) if (m.sandbox && !running.has(m.sandbox.id)) removeMachine(m.alias)
  return boxes.filter((m) => m.sandbox && running.has(m.sandbox.id))
}

export const SANDBOX_EXEC_USAGE = "usage: rove machine sandbox-exec [-t] <sandbox-id> <command>\n"

export function parseSandboxExecArgs(
  argv: readonly string[],
): { readonly tty: boolean; readonly id: string; readonly command: string } | { readonly help: true } | string {
  const rest = [...argv]
  let tty = false
  while (rest[0]?.startsWith("-")) {
    const flag = rest.shift() as string
    if (flag === "--") break
    if (flag === "-h" || flag === "--help") return { help: true }
    if (flag !== "-t") return `unknown flag "${flag}"`
    tty = true
  }
  const [id, ...words] = rest
  if (!id || words.length === 0) return "needs a sandbox id and a command"
  return { tty, id, command: words.join(" ") }
}

export async function sandboxExec(argv: readonly string[]): Promise<number> {
  const args = parseSandboxExecArgs(argv)
  if (typeof args === "string") {
    process.stderr.write(`rove machine sandbox-exec: ${args}\n${SANDBOX_EXEC_USAGE}`)
    return 255
  }
  if ("help" in args) {
    process.stdout.write(SANDBOX_EXEC_USAGE)
    return 0
  }
  const { tty, id, command } = args
  try {
    const { Sandbox, apiKey } = await e2b()
    const sandbox = await Sandbox.connect(id, { apiKey, timeoutMs: SANDBOX_TIMEOUT_MS })
    return tty ? await runInPty(sandbox, command) : await runPiped(sandbox, command)
  } catch (err) {
    process.stderr.write(`rove: sandbox ${id}: ${err instanceof Error ? err.message : String(err)}\n`)
    return 255
  }
}

type Sandbox = Awaited<ReturnType<typeof import("e2b").Sandbox.connect>>

async function runPiped(sandbox: Sandbox, command: string): Promise<number> {
  const handle = await sandbox.commands.run(command, {
    background: true,
    stdin: true,
    timeoutMs: 0,
    retainOutput: false,
    onStdout: (data) => void process.stdout.write(data),
    onStderr: (data) => void process.stderr.write(data),
  })
  let input = Promise.resolve()
  process.stdin.on("data", (chunk: Buffer) => {
    input = input.then(() => handle.sendStdin(chunk)).catch(() => undefined)
  })
  process.stdin.on("end", () => {
    input = input.then(() => handle.closeStdin()).catch(() => undefined)
  })
  try {
    return (await handle.wait()).exitCode
  } catch (err) {
    const code = (err as { exitCode?: number }).exitCode
    if (typeof code === "number") return code
    throw err
  } finally {
    process.stdin.destroy()
  }
}

async function runInPty(sandbox: Sandbox, command: string): Promise<number> {
  const handle = await sandbox.pty.create({
    cols: process.stdout.columns || 80,
    rows: process.stdout.rows || 24,
    timeoutMs: 0,
    onData: (data) => void process.stdout.write(data),
  })
  if (process.stdin.isTTY) process.stdin.setRawMode(true)
  const start = `stty -echo; exec sh -c ${quoteShellArgv([`stty echo; printf '\\033[H\\033[2J'; ${command}`])}\n`
  await sandbox.pty.sendInput(handle.pid, new TextEncoder().encode(start))
  let input = Promise.resolve()
  process.stdin.on("data", (chunk: Buffer) => {
    input = input.then(() => sandbox.pty.sendInput(handle.pid, chunk)).catch(() => undefined)
  })
  process.stdout.on("resize", () => {
    void sandbox.pty
      .resize(handle.pid, { cols: process.stdout.columns, rows: process.stdout.rows })
      .catch(() => undefined)
  })
  try {
    return (await handle.wait()).exitCode
  } catch (err) {
    const code = (err as { exitCode?: number }).exitCode
    if (typeof code === "number") return code
    throw err
  } finally {
    process.stdin.destroy()
  }
}
