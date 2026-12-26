import type { Sandbox } from "e2b"
import { quoteShellArgv } from "../../lib/pure/shell-command.ts"
import { installRoveCommand } from "../add/setup.ts"
import type { CreatedSandbox, SandboxDriver, SandboxRunResult, SandboxSession } from "./types.ts"

const SANDBOX_TIMEOUT_MS = 60 * 60_000

async function e2bSdk(apiKey: string) {
  const { Sandbox } = await import("e2b")
  return { Sandbox, apiKey }
}

export function makeE2bSession(sandbox: Sandbox): SandboxSession {
  return {
    async run(command: string, opts): Promise<SandboxRunResult> {
      const res = await sandbox.commands.run(command, { timeoutMs: opts?.timeoutMs ?? SANDBOX_TIMEOUT_MS })
      const output = [res.stdout, res.stderr].filter(Boolean).join("")
      return { exitCode: res.exitCode ?? 0, output }
    },
    piped: (command) => runPiped(sandbox, command),
    tty: (command) => runInPty(sandbox, command),
  }
}

export const e2bDriver: SandboxDriver = {
  id: "e2b",
  label: "E2B",
  keyEnv: "E2B_API_KEY",
  aliasPrefix: "e2b",
  keyHint: "get a key at https://e2b.dev/dashboard?tab=keys",
  async verifyKey(apiKey: string): Promise<void> {
    const { Sandbox } = await e2bSdk(apiKey)
    try {
      await Sandbox.list({ apiKey, limit: 1 }).nextItems()
    } catch (err) {
      const why = err instanceof Error ? err.message.replaceAll(apiKey, "…") : "no answer"
      throw new Error(`E2B did not accept this key (${why})`)
    }
  },
  async create(apiKey, opts): Promise<CreatedSandbox> {
    const { Sandbox } = await e2bSdk(apiKey)
    const sandbox = await Sandbox.create({
      apiKey,
      timeoutMs: SANDBOX_TIMEOUT_MS,
      metadata: { createdBy: "rove" },
      ...(opts.githubToken ? { envs: { GH_TOKEN: opts.githubToken } } : {}),
    })
    return {
      id: sandbox.sandboxId,
      session: makeE2bSession(sandbox),
      close: async () => {
        await sandbox.kill()
      },
    }
  },
  async connect(apiKey: string, id: string): Promise<SandboxSession> {
    const { Sandbox } = await e2bSdk(apiKey)
    const sandbox = await Sandbox.connect(id, { apiKey, timeoutMs: SANDBOX_TIMEOUT_MS })
    return makeE2bSession(sandbox)
  },
  async running(apiKey: string): Promise<Set<string>> {
    const { Sandbox } = await e2bSdk(apiKey)
    const ids = new Set<string>()
    const pages = Sandbox.list({ apiKey, query: { metadata: { createdBy: "rove" } } })
    while (pages.hasNext) for (const box of await pages.nextItems()) ids.add(box.sandboxId)
    return ids
  },
  async kill(apiKey: string, id: string): Promise<void> {
    const { Sandbox } = await e2bSdk(apiKey)
    await Sandbox.kill(id, { apiKey })
  },
  setupCommand({ githubToken }: { readonly githubToken?: string }): string {
    const install = installRoveCommand(["--next"])
    return githubToken ? `${install} && gh auth setup-git` : install
  },
}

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
