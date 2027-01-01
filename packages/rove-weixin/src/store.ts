import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { ROVE_STATE_DIR_BASENAME } from "@sma1lboy/rove-daemon/compat-env.ts"
import { resolveDaemonHomeDir } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"

const DIR_MODE = 0o700
const FILE_MODE = 0o600
const REJECTED_CAP = 10

export interface WeixinAccount {
  readonly accountId: string
  readonly token: string
  readonly baseUrl: string
  readonly ownerUserId: string
  readonly allow: readonly string[]
  readonly savedAt: string
  readonly bot?: string | null
  readonly legacyTaskId?: string
}

interface WeixinPeer {
  readonly contextToken?: string
  readonly lastInboundAt: number
}

export interface WeixinRuntimeState {
  readonly accountId: string
  readonly syncBuf: string
  readonly peers: Readonly<Record<string, WeixinPeer>>
  readonly rejected: readonly { readonly userId: string; readonly at: number }[]
  readonly seen: readonly string[]
}

export interface UndeliveredEntry {
  readonly at: string
  readonly to: string
  readonly reason: string
  readonly text: string
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"))
  } catch {
    return null
  }
}

function writeJson(path: string, value: unknown): void {
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: FILE_MODE })
  renameSync(tmp, path)
}

function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: DIR_MODE })
}

export class WeixinStore {
  readonly dir: string

  constructor(homeDir?: string) {
    this.dir = join(resolveDaemonHomeDir(homeDir), ROVE_STATE_DIR_BASENAME, "weixin")
  }

  get inboxDir(): string {
    return join(dirname(this.dir), "attachments")
  }

  get accountPath(): string {
    return join(this.dir, "account.json")
  }

  get statePath(): string {
    return join(this.dir, "state.json")
  }

  get undeliveredPath(): string {
    return join(this.dir, "undelivered.jsonl")
  }

  get outboundPath(): string {
    return join(this.dir, "outbound.json")
  }

  recordOutbound(to: string, at: number): void {
    ensureDir(this.dir)
    const raw = readJson(this.outboundPath)
    const current = raw && typeof raw === "object" ? { ...(raw as Record<string, number>) } : {}
    current[to] = at
    writeJson(this.outboundPath, current)
  }

  lastOutboundAt(to: string): number {
    const raw = readJson(this.outboundPath)
    if (!raw || typeof raw !== "object") return 0
    const value: unknown = Reflect.get(raw, to)
    return typeof value === "number" && Number.isFinite(value) ? value : 0
  }

  readAccount(): WeixinAccount | null {
    const raw = readJson(this.accountPath) as Partial<WeixinAccount> | null
    if (!raw || typeof raw.accountId !== "string" || typeof raw.token !== "string" || !raw.accountId || !raw.token)
      return null
    const legacy = (raw as { agent?: { taskId?: unknown } }).agent?.taskId
    return {
      accountId: raw.accountId,
      token: raw.token,
      baseUrl: typeof raw.baseUrl === "string" && raw.baseUrl ? raw.baseUrl : "",
      ownerUserId: typeof raw.ownerUserId === "string" ? raw.ownerUserId : "",
      allow: Array.isArray(raw.allow) ? raw.allow.filter((id): id is string => typeof id === "string") : [],
      savedAt: typeof raw.savedAt === "string" ? raw.savedAt : "",
      ...(typeof raw.bot === "string" || raw.bot === null ? { bot: raw.bot || null } : {}),
      ...(typeof legacy === "string" && legacy ? { legacyTaskId: legacy } : {}),
    }
  }

  writeAccount(account: WeixinAccount): void {
    ensureDir(this.dir)
    const { legacyTaskId: _legacy, ...kept } = account
    writeJson(this.accountPath, kept)
  }

  clearAccount(): boolean {
    const had = this.readAccount() !== null
    rmSync(this.accountPath, { force: true })
    rmSync(this.statePath, { force: true })
    return had
  }

  readState(accountId: string): WeixinRuntimeState {
    const raw = readJson(this.statePath) as Partial<WeixinRuntimeState> | null
    if (!raw || raw.accountId !== accountId) return { accountId, syncBuf: "", peers: {}, rejected: [], seen: [] }
    return {
      accountId,
      syncBuf: typeof raw.syncBuf === "string" ? raw.syncBuf : "",
      peers: raw.peers && typeof raw.peers === "object" ? raw.peers : {},
      rejected: Array.isArray(raw.rejected) ? raw.rejected : [],
      seen: Array.isArray(raw.seen) ? raw.seen.filter((id): id is string => typeof id === "string") : [],
    }
  }

  writeState(state: WeixinRuntimeState): void {
    ensureDir(this.dir)
    writeJson(this.statePath, { ...state, rejected: state.rejected.slice(0, REJECTED_CAP) })
  }

  appendUndelivered(entry: UndeliveredEntry): void {
    ensureDir(this.dir)
    appendFileSync(this.undeliveredPath, `${JSON.stringify(entry)}\n`, { mode: FILE_MODE })
  }

  readUndelivered(): UndeliveredEntry[] {
    let text: string
    try {
      text = readFileSync(this.undeliveredPath, "utf8")
    } catch {
      return []
    }
    const entries: UndeliveredEntry[] = []
    for (const line of text.split("\n")) {
      if (!line.trim()) continue
      try {
        entries.push(JSON.parse(line) as UndeliveredEntry)
      } catch {}
    }
    return entries
  }
}

export function isAllowedSender(account: WeixinAccount, userId: string): boolean {
  return userId !== "" && (userId === account.ownerUserId || account.allow.includes(userId))
}
