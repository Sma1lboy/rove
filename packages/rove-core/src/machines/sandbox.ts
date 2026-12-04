import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { roveCliInvocation } from "../lib/invocation.ts"
import { quoteShellArgv } from "../lib/shell-command.ts"
import { discoverMachine, learnedFrom } from "./discover.ts"
import { type MachineConfig, type MachineEntry, addMachine, getMachine, removeMachine } from "./registry.ts"
import { sandboxExecShim } from "./ssh-args.ts"

export const SANDBOX_PROVIDERS = ["e2b"] as const
export type SandboxProvider = (typeof SANDBOX_PROVIDERS)[number]

export const SANDBOX_TIMEOUT_MS = 60 * 60_000
const INSTALL_TIMEOUT_MS = 5 * 60_000
const INSTALL_ROVE = "curl -fsSL https://rove.run/install.sh | sh -s -- --next"

export function e2bApiKey(): string | undefined {
  const fromEnv = process.env.E2B_API_KEY?.trim()
  if (fromEnv) return fromEnv
  const file = join(homedir(), ".env")
  if (!existsSync(file)) return undefined
  const match = /^\s*(?:export\s+)?E2B_API_KEY\s*=\s*["']?([^"'\s#]+)/m.exec(readFileSync(file, "utf8"))
  return match?.[1]
}

async function e2b() {
  const apiKey = e2bApiKey()
  if (!apiKey) throw new Error("no E2B key: set E2B_API_KEY in the environment or in ~/.env")
  const { Sandbox, NotFoundError } = await import("e2b")
  return { Sandbox, NotFoundError, apiKey }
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
  const token = hubGithubToken()
  const sandbox = await Sandbox.create({
    apiKey,
    timeoutMs: SANDBOX_TIMEOUT_MS,
    metadata: { createdBy: "rove" },
    ...(token ? { envs: { GH_TOKEN: token } } : {}),
  })
  const alias = `e2b-${sandbox.sandboxId.slice(0, 8)}`
  try {
    opts.onProgress?.(`installing Rove in sandbox ${alias}`)
    const setup = token ? `${INSTALL_ROVE} && gh auth setup-git` : INSTALL_ROVE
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

export async function disposeSandboxMachine(alias: string): Promise<void> {
  const config = getMachine(alias)
  if (!config?.sandbox) return
  const { Sandbox, apiKey } = await e2b()
  await Sandbox.kill(config.sandbox.id, { apiKey })
  removeMachine(alias)
}

export async function sandboxGone(alias: string): Promise<boolean> {
  const config = getMachine(alias)
  if (!config?.sandbox) return false
  const { Sandbox, NotFoundError, apiKey } = await e2b()
  try {
    await Sandbox.getInfo(config.sandbox.id, { apiKey })
    return false
  } catch (err) {
    return err instanceof NotFoundError
  }
}

export async function sandboxExec(argv: readonly string[]): Promise<number> {
  const tty = argv[0] === "-t"
  const [id, command] = tty ? argv.slice(1) : argv
  if (!id || command === undefined) {
    process.stderr.write("usage: rove machine sandbox-exec [-t] <sandbox-id> <command>\n")
    return 255
  }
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
  process.stdin.on("data", (chunk: Buffer) => void sandbox.pty.sendInput(handle.pid, chunk).catch(() => undefined))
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
