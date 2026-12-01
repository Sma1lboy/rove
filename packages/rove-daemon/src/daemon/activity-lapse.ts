import {
  type ActivityLiveness,
  type ActivityLivenessProbe,
  type EngineSessionInfo,
  activityStillWorking,
} from "./activity-reduce.ts"

export const MAX_UNKNOWN_REARMS = 3

export interface LapseTarget {
  readonly taskId: string
  readonly tabId?: string
}

export interface LapseEntry {
  at: number
  vendor?: string
  session?: EngineSessionInfo
  lapse?: ReturnType<typeof setTimeout>
}

export interface LapseDeps {
  readonly staleMs: number
  readonly now: () => number
  readonly livenessAt: ActivityLivenessProbe
  readonly entryAt: (target: LapseTarget) => LapseEntry | undefined
  readonly retire: (target: LapseTarget) => void
}

export class ActivityLapseWatchdog {
  constructor(private readonly deps: LapseDeps) {}

  arm(target: LapseTarget, at: number, unknowns = 0): ReturnType<typeof setTimeout> {
    const timer = setTimeout(() => {
      void this.fire(target, at, unknowns)
    }, this.deps.staleMs)
    timer.unref?.()
    return timer
  }

  private async probe(taskId: string, vendor?: string, transcriptPath?: string): Promise<ActivityLiveness | undefined> {
    try {
      return await this.deps.livenessAt(taskId, vendor, transcriptPath)
    } catch {
      return transcriptPath ? { unknown: true } : undefined
    }
  }

  private async fire(target: LapseTarget, at: number, unknowns = 0): Promise<void> {
    const before = this.deps.entryAt(target)
    if (!before || before.at !== at) return

    const live = await this.probe(target.taskId, before.vendor, before.session?.transcriptPath)

    const cur = this.deps.entryAt(target)
    if (cur !== before) return

    if (activityStillWorking(live, at, this.deps.now(), this.deps.staleMs)) {
      const streak = live?.unknown === true ? unknowns + 1 : 0
      if (streak > MAX_UNKNOWN_REARMS) {
        this.deps.retire(target)
        return
      }
      cur.lapse = this.arm(target, at, streak)
      return
    }
    this.deps.retire(target)
  }
}
