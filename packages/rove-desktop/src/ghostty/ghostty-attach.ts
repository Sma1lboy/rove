import { homedir } from "node:os"
import type { GhosttyBridgeWs } from "./ghostty-bridge-ws"
import type { GhosttyAddon, NativeTerminalEvent } from "./ghostty-types"
import type { DirectPtyStreamHandle, PtyDirectClient } from "./pty-direct-client"

export interface ManagedSurface {
  readonly id: string
  readonly taskId: string
  readonly tabId: string
  readonly leafId?: string
  readonly stream: string
  cols: number
  rows: number
  scale: number
  transport: "none" | "direct" | "bridge"
  directHandle: DirectPtyStreamHandle | null
  attached: boolean
  live: boolean
  visible: boolean
  lastHiddenAt: number | null
  lastAppearanceKey: string
  generation: number
  held: Array<{ readonly data: string }> | null
  kept: { readonly pid: number; readonly data: string[] } | null
  destroyed: boolean
}

export interface AttachContext {
  readonly addon: GhosttyAddon
  readonly directPty: PtyDirectClient
  readonly bridgeWs: GhosttyBridgeWs
  readonly bridgeByStream: Map<string, Set<string>>
  readonly feedBytes: (id: string, buf: Buffer, isReplay: boolean) => void
  readonly emit: (event: NativeTerminalEvent) => void
  readonly markDirectAttached: () => void
  readonly log: (message: string) => void
  readonly onDirectLost: (surface: ManagedSurface) => void
}

function keepInput(s: ManagedSurface, data?: string): void {
  const pid = s.directHandle?.openResult.pid
  if (!s.kept && typeof pid === "number") s.kept = { pid, data: [] }
  if (data !== undefined) s.kept?.data.push(data)
}

export function typeInto(directPty: Pick<PtyDirectClient, "write">, s: ManagedSurface, data: string): void {
  if (!s.live) {
    s.kept?.data.push(data)
    return
  }
  directPty.write(s.stream, data, (written) => {
    if (s.destroyed) return
    if (!written) keepInput(s, data)
    else if (s.live) s.kept = null
  })
}

async function tryAttachDirect(
  ctx: AttachContext,
  s: ManagedSurface,
  gen: number,
  cols: number,
  rows: number,
): Promise<boolean> {
  const localSession = await ctx.directPty.findLiveSession(s.stream)
  if (s.destroyed || s.generation !== gen) return false
  if (!localSession) {
    ctx.log(`ghostty ${s.stream}: bridge-ws transport (no live session on the local pty host)`)
    return false
  }
  const handle = await ctx.directPty.openStream(s.stream, localSession.cwd || homedir(), cols, rows, {
    onData: (b64) => {
      if (s.destroyed || s.generation !== gen) return
      ctx.feedBytes(s.id, Buffer.from(b64, "base64"), false)
    },
    onExit: (code) => {
      if (s.destroyed || s.generation !== gen) return
      s.live = false
      s.kept = null
      ctx.emit({ id: s.id, action: "exit", code })
    },
    onClose: () => {
      if (s.destroyed || s.generation !== gen) return
      s.live = false
      keepInput(s)
      ctx.onDirectLost(s)
    },
  })
  if (s.destroyed || s.generation !== gen) {
    handle?.close()
    return true
  }
  if (!handle) {
    ctx.log(`ghostty ${s.stream}: bridge-ws transport (the local pty host refused pty.open)`)
    return false
  }
  ctx.log(`ghostty ${s.stream}: direct transport (session is on the local pty host)`)
  s.transport = "direct"
  s.directHandle = handle
  s.live = handle.openResult.alive
  ctx.markDirectAttached()
  ctx.feedBytes(s.id, Buffer.from(handle.openResult.replay, "base64"), true)
  if (s.live && (s.cols !== cols || s.rows !== rows)) ctx.directPty.resize(s.stream, s.cols, s.rows)
  const kept = s.kept
  s.kept = null
  if (s.live && kept && kept.pid === handle.openResult.pid)
    for (const data of kept.data) typeInto(ctx.directPty, s, data)
  ctx.emit({ id: s.id, action: "notice", notice: s.live ? { kind: "none" } : { kind: "notLive" } })
  return true
}

export async function attachManagedSurface(
  ctx: AttachContext,
  s: ManagedSurface,
  detach: (surface: ManagedSurface) => void,
): Promise<void> {
  if (s.destroyed || s.cols < 10 || s.rows < 4) return
  const gen = ++s.generation
  const size = { cols: s.cols, rows: s.rows }
  detach(s)
  s.attached = true
  if (await tryAttachDirect(ctx, s, gen, size.cols, size.rows)) return
  if (s.destroyed || s.generation !== gen) return
  const connected = await ctx.bridgeWs.ensureConnected()
  if (s.destroyed || s.generation !== gen) return
  if (!connected) {
    ctx.emit({ id: s.id, action: "notice", notice: { kind: "failed", message: "not connected" } })
    return
  }
  s.transport = "bridge"
  s.kept = null
  s.held = []
  let set = ctx.bridgeByStream.get(s.stream)
  if (!set) {
    set = new Set()
    ctx.bridgeByStream.set(s.stream, set)
  }
  set.add(s.id)
  try {
    const res = await ctx.bridgeWs.request<{ alive: boolean; restored?: boolean; replay: string }>("term.attach", {
      taskId: s.taskId,
      tabId: s.tabId,
      ...(s.leafId && s.leafId !== "leaf-1" ? { leafId: s.leafId } : {}),
      cols: size.cols,
      rows: size.rows,
      acks: false,
    })
    if (s.destroyed || s.generation !== gen) return
    s.live = res.alive
    if (s.live && (s.cols !== size.cols || s.rows !== size.rows)) {
      void ctx.bridgeWs.request("term.resize", { stream: s.stream, cols: s.cols, rows: s.rows }).catch(() => {})
    }
    ctx.feedBytes(s.id, Buffer.from(res.replay, "base64"), true)
    const held = s.held ?? []
    s.held = null
    for (const h of held) ctx.feedBytes(s.id, Buffer.from(h.data, "base64"), false)
    ctx.emit({
      id: s.id,
      action: "notice",
      notice: res.alive ? { kind: "none" } : { kind: res.restored ? "restored" : "notLive" },
    })
  } catch (err) {
    if (s.destroyed || s.generation !== gen) return
    s.held = null
    const msg = err instanceof Error ? err.message : String(err)
    ctx.emit({
      id: s.id,
      action: "notice",
      notice: /TAB_NOT_LIVE/i.test(msg) ? { kind: "notLive" } : { kind: "failed", message: msg },
    })
  }
}
