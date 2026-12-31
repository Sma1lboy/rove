import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import type { DaemonEventBus } from "../runtime/event-bus.ts"

export const ROW_TOKEN_TONES = ["info", "success", "warning", "error", "muted"] as const
export type RowTokenTone = (typeof ROW_TOKEN_TONES)[number]

export function isRowTokenTone(value: unknown): value is RowTokenTone {
  return typeof value === "string" && (ROW_TOKEN_TONES as readonly string[]).includes(value)
}

export interface RowToken {
  readonly source: string
  readonly key: string
  readonly text: string
  readonly tone?: RowTokenTone
  readonly expiresAt: number
}

export const ROW_TOKEN_MAX_TEXT = 24
export const ROW_TOKEN_MAX_PER_SOURCE = 2
export const ROW_TOKEN_MIN_TTL_MS = 1_000
export const ROW_TOKEN_MAX_TTL_MS = 3_600_000
export const ROW_TOKEN_DEFAULT_TTL_MS = 60_000
export const ROW_TOKEN_KEPT = Number.MAX_SAFE_INTEGER

export function clampRowTokenTtl(ms: number | undefined): number {
  if (ms === undefined || !Number.isFinite(ms)) return ROW_TOKEN_DEFAULT_TTL_MS
  return Math.min(ROW_TOKEN_MAX_TTL_MS, Math.max(ROW_TOKEN_MIN_TTL_MS, Math.floor(ms)))
}

export function normalizeRowTokenText(text: string): string {
  const collapsed = text.replace(/\s+/g, " ").trim()
  if (collapsed.length <= ROW_TOKEN_MAX_TEXT) return collapsed
  const points = [...collapsed]
  return points.length <= ROW_TOKEN_MAX_TEXT ? collapsed : points.slice(0, ROW_TOKEN_MAX_TEXT).join("")
}

export interface RowTokenWrite {
  readonly taskId: string
  readonly source: string
  readonly key: string
  readonly text: string
  readonly tone?: RowTokenTone
  readonly ttlMs?: number
  readonly keep?: boolean
}

export type RowTokenMap = Readonly<Record<string, readonly RowToken[]>>

export class RowTokenStore {
  private readonly byTask = new Map<string, RowToken[]>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private saved = "{}"

  constructor(
    private readonly bus: Pick<DaemonEventBus, "publish">,
    private readonly now: () => number = Date.now,
    private readonly path?: string,
  ) {
    if (path) {
      this.load(path)
      this.publish()
    }
  }

  set(write: RowTokenWrite): RowToken {
    const token: RowToken = {
      source: write.source,
      key: write.key,
      text: normalizeRowTokenText(write.text),
      ...(write.tone ? { tone: write.tone } : {}),
      expiresAt: write.keep ? ROW_TOKEN_KEPT : this.now() + clampRowTokenTtl(write.ttlMs),
    }
    const live = this.liveTokens(write.taskId).filter((t) => !(t.source === token.source && t.key === token.key))
    live.push(token)
    const mine = live.filter((t) => t.source === token.source).sort((a, b) => a.expiresAt - b.expiresAt)
    const evict = new Set(mine.slice(0, Math.max(0, mine.length - ROW_TOKEN_MAX_PER_SOURCE)))
    this.store(
      write.taskId,
      live.filter((t) => !evict.has(t)),
    )
    return token
  }

  clear(taskId: string, source: string, key?: string): boolean {
    const before = this.liveTokens(taskId)
    const after = before.filter((t) => t.source !== source || (key !== undefined && t.key !== key))
    this.store(taskId, after)
    return after.length !== before.length
  }

  clearTask(taskId: string): void {
    if (!this.byTask.delete(taskId)) return
    this.save()
    this.publish()
  }

  snapshot(): RowTokenMap {
    const out: Record<string, readonly RowToken[]> = {}
    for (const taskId of [...this.byTask.keys()]) {
      const live = this.liveTokens(taskId)
      if (live.length > 0) out[taskId] = live
      else this.byTask.delete(taskId)
    }
    return out
  }

  close(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
  }

  private liveTokens(taskId: string): RowToken[] {
    const at = this.now()
    return (this.byTask.get(taskId) ?? []).filter((t) => t.expiresAt > at)
  }

  private store(taskId: string, tokens: readonly RowToken[]): void {
    if (tokens.length > 0) this.byTask.set(taskId, [...tokens])
    else this.byTask.delete(taskId)
    this.save()
    this.publish()
  }

  private load(path: string): void {
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(path, "utf8"))
    } catch {
      return
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return
    for (const [taskId, list] of Object.entries(raw)) {
      if (!Array.isArray(list)) continue
      const tokens = list.flatMap((t: Partial<RowToken> | null): RowToken[] =>
        typeof t?.source === "string" && typeof t.key === "string" && typeof t.text === "string" && t.text.length > 0
          ? [
              {
                source: t.source,
                key: t.key,
                text: normalizeRowTokenText(t.text),
                ...(isRowTokenTone(t.tone) ? { tone: t.tone } : {}),
                expiresAt: ROW_TOKEN_KEPT,
              },
            ]
          : [],
      )
      if (tokens.length > 0) this.byTask.set(taskId, tokens)
    }
    this.saved = this.keptJson()
  }

  private keptJson(): string {
    const out: Record<string, Omit<RowToken, "expiresAt">[]> = {}
    for (const [taskId, tokens] of this.byTask) {
      const kept = tokens.filter((t) => t.expiresAt === ROW_TOKEN_KEPT).map(({ expiresAt: _, ...rest }) => rest)
      if (kept.length > 0) out[taskId] = kept
    }
    return JSON.stringify(out)
  }

  private save(): void {
    if (!this.path) return
    const json = this.keptJson()
    if (json === this.saved) return
    try {
      mkdirSync(dirname(this.path), { recursive: true })
      writeFileSync(`${this.path}.tmp`, json)
      renameSync(`${this.path}.tmp`, this.path)
      this.saved = json
    } catch {}
  }

  private publish(): void {
    const tokens = this.snapshot()
    this.bus.publish("task.tokens", { tokens })
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
    let next = Number.POSITIVE_INFINITY
    for (const list of Object.values(tokens)) {
      for (const token of list) if (token.expiresAt !== ROW_TOKEN_KEPT) next = Math.min(next, token.expiresAt)
    }
    if (!Number.isFinite(next)) return
    this.timer = setTimeout(
      () => {
        this.timer = undefined
        this.publish()
      },
      Math.max(1, next - this.now()),
    )
    this.timer.unref?.()
  }
}
