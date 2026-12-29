import type { ProgramStatus } from "../pty/osc-signals.ts"
import { isGroupTab } from "../tasks/group-tab.ts"
import type { ProgramStatusEvent } from "./program-status-event"

import { ABSENT_MS } from "../../client/emptied-host.ts"
import { logDaemonInfo } from "../infra/crash-log.ts"
import { isProcessAlive } from "../infra/paths.ts"
import type { DaemonActivityRegistry } from "./activity-registry.ts"

export const DEFAULT_OBSERVER_POLL_MS = 10_000
export const DEFAULT_SILENCE_MS = 30_000
export const DEFAULT_WALK_EVERY_TICKS = 6
export const DEFAULT_UNSUBSCRIBED_EVERY_TICKS = 6
export const DEFAULT_CORRECT_AFTER_MS = 20_000
export const PANE_LEAF = /^leaf-\d+$/
const WRAPPED_LAUNCH_MARK = "Engine exited (code"

export interface ObservedPtySession {
  readonly programStatusEvent?: ProgramStatusEvent
  readonly key: string
  readonly alive: boolean
  readonly pid: number | null
  readonly title: string
  readonly totalBytes: number
  readonly lastActiveAt?: number
  readonly restored?: boolean
  readonly evicted?: boolean
  readonly command?: readonly string[]
  readonly generation?: string
  readonly exit?: { readonly code: number | null; readonly signal: string | null } | null
  readonly interruptedAt?: number
}

export interface LookedTab {
  readonly taskId: string
  readonly tabId: string
  readonly engine: string | null | undefined
  readonly status?: ProgramStatus["state"]
}

export interface ActivityObserverIo {
  onLooked?(tabs: readonly LookedTab[]): void
  onTurnOver?(taskId: string, tabId: string): void | Promise<void>
  onProgramStatusEvent?(event: ProgramStatusEvent): void | Promise<void>
  listSessions(): Promise<readonly ObservedPtySession[] | null>
  foregroundEngines(pids: readonly number[]): Promise<ReadonlyMap<number, { vendor: string; pid: number } | null>>
  titleTurnHint(vendor: string, title: string, statusLost: boolean): "working" | "rest" | null
  screenAsks?(vendor: string, key: string, announced: boolean): Promise<boolean | null>
  onScreenAsks?(taskId: string, tabId: string, asks: boolean, since?: number): void | Promise<void>
  onEngineEvidence?(
    taskId: string,
    tabId: string,
    evidence: { readonly walkVendor: string | null; readonly title: string },
  ): void | Promise<void>
  onEngineExit?(info: {
    taskId: string
    tabId: string
    key: string
    vendor: string
    pid: number | null
  }): void | Promise<void>
  onLiveEngines?(
    engines: readonly import("../quota/engine-idle-evict.ts").LiveEngine[],
    now: number,
  ): void | Promise<void>
  onEngineAbsentAtStart?(info: { taskId: string; tabId: string; key: string }): void | Promise<void>
  scanEngineExitBanner?(info: {
    taskId: string
    tabId: string
    key: string
    sinceOffset: number
  }): Promise<{ offset: number; died: boolean } | null>
}

export interface ActivityObserverOptions {
  readonly pollMs?: number
  readonly silenceMs?: number
  readonly walkEveryTicks?: number
  readonly unsubscribedEveryTicks?: number
  readonly correctAfterMs?: number
  readonly absentMs?: number
  readonly log?: (event: string, message: string) => void
  readonly ownerOf?: (taskId: string, tabId: string) => string
}

interface SessionTrack {
  readonly taskId: string
  readonly key: string
  readonly tabId: string
  readonly pane: boolean
  firstSeenAt: number
  seenAt: number
  lastTotalBytes: number
  lastTitle: string
  lastActivityAt: number | null
  vendor: string | null | undefined
  enginePid: number | null
  engineSeen?: boolean
  generation?: string
  bannerWatch?: { offset: number; scannedBytes: number }
  walkedAt?: number
  shellSince?: number
  screenRead?: { readonly bytes: number; readonly asks: boolean; readonly since?: number }
}

interface ObserverState {
  readonly activity: DaemonActivityRegistry
  readonly io: ActivityObserverIo
  readonly hasSubscribers: () => boolean
  readonly silenceMs: number
  readonly walkEvery: number
  readonly unsubscribedEvery: number
  readonly correctAfterMs: number
  readonly absentMs: number
  readonly log: (event: string, message: string) => void
  readonly ownerOf: (taskId: string, tabId: string) => string
  readonly tracks: Map<string, SessionTrack>
  readonly corpseEnd: Map<string, number>
  unreachableSince?: number
  tickCount: number
  unsubscribedTicks: number
  stopped: boolean
  bootWalkDone: boolean
  listedBefore: boolean
}

