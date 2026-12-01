import type { AutomationRun } from "@sma1lboy/rove-daemon/daemon/contracts"
import { automationRunNeedsAttention } from "@sma1lboy/rove-daemon/daemon/contracts"

export interface NotifyingRoutine {
  readonly id: string
  readonly name: string
  readonly runs: readonly AutomationRun[]
}

export interface RoutinePush {
  readonly name: string
  readonly run: AutomationRun
}

function awaitingReport(run: AutomationRun): boolean {
  return (run.status === "dispatched" || run.status === "revived") && run.deliveryStatus === "awaiting"
}

export class RoutineTracker {
  private readonly handled = new Set<string>()
  private seeded = false

  observe(routines: readonly NotifyingRoutine[]): RoutinePush[] {
    const pushes: RoutinePush[] = []
    const current = new Set<string>()
    for (const routine of routines) {
      for (const run of routine.runs) {
        current.add(run.id)
        if (this.handled.has(run.id)) continue
        if (!this.seeded) {
          this.handled.add(run.id)
          continue
        }
        if (run.response || automationRunNeedsAttention(run.status)) {
          pushes.push({ name: routine.name, run })
          this.handled.add(run.id)
        } else if (!awaitingReport(run)) {
          this.handled.add(run.id)
        }
      }
    }
    this.seeded = true
    for (const id of this.handled) if (!current.has(id)) this.handled.delete(id)
    return pushes.reverse()
  }
}

export function renderRoutineRuns(pushes: readonly RoutinePush[]): string[] {
  return pushes.map(({ name, run }) => {
    const failed = automationRunNeedsAttention(run.status)
    const header = `[Routine ${name} #${run.runNumber}${failed ? ` ${run.status.replace(/_/g, " ")}` : ""}]`
    const body = [run.response?.text, failed ? run.error : undefined].filter(Boolean).join("\n")
    return body ? `${header}\n${body}` : header
  })
}
