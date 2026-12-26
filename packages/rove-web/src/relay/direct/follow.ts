import type { BridgeClient } from "../../bridge.ts"
import { prefsStore } from "../../settings/prefs.ts"
import { appShell } from "../../shell/app-shell.ts"
import { openBridgeSocket, relayed } from "../relay-transport.ts"
import type { DirectSocket } from "./direct-socket.ts"
import { alreadyNear, findDirect, refusedByBrowser } from "./find-direct.ts"
import { type ReadyLine, readyLine } from "./ready-line.ts"

const AFTER_OPEN_MS = 1500
const RENEW_MS = 50 * 60_000
const LOOK_MS = 250
const KEPT_LONG_MS = 60_000
const TRY_GAP_MS = 10_000
const RENEW_GAP_MS = 5 * 60_000
const MUCH_FASTER = 0.7
const LEAST_GAIN_MS = 5

export const worthIt = (directMs: number, domainMs: number): boolean =>
  directMs <= domainMs * MUCH_FASTER && domainMs - directMs >= LEAST_GAIN_MS

export const wentSlow = (directMs: number, domainMs: number): boolean => directMs > domainMs * 1.2

const pause = (ms: number) => new Promise<void>((done) => window.setTimeout(done, ms))

export class DirectRoute {
  private looking = false
  private flaky = false
  private triedAt = Number.NEGATIVE_INFINITY
  private since = 0
  private domainMs = 0
  private socket: DirectSocket | null = null
  private watch: number | null = null

  constructor(
    private readonly client: BridgeClient,
    private readonly deps: {
      readonly wanted: () => boolean
      readonly find: () => Promise<DirectSocket | null>
      readonly domain: () => WebSocket
    },
  ) {}

  networkChanged(): Promise<void> {
    this.socket?.checkNow()
    this.flaky = false
    return this.look()
  }

  turnedOn(): Promise<void> {
    this.triedAt = Number.NEGATIVE_INFINITY
    return this.networkChanged()
  }

  async look(): Promise<void> {
    const { client, deps } = this
    const { state, direct } = client.conn.get()
    if (this.looking || this.flaky || state !== "open" || !deps.wanted()) return
    if (Date.now() - this.triedAt < (direct ? RENEW_GAP_MS : TRY_GAP_MS)) return
    if (direct && Date.now() - this.since < RENEW_MS) return
    this.looking = true
    this.triedAt = Date.now()
    try {
      if (!client.conn.get().direct) this.domainMs = await this.askDomain()
      const socket = await deps.find()
      if (!socket) return
      const line = await readyLine(socket as unknown as WebSocket, true)
      if (!worthIt(line.ms, this.domainMs)) return line.ws.close()
      if (!(await this.move(line))) return
      this.socket = socket
      this.since = Date.now()
      this.keepWatch()
    } catch {
    } finally {
      this.looking = false
    }
  }

  lost(): void {
    if (!this.socket) return
    this.socket = null
    if (this.watch !== null) window.clearTimeout(this.watch)
    this.flaky = Date.now() - this.since < KEPT_LONG_MS
    if (!this.flaky) this.triedAt = Number.NEGATIVE_INFINITY
  }

  private async askDomain(): Promise<number> {
    let best = Number.POSITIVE_INFINITY
    for (let i = 0; i < 3; i++) {
      const at = performance.now()
      await this.client.request("hello")
      best = Math.min(best, performance.now() - at)
    }
    return best
  }

  private async move(line: ReadyLine): Promise<boolean> {
    while (line.ws.readyState === 1) {
      if (line.direct && !this.deps.wanted()) break
      if (this.client.moveTo(line)) return true
      await pause(LOOK_MS)
    }
    line.ws.close()
    return false
  }

  private keepWatch(): void {
    if (this.watch !== null) window.clearTimeout(this.watch)
    this.watch = window.setTimeout(() => void this.check(), 10_000)
  }

  private async check(): Promise<void> {
    const socket = this.socket
    if (!socket || !this.client.conn.get().direct) return
    const beat = socket.bestBeat()
    if (!this.deps.wanted() || (beat !== null && wentSlow(beat, this.domainMs))) {
      this.triedAt = Date.now()
      const line = await readyLine(this.deps.domain(), false).catch(() => null)
      if (line && (await this.move(line))) return
    } else await this.look()
    if (this.socket === socket || this.client.conn.get().direct) this.keepWatch()
  }
}

export function followDirect(client: BridgeClient, token: string, url: string): void {
  if (!token || relayed || appShell() || window.roveDesktop || typeof RTCPeerConnection === "undefined") return
  if (alreadyNear(window.location.hostname)) return
  const wanted = () => prefsStore.get().loaded && prefsStore.get().prefs.directLink
  const route = new DirectRoute(client, {
    wanted,
    find: async () => ((await refusedByBrowser()) ? null : findDirect(token)),
    domain: () => openBridgeSocket(url, ["rove.v1", `rove.bearer.${token}`]),
  })
  let wasDirect = false
  let wasOpen = false
  client.conn.subscribe(() => {
    const { state, direct } = client.conn.get()
    if (wasDirect && !direct) route.lost()
    wasDirect = direct === true
    const open = state === "open"
    if (open && !wasOpen) window.setTimeout(() => void route.look(), AFTER_OPEN_MS)
    wasOpen = open
  })
  let on = wanted()
  prefsStore.subscribe(() => {
    if (on === wanted()) return
    on = !on
    if (on) void route.turnedOn()
  })
  const changed = () => void route.networkChanged()
  window.addEventListener("online", changed)
  window.addEventListener("offline", changed)
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && changed())
  const link = (navigator as { connection?: EventTarget }).connection
  link?.addEventListener?.("change", changed)
}
