import { nextCronRuns } from "@sma1lboy/rove-core/automations/cron-core.ts"

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type Obj = { [key: string]: Json }
const isObj = (v: Json | undefined): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v)

export function demoRoutineWrite(op: string, args: Obj, rows: Json[], now: number): Json | undefined {
  if (op === "routine.update") {
    for (const row of rows) if (isObj(row) && row.id === args.id) Object.assign(row, args)
    return {}
  }
  if (op === "routine.setEnabled") {
    for (const row of rows) if (isObj(row) && row.id === args.id) row.enabled = args.enabled === true
    return {}
  }
  if (op !== "routine.create") return undefined
  const automation: Obj = {
    id: `r-new-${rows.length}`,
    name: args.name ?? "",
    prompt: args.prompt ?? "",
    enabled: true,
    ...(typeof args.repo === "string" ? { repo: args.repo } : {}),
    ...(typeof args.schedule === "string"
      ? { schedule: args.schedule, nextRunAt: new Date(nextCronRuns(args.schedule, now, 1)[0] ?? now).toISOString() }
      : {}),
    ...(typeof args.event === "string" ? { eventTriggers: [{ kind: args.event }] } : {}),
    ...(typeof args.targetTask === "string"
      ? { target: { kind: "existing-tab", taskId: args.targetTask, tabId: args.targetTab ?? "tab-1" } }
      : {}),
  }
  rows.push(automation)
  return { automation }
}

export function demoRoutinePreview(schedule: string, now: number): Json {
  return {
    runs: nextCronRuns(schedule, now, 3).map((at) => new Date(at).toISOString()),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    computer: "Demo Mac",
  }
}
