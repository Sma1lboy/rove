import { type FSWatcher, watch } from "node:fs"
import { readFile, readdir, rename, rm, stat, unlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME } from "../../compat-env.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { OWNER_ONLY_FILE_MODE, ensureOwnerOnlyDir } from "../infra/owner-only.ts"
import { resolveDaemonHomeDir } from "../infra/paths.ts"

export const HOOK_SPOOL_DIR = "hook-spool"
export const HOOK_SPOOL_MARKER = "daemon"

const POLL_MS = 1_000
const DELIVER_TIMEOUT_MS = 5_000
const ABANDONED_TMP_MS = 60 * 60 * 1000
const RECORD_NAME = /^(\d+)[.,](\d+)-\d+$/

export interface HookRecord {
  readonly args: readonly string[]
  readonly cwd: string
  readonly env: Readonly<Record<string, string>>
  readonly stdin: string
}

export function hookSpoolDir(homeDir?: string): string {
  return join(resolveDaemonHomeDir(homeDir), ROVE_STATE_DIR_BASENAME, HOOK_SPOOL_DIR)
}

export function parseHookRecord(raw: string): HookRecord {
  let from = 0
  const field = (): string => {
    const end = raw.indexOf("\0", from)
    if (end < 0) throw new Error("hook record is cut short")
    const value = raw.slice(from, end)
    from = end + 1
    return value
  }
  const cwd = field()
  const args = Array.from({ length: Number(field()) }, field)
  const env: Record<string, string> = {}
  for (let pair = field(); pair; pair = field()) {
    const eq = pair.indexOf("=")
    env[pair.slice(0, eq)] = pair.slice(eq + 1)
  }
  return { cwd, args, env, stdin: raw.slice(from) }
}

export async function writeHookRecord(record: HookRecord, at: number, dir = hookSpoolDir()): Promise<void> {
  await ensureOwnerOnlyDir(dir)
  const env = Object.entries(record.env).map(([name, value]) => `${name}=${value}`)
  const head = [record.cwd, String(record.args.length), ...record.args, ...env, "", ""].join("\0")
  const path = join(dir, `${(at / 1000).toFixed(3)}-${process.pid}`)
  await writeFile(`${path}.tmp`, head + record.stdin, { mode: OWNER_ONLY_FILE_MODE })
  await rename(`${path}.tmp`, path)
}

function recordTime(name: string): number | null {
  const match = RECORD_NAME.exec(name)
  return match ? Number(`${match[1]}.${match[2]}`) * 1000 : null
}

export class HookSpool {
  private readonly dir: string
  private deliver?: (record: HookRecord, at: number) => Promise<unknown>
  private open!: () => void
  private tail = new Promise<void>((resolve) => {
    this.open = resolve
  })
  private queued?: Promise<void>
  private watcher?: FSWatcher
  private poll?: ReturnType<typeof setInterval>

  constructor(
    homeDir: string,
    private readonly timeoutMs = DELIVER_TIMEOUT_MS,
  ) {
    this.dir = hookSpoolDir(homeDir)
  }

  async start(
    deliver: (record: HookRecord, at: number) => Promise<unknown>,
    socketPath: string,
    wake: { readonly watch?: boolean } = {},
  ): Promise<void> {
    await ensureOwnerOnlyDir(this.dir)
    await this.sweepAbandoned()
    this.deliver = deliver
    this.open()
    await this.drain()
    if (wake.watch !== false) {
      try {
        this.watcher = watch(this.dir, { persistent: false }, (_event, name) => {
          if (!name || recordTime(name) !== null) void this.drain()
        })
        this.watcher.on("error", () => this.watcher?.close())
      } catch {}
    }
    this.poll = setInterval(() => void this.drain(), POLL_MS)
    this.poll.unref?.()
    const marker = join(this.dir, HOOK_SPOOL_MARKER)
    await writeFile(`${marker}.tmp`, `${process.pid}\n${socketPath}\n`, { mode: OWNER_ONLY_FILE_MODE })
    await rename(`${marker}.tmp`, marker)
  }

  async stop(): Promise<void> {
    if (this.deliver) await rm(join(this.dir, HOOK_SPOOL_MARKER), { force: true })
    this.watcher?.close()
    clearInterval(this.poll)
    this.open()
    await this.drain()
  }

  drain(): Promise<void> {
    if (!this.queued) {
      this.queued = this.tail.then(async () => {
        this.queued = undefined
        await this.pass().catch((err) => logDaemonError("hook-spool", err))
      })
      this.tail = this.queued
    }
    return this.queued
  }

  private async pass(): Promise<void> {
    if (!this.deliver) return
    const due = (await readdir(this.dir))
      .flatMap((name) => {
        const at = recordTime(name)
        return at === null ? [] : [{ name, at }]
      })
      .sort((a, b) => a.at - b.at)
    for (const { name, at } of due) {
      const path = join(this.dir, name)
      try {
        const raw = await readFile(path, "utf8")
        await unlink(path)
        await this.withinTimeout(this.deliver(parseHookRecord(raw), at))
      } catch (err) {
        logDaemonError("hook-spool", err)
      }
    }
  }

  private async withinTimeout(work: Promise<unknown>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`hook event took over ${this.timeoutMs}ms`)), this.timeoutMs)
    })
    await Promise.race([work, late]).finally(() => clearTimeout(timer))
  }

  private async sweepAbandoned(): Promise<void> {
    for (const name of await readdir(this.dir)) {
      if (!name.endsWith(".tmp")) continue
      const path = join(this.dir, name)
      const info = await stat(path).catch(() => null)
      if (info && Date.now() - info.mtimeMs > ABANDONED_TMP_MS) await rm(path, { force: true })
    }
  }
}
