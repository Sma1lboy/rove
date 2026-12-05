import type { ProgramStatusEvent } from "./program-status-event"

import type { DaemonActivityRegistry } from "./activity-registry.ts"
import { logDaemonInfo } from "./crash-log.ts"

export const DEFAULT_OBSERVER_POLL_MS = 10_000
export const DEFAULT_SILENCE_MS = 30_000
export const DEFAULT_WALK_EVERY_TICKS = 6
export const DEFAULT_UNSUBSCRIBED_EVERY_TICKS = 6
export const DEFAULT_CORRECT_AFTER_MS = 20_000
const WRAPPED_LAUNCH_MARK = "Engine exited (code"

export interface ObservedPtySession {
  readonly programStatusEvent?: ProgramStatusEvent
  readonly key: string
  readonly alive: boolean
  readonly pid: number | null
  readonly title: string
  readonly totalBytes: number
  readonly restored?: boolean
  readonly command?: readonly string[]
  readonly generation?: string
}

export interface ActivityObserverIo {
  onProgramStatusEvent?(event: ProgramStatusEvent): void | Promise<void>
  listSessions(): Promise<readonly ObservedPtySession[] | null>
  foregroundEngines(pids: readonly number[]): Promise<ReadonlyMap<number, { vendor: string; pid: number } | null>>
  titleTurnHint(vendor: string, title: string): "working" | "rest" | null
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
  onLiveEngines?(engines: readonly import("./engine-idle-evict.ts").LiveEngine[], now: number): void | Promise<void>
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
  readonly log?: (event: string, message: string) => void
  readonly ownerOf?: (taskId: string, tabId: string) => string
}

interface SessionTrack {
  readonly taskId: string
  readonly key: string
  readonly tabId: string
  firstSeenAt: number
  lastTotalBytes: number
  lastTitle: string
  lastActivityAt: number | null
  vendor: string | null | undefined
  enginePid: number | null
  generation?: string
  bannerWatch?: { offset: number; scannedBytes: number }
}

