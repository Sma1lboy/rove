import { afterEach, expect, test } from "bun:test"
import type { AppModel } from "../src/model.ts"
import { draftKey, getDraft } from "../src/terminal/composer/term-drafts.ts"
import { engineStarting } from "../src/transcript/live/engine-start.ts"
import { deliver, outbox } from "../src/transcript/outbox.tsx"

afterEach(() => outbox.set({}))

const stopped = { alive: false, engineAlive: false }
const shell = { alive: true, engineAlive: false }
const up = { alive: true, engineAlive: true }
const exit = (cause: "signIn" | "stopped") => ({ code: 1, signal: null, failure: { cause, engine: "Claude" } })

test("a stopped engine counts as starting until it is up, says why it failed, or ten seconds pass", () => {
  expect(engineStarting("s1", stopped, 0)).toBe(true)
  expect(engineStarting("s1", shell, 1000)).toBe(true)
  expect(engineStarting("s1", up, 2000)).toBe(false)
  expect(engineStarting("s2", { ...stopped, exit: exit("stopped") }, 0)).toBe(true)
  expect(engineStarting("s2", { ...shell, exit: exit("signIn") }, 1000)).toBe(false)
  expect(engineStarting("s3", stopped, 0)).toBe(true)
  expect(engineStarting("s3", shell, 10_000)).toBe(false)
})

test("an engine that ended and left its shell open is not starting", () => {
  expect(engineStarting("s4", shell, 0)).toBe(false)
})

function startingModel(taskId: string, last: object) {
  const calls: string[] = []
  let tab: object = stopped
  const model = {
    tasks: { get: () => ({ tasks: [{ id: taskId }], archived: [] }) },
    tabs: { get: () => ({ [taskId]: [{ id: "tab-1", kind: "engine", ...tab }] }) },
    selection: { get: () => ({ taskId, tabId: "tab-1" }) },
    refreshTabsNow: async () => {
      tab = tab === stopped ? shell : last
    },
    client: {
      request: async (op: string, args: { prompt?: string; restartExited?: boolean }) => {
        calls.push(args.prompt ?? (args.restartExited ? `${op} restart` : op))
        return { delivered: true }
      },
    },
  } as unknown as AppModel
  return { model, calls }
}

test("a message typed while the engine starts goes out once it is up, without restarting it", async () => {
  const { model, calls } = startingModel("e1", up)
  await deliver(model, "e1", "tab-1", "go on", false)
  expect(calls).toEqual(["term.revive", "go on"])
})

test("a message typed while the engine starts is back in the message box when it cannot start", async () => {
  const { model, calls } = startingModel("e2", { ...shell, exit: exit("signIn") })
  await expect(deliver(model, "e2", "tab-1", "go on", false)).rejects.toThrow()
  expect(calls).toEqual(["term.revive"])
  expect(getDraft(draftKey("e2", "tab-1"))).toBe("go on")
})