function applyRestObservation(
  state: ObserverState,
  track: Pick<SessionTrack, "taskId" | "tabId" | "vendor" | "pane">,
  why: string,
): void {
  if (track.pane) return
  const outcome = state.activity.observeTab(track.taskId, track.tabId, "rest", {
    ...(track.vendor ? { vendor: track.vendor } : {}),
    correctHookRunningAfterMs: state.correctAfterMs,
  })
  if (outcome === "corrected-hook-running") {
    state.log("activity-observe", `idled hook-claimed running for ${track.taskId}/${track.tabId} (${why})`)
  }
}

function reconcileSessionTracks(
  state: ObserverState,
  sessions: readonly ObservedPtySession[],
  now: number,
): { live: SessionTrack[]; newborn: Set<string> } {
  const seen = new Set<string>()
  const live: SessionTrack[] = []
  const newborn = new Set<string>()
  for (const s of sessions) {
    const [keyTask, keyTab, leaf, ...rest] = s.key.split("::")
    if (!keyTask || !keyTab || rest.length > 0 || isGroupTab(keyTab)) continue
    if (leaf !== undefined && !PANE_LEAF.test(leaf)) continue
    const pane = leaf !== undefined
    const tabId = pane ? `${keyTab}::${leaf}` : keyTab
    seen.add(s.key)
    if (!s.alive) {
      if (s.restored) state.corpseEnd.set(s.key, s.totalBytes)
      const track = state.tracks.get(s.key)
      applyRestObservation(
        state,
        track ?? { taskId: state.ownerOf(keyTask, keyTab), tabId, vendor: undefined, pane },
        "session exited",
      )
      state.tracks.delete(s.key)
      continue
    }
    const known = state.tracks.get(s.key)
    if (known?.generation !== undefined && s.generation !== undefined && known.generation !== s.generation) {
      state.activity.retireEngineDeath(known.taskId, known.tabId, known.seenAt)
      state.tracks.delete(s.key)
    }
    let track = state.tracks.get(s.key)
    if (!track) {
      track = {
        taskId: state.ownerOf(keyTask, keyTab),
        key: s.key,
        tabId,
        pane,
        firstSeenAt: now,
        seenAt: now,
        lastTotalBytes: s.totalBytes,
        lastTitle: s.title,
        lastActivityAt: null,
        vendor: undefined,
        enginePid: null,
        generation: s.generation,
      }
      state.tracks.set(s.key, track)
      newborn.add(s.key)
      if (!pane && s.command?.some((arg) => arg.includes(WRAPPED_LAUNCH_MARK))) {
        track.bannerWatch = state.listedBefore
          ? { offset: state.corpseEnd.get(s.key) ?? 0, scannedBytes: -1 }
          : { offset: s.totalBytes, scannedBytes: s.totalBytes }
      }
      state.corpseEnd.delete(s.key)
    } else if (s.totalBytes !== track.lastTotalBytes || s.title !== track.lastTitle) {
      track.lastTotalBytes = s.totalBytes
      track.lastTitle = s.title
      track.lastActivityAt = now
    }
    track.seenAt = now
    live.push(track)
  }
  state.listedBefore = true

  const alive = new Set<string>()
  for (const s of sessions) if (s.alive) alive.add(s.key)
  for (const [key, track] of state.tracks) {
    if (seen.has(key) && alive.has(key)) continue
    applyRestObservation(state, track, "session gone")
    void readScreen(state, track, null).catch(() => {})
    state.tracks.delete(key)
  }
  return { live, newborn }
}

async function walkForegroundEngines(
  state: ObserverState,
  sessions: readonly ObservedPtySession[],
  live: readonly SessionTrack[],
  newborn: ReadonlySet<string>,
  walkTick: boolean,
  now: number,
  effects: Array<void | Promise<void>>,
): Promise<boolean> {
  const toWalk = live.filter(
    (t) =>
      walkTick ||
      newborn.has(t.key) ||
      t.vendor === undefined ||
      (t.vendor === null && t.lastActivityAt === now) ||
      (typeof t.vendor === "string" && t.enginePid !== null && !isProcessAlive(t.enginePid)),
  )
  if (toWalk.length === 0) return true
  const pidByKey = new Map<string, number>()
  for (const s of sessions) {
    if (s.alive && s.pid !== null) pidByKey.set(s.key, s.pid)
  }
  try {
    const pids = toWalk.map((t) => pidByKey.get(t.key)).filter((pid): pid is number => pid !== undefined)
    const verdicts = await state.io.foregroundEngines(pids)
    if (state.stopped) return false
    const bootWalk = !state.bootWalkDone
    state.bootWalkDone = true
    for (const track of toWalk) {
      const pid = pidByKey.get(track.key)
      if (pid === undefined || !verdicts.has(pid)) continue
      const found = verdicts.get(pid) ?? null
      const left = found === null && !track.pane
      if (left && typeof track.vendor === "string") {
        effects.push(
          state.io.onEngineExit?.({
            taskId: track.taskId,
            tabId: track.tabId,
            key: track.key,
            vendor: track.vendor,
            pid: track.enginePid,
          }),
        )
      } else if (left && track.vendor === undefined && bootWalk) {
        effects.push(state.io.onEngineAbsentAtStart?.({ taskId: track.taskId, tabId: track.tabId, key: track.key }))
      }
      track.walkedAt = now
      track.shellSince = found ? undefined : (track.shellSince ?? now)
      track.vendor = found?.vendor ?? null
      track.enginePid = found?.pid ?? null
      if (found) {
        track.engineSeen = true
        track.bannerWatch = undefined
        state.activity.retireEngineDeath(track.taskId, track.tabId, now)
      }
    }
  } catch {}
  return true
}

