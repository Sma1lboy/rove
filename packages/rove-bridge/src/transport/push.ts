import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import {
  AlertWatch,
  type TaskAlert,
  farSessions,
  shouldAlert,
  silentAlert,
} from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import { writeOwnerOnly } from "../auth/web-password.ts"
import type { Notice } from "../feeds/notices.ts"
import { BridgeError, type TasksPayload } from "./protocol.ts"
import { type PushTarget, type VapidKeys, fromB64url, generateVapidKeys, isPushEndpoint, sendPush } from "./web-push.ts"

export type Credential = string

interface StoredSubscription extends PushTarget {
  readonly credential: Credential
  readonly createdAt: string
}

interface PushFile {
  readonly vapid: VapidKeys
  readonly subscriptions: readonly StoredSubscription[]
}

export interface PushMessage {
  readonly taskId: string
  readonly kind: string
  readonly title: string
  readonly body?: string
  readonly tag?: string
}

const MAX_SUBSCRIPTIONS = 32

export const sharedCredential = (token: string): Credential =>
  `token:${createHash("sha256").update(token).digest("hex").slice(0, 32)}`

interface PushHubDeps {
  readonly path: string
  readonly feed: { subscribe(listener: (payload: TasksPayload) => void): () => void }
  readonly notices?: { subscribe(listener: (notice: Notice) => void): () => void }
  readonly crossTask: () => boolean
  readonly finishedAlerts: () => boolean
  readonly stateWord: (state: string) => string
  readonly holdMs?: number
  readonly nudging?: (taskId: string) => boolean
  readonly credentialValid: (credential: Credential) => boolean
  readonly send?: (target: PushTarget, message: PushMessage, vapid: VapidKeys) => Promise<number>
  readonly now?: () => Date
  readonly log?: (line: string) => void
}

export class PushHub {
  private file: PushFile
  private readonly visible = new Set<string>()
  private watch: AlertWatch
  private latest: TasksPayload | null = null
  private unsubscribeFeed: (() => void) | null = null
  private unsubscribeNotices: (() => void) | null = null

  constructor(private readonly deps: PushHubDeps) {
    this.file = this.load()
    this.watch = new AlertWatch(deps.holdMs)
    this.follow()
  }

  publicKey(): string {
    return this.file.vapid.publicKey
  }

  subscribe(raw: unknown, credential: Credential): void {
    const target = parseSubscription(raw)
    const now = (this.deps.now ?? (() => new Date()))().toISOString()
    const others = this.file.subscriptions.filter((s) => s.endpoint !== target.endpoint)
    if (others.length >= MAX_SUBSCRIPTIONS) {
      throw new BridgeError("TOO_MANY", `at most ${MAX_SUBSCRIPTIONS} browsers can be subscribed`)
    }
    this.save([...others, { ...target, credential, createdAt: now }])
  }

  unsubscribe(endpoint: unknown, credential: Credential): boolean {
    const before = this.file.subscriptions
    const after = before.filter((s) => !(s.endpoint === endpoint && s.credential === credential))
    if (after.length === before.length) return false
    this.save(after)
    return true
  }

  subscribed(endpoint: unknown, credential: Credential): boolean {
    return this.file.subscriptions.some((s) => s.endpoint === endpoint && s.credential === credential)
  }

  setVisible(viewer: string, visible: boolean): void {
    if (visible) this.visible.add(viewer)
    else this.visible.delete(viewer)
  }

  private follow(): void {
    const want = this.file.subscriptions.length > 0
    if (want && !this.unsubscribeFeed) {
      this.watch = new AlertWatch(this.deps.holdMs)
      this.unsubscribeFeed = this.deps.feed.subscribe((payload) => void this.onTasks(payload))
      this.unsubscribeNotices = this.deps.notices?.subscribe((notice) => void this.onNotice(notice)) ?? null
    } else if (!want && this.unsubscribeFeed) {
      this.unsubscribeFeed()
      this.watch.close()
      this.unsubscribeNotices?.()
      this.unsubscribeFeed = null
      this.unsubscribeNotices = null
    }
  }