export function startActivityObserver(
  activity: DaemonActivityRegistry,
  io: ActivityObserverIo,
  hasSubscribers: () => boolean,
  options: ActivityObserverOptions = {},
): () => Promise<void> {
  const pollMs = options.pollMs ?? DEFAULT_OBSERVER_POLL_MS
  const silenceMs = options.silenceMs ?? DEFAULT_SILENCE_MS
  const walkEvery = Math.max(1, options.walkEveryTicks ?? DEFAULT_WALK_EVERY_TICKS)
  const unsubscribedEvery = Math.max(1, options.unsubscribedEveryTicks ?? DEFAULT_UNSUBSCRIBED_EVERY_TICKS)
  const correctAfterMs = options.correctAfterMs ?? DEFAULT_CORRECT_AFTER_MS
  const log = options.log ?? logDaemonInfo
  const ownerOf = options.ownerOf ?? ((taskId: string) => taskId)
  const tracks = new Map<string, SessionTrack>()
  let tickCount = 0
  let unsubscribedTicks = 0
  let inFlight: Promise<void> | undefined
  let stopped = false
  let bootWalkDone = false
  let listedBefore = false
  const corpseEnd = new Map<string, number>()

  const applyRest = (track: Pick<SessionTrack, "taskId" | "tabId" | "vendor">, why: string): void => {
    const outcome = activity.observeTab(track.taskId, track.tabId, "rest", {
      ...(track.vendor ? { vendor: track.vendor } : {}),
      correctHookRunningAfterMs: correctAfterMs,
    })
    if (outcome === "corrected-hook-running") {
      log("activity-observe", `idled hook-claimed running for ${track.taskId}/${track.tabId} (${why})`)
    }
  }

  const tick = async (): Promise<void> => {
    const effects: Array<void | Promise<void>> = []
    try {
      const subscribed = hasSubscribers()
      if (!subscribed && unsubscribedTicks++ % unsubscribedEvery !== 0) return
      const walkTick = !subscribed || tickCount % walkEvery === 0
      tickCount++
      const listed = await io.listSessions()
      if (stopped) return
      if (listed === null) {
        for (const track of tracks.values()) {
          activity.observeTab(track.taskId, track.tabId, "rest", {})
        }
        return
      }
      const sessions = listed
      const seen = new Set<string>()

      const now = Date.now()
      const live: SessionTrack[] = []
      const newborn = new Set<string>()
      for (const s of sessions) {
        const parts = s.key.split("::")
        if (parts.length !== 2 || !parts[0] || !parts[1]) continue
        seen.add(s.key)
        if (!s.alive) {
          if (s.restored) corpseEnd.set(s.key, s.totalBytes)
          const track = tracks.get(s.key)
          applyRest(
            track ?? { taskId: ownerOf(parts[0], parts[1]), tabId: parts[1], vendor: undefined },
            "session exited",
          )
          tracks.delete(s.key)
          continue
        }
        const known = tracks.get(s.key)
        if (known?.generation !== undefined && s.generation !== undefined && known.generation !== s.generation) {
          activity.retireEngineDeath(known.taskId, known.tabId, now)
          tracks.delete(s.key)
        }
        let track = tracks.get(s.key)
        if (!track) {
          track = {
            taskId: ownerOf(parts[0], parts[1]),
            key: s.key,
            tabId: parts[1],
            firstSeenAt: now,
            lastTotalBytes: s.totalBytes,
            lastTitle: s.title,
            lastActivityAt: null,
            vendor: undefined,
            enginePid: null,
            generation: s.generation,
          }
          tracks.set(s.key, track)
          newborn.add(s.key)
          if (s.command?.some((arg) => arg.includes(WRAPPED_LAUNCH_MARK))) {
            track.bannerWatch = listedBefore
              ? { offset: corpseEnd.get(s.key) ?? 0, scannedBytes: -1 }
              : { offset: s.totalBytes, scannedBytes: s.totalBytes }
          }
          corpseEnd.delete(s.key)
        } else if (s.totalBytes !== track.lastTotalBytes || s.title !== track.lastTitle) {
          track.lastTotalBytes = s.totalBytes
          track.lastTitle = s.title
          track.lastActivityAt = now
        }
        live.push(track)
      }
      listedBefore = true

      for (const [key, track] of tracks) {
        if (seen.has(key) && sessions.some((s) => s.key === key && s.alive)) continue
        applyRest(track, "session gone")
        tracks.delete(key)
      }

      const toWalk = live.filter(
        (t) =>
          walkTick || newborn.has(t.key) || t.vendor === undefined || (t.vendor === null && t.lastActivityAt === now),
      )
      if (toWalk.length > 0) {
        const pidByKey = new Map<string, number>()
        for (const s of sessions) {
          if (s.alive && s.pid !== null) pidByKey.set(s.key, s.pid)
        }
        try {
          const pids = toWalk.map((t) => pidByKey.get(t.key)).filter((pid): pid is number => pid !== undefined)
          const verdicts = await io.foregroundEngines(pids)
          if (stopped) return
          const bootWalk = !bootWalkDone
          bootWalkDone = true
          for (const track of toWalk) {
            const pid = pidByKey.get(track.key)
            if (pid === undefined || !verdicts.has(pid)) continue
            const found = verdicts.get(pid) ?? null
            if (found === null && typeof track.vendor === "string") {
              effects.push(
                io.onEngineExit?.({
                  taskId: track.taskId,
                  tabId: track.tabId,
                  key: track.key,
                  vendor: track.vendor,
                  pid: track.enginePid,
                }),
              )
            } else if (found === null && track.vendor === undefined && bootWalk) {
              effects.push(io.onEngineAbsentAtStart?.({ taskId: track.taskId, tabId: track.tabId, key: track.key }))
            }
            track.vendor = found?.vendor ?? null
            track.enginePid = found?.pid ?? null
            if (found) {
              track.bannerWatch = undefined
              activity.retireEngineDeath(track.taskId, track.tabId, now)
            }
          }
        } catch {}
      }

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

      if (stopped) return
      for (const track of live) {
        const key = track.key
        const session = sessions.find((s) => s.key === key)
        if (!session || track.vendor === undefined) continue
        effects.push(
          io.onEngineEvidence?.(track.taskId, track.tabId, { walkVendor: track.vendor, title: session.title }),
        )
        if (session.programStatusEvent && io.onProgramStatusEvent) {
          effects.push(io.onProgramStatusEvent(session.programStatusEvent))
          if (session.programStatusEvent.status !== null) continue
        }
        if (track.vendor === null) {
          applyRest(track, "no engine in foreground")
          continue
        }
        const silentForMs = now - (track.lastActivityAt ?? track.firstSeenAt)
        const hint = io.titleTurnHint(track.vendor, session.title)
        const claimWorking = (why: string): void => {
          const outcome = activity.observeTab(track.taskId, track.tabId, "working", {
            vendor: track.vendor ?? undefined,
          })
          if (outcome === "observed-running") {
            log("activity-observe", `seeded running for ${track.taskId}/${track.tabId} (${why})`)
          }
        }
        if (hint === "rest") applyRest(track, "engine title at rest")
        else if (track.lastActivityAt !== null && now - track.lastActivityAt < silenceMs) claimWorking("live output")
        else if (hint === "working" && silentForMs < silenceMs) claimWorking("working title frame")
        else if (silentForMs >= silenceMs) applyRest(track, `no output for ${Math.round(silentForMs / 1000)}s`)
      }
      effects.push(
        io.onLiveEngines?.(
          live.flatMap((t) =>
            typeof t.vendor === "string"
              ? [
                  {
                    key: t.key,
                    taskId: t.taskId,
                    tabId: t.tabId,
                    vendor: t.vendor,
                    generation: t.generation,
                    lastOutputAt: t.lastActivityAt ?? t.firstSeenAt,
                  },
                ]
              : [],
          ),
          now,
        ),
      )
    } catch {
    } finally {
      await Promise.allSettled(effects)
    }
  }

  const schedule = (): void => {
    if (stopped || inFlight) return
    inFlight = tick().finally(() => {
      inFlight = undefined
    })
  }
  schedule()
  const timer = setInterval(schedule, pollMs)
  timer.unref?.()
  return async () => {
    stopped = true
    clearInterval(timer)
    await inFlight
  }
}