function scanExitBanners(
  io: ActivityObserverIo,
  live: readonly SessionTrack[],
  effects: Array<void | Promise<void>>,
): void {
  for (const track of live) {
    const watch = track.bannerWatch
    if (!watch || watch.scannedBytes === track.lastTotalBytes) continue
    watch.scannedBytes = track.lastTotalBytes
    const scan = io.scanEngineExitBanner?.({
      taskId: track.taskId,
      tabId: track.tabId,
      key: track.key,
      sinceOffset: watch.offset,
    })
    if (!scan) continue
    effects.push(
      scan.then((result) => {
        if (!result) {
          watch.scannedBytes = -1
          return
        }
        if (result.died) track.bannerWatch = undefined
        else watch.offset = result.offset
      }),
    )
  }
}

async function readScreen(state: ObserverState, track: SessionTrack, vendor: string | null): Promise<void> {
  const last = track.screenRead
  const bytes = track.lastTotalBytes
  const announced = state.activity.stateOf(track.taskId, track.tabId) === "permission_needed"
  let asks: boolean | null = false
  if (vendor === null) {
    if (!last?.asks || state.activity.hookAsks(track.taskId, track.tabId)) return
  } else if (last?.bytes !== bytes) asks = (await state.io.screenAsks?.(vendor, track.key, announced)) ?? null
  else if (last.asks && !announced) asks = true
  else return
  if (asks === null || state.stopped) return
  const since = asks ? (last?.since ?? Date.now()) : undefined
  await state.io.onScreenAsks?.(track.taskId, track.tabId, asks, since)
  track.screenRead = { bytes, asks, since }
}

function statusLost({ programStatusEvent: event }: ObservedPtySession): boolean {
  if (!event) return true
  return event.guessed === true && (event.status?.state === "working" || event.status?.state === "blocked")
}

function unseenEngineWorks(
  state: ObserverState,
  track: SessionTrack,
  session: ObservedPtySession,
  now: number,
): boolean {
  if (track.engineSeen || now - (track.lastActivityAt ?? track.firstSeenAt) >= state.silenceMs) return false
  const vendor = state.activity.hookRunningVendor(track.taskId, track.tabId)
  return vendor !== undefined && state.io.titleTurnHint(vendor, session.title, statusLost(session)) === "working"
}

function evaluateLiveTracks(
  state: ObserverState,
  sessions: readonly ObservedPtySession[],
  live: readonly SessionTrack[],
  now: number,
  effects: Array<void | Promise<void>>,
): void {
  const byKey = new Map<string, (typeof sessions)[number]>()
  for (const s of sessions) if (!byKey.has(s.key)) byKey.set(s.key, s)
  for (const track of live) {
    const session = byKey.get(track.key)
    if (!session || track.vendor === undefined) continue
    if (!track.pane)
      effects.push(
        state.io.onEngineEvidence?.(track.taskId, track.tabId, { walkVendor: track.vendor, title: session.title }),
      )
    if (session.programStatusEvent && state.io.onProgramStatusEvent) {
      effects.push(state.io.onProgramStatusEvent(session.programStatusEvent))
      if (session.programStatusEvent.status !== null && !session.programStatusEvent.guessed) continue
    }
    effects.push(readScreen(state, track, track.vendor))
    if (track.pane) continue
    if (track.vendor === null) {
      if (unseenEngineWorks(state, track, session, now)) continue
      applyRestObservation(state, track, "no engine in foreground")
      if (track.walkedAt === now && track.shellSince !== now)
        effects.push(state.io.onTurnOver?.(track.taskId, track.tabId))
      continue
    }
    const silentForMs = now - (track.lastActivityAt ?? track.firstSeenAt)
    const hint = state.io.titleTurnHint(track.vendor, session.title, statusLost(session))
    const claimWorking = (why: string): void => {
      const outcome = state.activity.observeTab(track.taskId, track.tabId, "working", {
        vendor: track.vendor ?? undefined,
      })
      if (outcome === "observed-running") {
        state.log("activity-observe", `seeded running for ${track.taskId}/${track.tabId} (${why})`)
      }
    }
    if (hint === "rest") {
      applyRestObservation(state, track, "engine title at rest")
      if (state.activity.stateOf(track.taskId, track.tabId) === "idle")
        effects.push(state.io.onTurnOver?.(track.taskId, track.tabId))
    } else if (track.lastActivityAt !== null && now - track.lastActivityAt < state.silenceMs)
      claimWorking("live output")
    else if (hint === "working" && silentForMs < state.silenceMs) claimWorking("working title frame")
    else if (silentForMs >= state.silenceMs) {
      applyRestObservation(state, track, `no output for ${Math.round(silentForMs / 1000)}s`)
    }
  }
  effects.push(
    state.io.onLiveEngines?.(
      live.flatMap((t) =>
        typeof t.vendor === "string" && !t.pane
          ? [
              {
                key: t.key,
                taskId: t.taskId,
                tabId: t.tabId,
                vendor: t.vendor,
                generation: t.generation,
                offset: t.lastTotalBytes,
                status: byKey.get(t.key)?.programStatusEvent?.status?.state,
                seenAt: t.firstSeenAt,
                lastActiveAt: byKey.get(t.key)?.lastActiveAt ?? t.lastActivityAt ?? t.firstSeenAt,
              },
            ]
          : [],
      ),
      now,
    ),
  )
}