  async onNotice(notice: Notice): Promise<void> {
    if (notice.push !== true) return
    await this.deliver([
      {
        taskId: notice.taskId ?? "",
        kind: notice.kind,
        title: notice.source ?? "Rove",
        body: notice.body ? `${notice.title}\n${notice.body}` : notice.title,
        tag: `notice:${notice.at}`,
      },
    ])
  }

  async onTasks(payload: TasksPayload): Promise<void> {
    const next = new Map<string, string>()
    for (const task of payload.tasks) if (!task.deleting) next.set(task.id, task.activity?.state ?? "")
    this.latest = payload
    const sent: Promise<void>[] = []
    this.watch.next(
      next,
      payload.attention,
      (alert) => sent.push(this.onAlert(alert)),
      farSessions(payload.tasks),
      (id) => payload.tasks.find((task) => task.id === id)?.activity?.since,
    )
    await Promise.all(sent)
  }

  private async onAlert(alert: TaskAlert): Promise<void> {
    if (this.visible.size > 0 || !this.deps.crossTask()) return
    const { taskId, kind, ask } = alert
    const task = this.latest?.tasks.find((row) => row.id === taskId)
    if (!task || task.muted || silentAlert(alert, task.dispatcherTaskId !== undefined)) return
    if (this.deps.nudging?.(taskId)) return
    if (!shouldAlert({ kind, turnEnd: true }, this.deps.finishedAlerts())) return
    const question = ask?.gateId && this.latest?.gates.find((gate) => gate.id === ask.gateId)?.question
    const state = ask?.state ?? (kind === "done" ? "turn_complete" : (task.activity?.state ?? ""))
    await this.deliver([
      { taskId, kind, title: task.title, body: question?.slice(0, 200) ?? this.deps.stateWord(state) },
    ])
  }

  private async deliver(messages: readonly PushMessage[]): Promise<void> {
    const live = this.file.subscriptions.filter((s) => this.deps.credentialValid(s.credential))
    const gone = new Set(this.file.subscriptions.filter((s) => !live.includes(s)).map((s) => s.endpoint))
    const send = this.deps.send ?? ((target, message, vapid) => sendPush(target, message, vapid))
    for (const message of messages) {
      await Promise.all(
        live.map(async (s) => {
          try {
            const status = await send(s, message, this.file.vapid)
            if (status === 404 || status === 410) gone.add(s.endpoint)
            else if (status >= 400) this.deps.log?.(`[rove-bridge] push ${new URL(s.endpoint).host}: HTTP ${status}`)
          } catch (err) {
            this.deps.log?.(`[rove-bridge] push ${new URL(s.endpoint).host}: ${String(err)}`)
          }
        }),
      )
    }
    if (gone.size > 0) this.save(this.file.subscriptions.filter((s) => !gone.has(s.endpoint)))
  }

  private load(): PushFile {
    try {
      if (existsSync(this.deps.path)) {
        const raw = JSON.parse(readFileSync(this.deps.path, "utf8")) as PushFile
        if (raw?.vapid?.publicKey && raw.vapid.privateKey && Array.isArray(raw.subscriptions)) return raw
      }
    } catch {}
    const fresh: PushFile = { vapid: generateVapidKeys(), subscriptions: [] }
    writeOwnerOnly(this.deps.path, `${JSON.stringify(fresh, null, 2)}\n`)
    return fresh
  }

  private save(subscriptions: readonly StoredSubscription[]): void {
    this.file = { ...this.file, subscriptions }
    writeOwnerOnly(this.deps.path, `${JSON.stringify(this.file, null, 2)}\n`)
    this.follow()
  }
}

function parseSubscription(raw: unknown): PushTarget {
  const sub = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null
  const endpoint = sub?.endpoint
  if (typeof endpoint !== "string" || !isPushEndpoint(endpoint)) {
    throw new BridgeError("BAD_ARGS", "endpoint must be a browser push service URL")
  }
  const { p256dh, auth } = sub?.keys ?? {}
  if (typeof p256dh !== "string" || fromB64url(p256dh).length !== 65 || fromB64url(p256dh)[0] !== 4) {
    throw new BridgeError("BAD_ARGS", "keys.p256dh must be an uncompressed P-256 key")
  }
  if (typeof auth !== "string" || fromB64url(auth).length !== 16) {
    throw new BridgeError("BAD_ARGS", "keys.auth must be 16 bytes")
  }
  return { endpoint, p256dh, auth }
}
