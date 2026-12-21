import type { Automation } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"

type Launch = Pick<Automation, "script" | "target" | "vendor" | "model" | "modelEffort">

export interface RoutineEngineText {
  readonly full: string
  readonly short: string
}

export function routineEngineText(
  routine: Launch,
  nameOf: (vendor: string) => string,
  unset: string,
): RoutineEngineText | null {
  if (routine.script || routine.target) return null
  const name = routine.vendor ? nameOf(routine.vendor) : unset
  return {
    full: [name, routine.model, routine.modelEffort].filter(Boolean).join(" · "),
    short: routine.model ?? name,
  }
}