async function runActivityObserverTick(state: ObserverState): Promise<void> {
  const effects: Array<void | Promise<void>> = []
  let looked: readonly LookedTab[] | undefined
  try {
    const subscribed = state.hasSubscribers()
    if (!subscribed && state.unsubscribedTicks++ % state.unsubscribedEvery !== 0) return
    const walkTick = !subscribed || state.tickCount % state.walkEvery === 0
    state.tickCount++
    const listed = await state.io.listSessions()
    if (state.stopped) return
    if (listed === null) {
      state.unreachableSince ??= Date.now()
      if (Date.now() - state.unreachableSince < state.absentMs) return
      for (const track of state.tracks.values()) {
        state.activity.observeTab(track.taskId, track.tabId, "rest", {})
      }
      return
    }
    state.unreachableSince = undefined
    const now = Date.now()
    const { live, newborn } = reconcileSessionTracks(state, listed, now)
    if (!(await walkForegroundEngines(state, listed, live, newborn, walkTick, now, effects))) return
    scanExitBanners(state.io, live, effects)
    if (state.stopped) return
    evaluateLiveTracks(state, listed, live, now, effects)
    const statuses = new Map(
      listed.map(({ key, programStatusEvent: event }) => [key, event?.guessed ? undefined : event?.status?.state]),
    )
    looked = live
      .filter((track) => !track.pane)
      .map(({ taskId, tabId, vendor, key }) => ({
        taskId,
        tabId,
        engine: vendor,
        status: statuses.get(key),
      }))
  } catch {
  } finally {
    await Promise.allSettled(effects)
    if (looked && !state.stopped) state.io.onLooked?.(looked)
  }
}

export function startActivityObserver(
  activity: DaemonActivityRegistry,
  io: ActivityObserverIo,
  hasSubscribers: () => boolean,
  options: ActivityObserverOptions = {},
): () => Promise<void> {
  const pollMs = options.pollMs ?? DEFAULT_OBSERVER_POLL_MS
  const state: ObserverState = {
    activity,
    io,
    hasSubscribers,
    silenceMs: options.silenceMs ?? DEFAULT_SILENCE_MS,
    walkEvery: Math.max(1, options.walkEveryTicks ?? DEFAULT_WALK_EVERY_TICKS),
    unsubscribedEvery: Math.max(1, options.unsubscribedEveryTicks ?? DEFAULT_UNSUBSCRIBED_EVERY_TICKS),
    correctAfterMs: options.correctAfterMs ?? DEFAULT_CORRECT_AFTER_MS,
    absentMs: options.absentMs ?? ABSENT_MS,
    log: options.log ?? logDaemonInfo,
    ownerOf: options.ownerOf ?? ((taskId: string) => taskId),
    tracks: new Map<string, SessionTrack>(),
    corpseEnd: new Map<string, number>(),
    tickCount: 0,
    unsubscribedTicks: 0,
    stopped: false,
    bootWalkDone: false,
    listedBefore: false,
  }
  let inFlight: Promise<void> | undefined

  const schedule = (): void => {
    if (state.stopped || inFlight) return
    inFlight = runActivityObserverTick(state).finally(() => {
      inFlight = undefined
    })
  }
  schedule()
  const timer = setInterval(schedule, pollMs)
  timer.unref?.()
  return async () => {
    state.stopped = true
    clearInterval(timer)
    await inFlight
  }
}
