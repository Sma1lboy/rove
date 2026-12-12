import { expect, test } from "bun:test"
import type { Automation } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { BOT_ROUTINE_TAG } from "../src/bots.ts"
import type { BridgeClient } from "../src/bridge.ts"
import { changedSchedule, routineTime, saveRoutineTime } from "../src/routine-time.ts"

const bot = { id: "B", label: "Alfred", connector: "bot" } as TaskRow
const routine: Automation = {
  id: "weekly",
  name: "Review",
  prompt: "Check all open issues",
  schedule: "5 9 1,15 JAN,MAR MON-FRI",
  target: { kind: "existing-tab", taskId: "B", tabId: "tab-2" },
  enabled: false,
  missedRunGraceMinutes: 60,
  createdAt: "",
  updatedAt: "",
}
function bridge(latest?: Automation) {
  const calls: unknown[] = []
  const client = {
    async request(op: string, args?: unknown) {
      calls.push([op, args])
      if (op === "routine.list") return { automations: latest ? [latest] : [] }
      return {}
    },
  } as unknown as BridgeClient
  return { client, calls }
}

test("changing a paused bot's time sends only its id and schedule, preserving every calendar field", async () => {
  const current = routineTime(routine, [bot])
  if (!current) throw new Error("expected an editable time")
  expect(current.time).toBe("09:05")
  const { client, calls } = bridge(routine)
  for (const invalid of ["", "09:05", "24:00", "03:60", "1:23", "*/5"]) {
    expect(await saveRoutineTime(client, current, invalid)).toBe(false)
  }
  expect(calls).toEqual([])
  expect(await saveRoutineTime(client, current, "00:09")).toBe(true)
  expect(calls).toEqual([
    ["routine.list", undefined],
    ["routine.update", { id: "weekly", schedule: "9 0 1,15 JAN,MAR MON-FRI" }],
  ])
})

test("a removed, rescheduled or retargeted routine cannot be overwritten from a stale dialog", async () => {
  const current = routineTime(routine, [bot])
  if (!current) throw new Error("expected an editable time")
  for (const latest of [
    undefined,
    { ...routine, schedule: "0 7 * * *" },
    { ...routine, enabled: true },
    { ...routine, target: { ...routine.target!, tabId: "tab-4" } },
  ]) {
    const { client, calls } = bridge(latest)
    expect(await saveRoutineTime(client, current, "18:15")).toBe(false)
    expect(calls).toEqual([["routine.list", undefined]])
  }
})

test("only a fixed clock time on an ordinary bot routine is editable", () => {
  const standing = { ...routine, target: undefined, persistentSession: true, sessionTaskId: bot.id }
  const current = routineTime(standing, [bot])
  if (!current) throw new Error("standing bot was missed")
  expect(changedSchedule(current, "23:59")).toBe("59 23 1,15 JAN,MAR MON-FRI")
  for (const schedule of [undefined, "*/5 * * * *", "0 9,17 * * *", "0 8-10 * * *", "0 26 * * *"])
    expect(routineTime({ ...routine, schedule }, [bot])).toBeNull()
  expect(routineTime({ ...standing, tag: BOT_ROUTINE_TAG }, [bot])).toBeNull()
  expect(routineTime(routine, [{ ...bot, id: "other" }])).toBeNull()
  expect(routineTime(routine, [{ ...bot, connector: undefined }])).toBeNull()
})
