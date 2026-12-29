import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { OWNER_BACK } from "@sma1lboy/rove-daemon/daemon/automations/automation-event-contracts.ts"
import { chatOps } from "../src/ops/bots/chat.ts"
import { pagesOps } from "../src/ops/tasks/pages.ts"
import { fakeApi } from "./task-ops-harness.ts"

const before = process.env.ROVE_HOME_DIR
let home = ""

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-reminder-"))
  process.env.ROVE_HOME_DIR = home
  createBot({ name: "Cody", engine: "codex" })
  updateBot("cody", { taskId: "T-BOT", wake: "r-wake" })
})

afterEach(() => {
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

const target = { kind: "existing-tab", taskId: "T-BOT", tabId: "tab-1" }
const reminder = {
  id: "r-open",
  name: "Cody: unfinished things",
  enabled: true,
  schedule: "36 15 28 12 *",
  eventTriggers: [{ kind: "local", filter: { event: OWNER_BACK } }],
  target,
  prompt: "[check-in] [unfinished] Nobody wrote this and the owner does not see it.",
}
const asked = {
  id: "r-brief",
  name: "Morning brief",
  enabled: true,
  schedule: "0 8 * * *",
  target,
  prompt: "Brief me.",
}
const yearly = { ...asked, id: "r-year", name: "New year note", schedule: "0 9 1 1 *" }
const listed = {
  automations: [asked, reminder, yearly],
  lastRunStatus: { "r-open": "dispatched" },
  keepsDaemonAlive: true,
}

test("the Routines page is not sent the reminder a bot keeps for itself, and keeps what the person set up", async () => {
  const { api } = fakeApi({ "routine-list": listed })
  const reply = (await pagesOps["routine.list"]?.run({}, { api } as never)) as typeof listed
  expect(reply.automations.map((row) => row.id)).toEqual(["r-brief", "r-year"])
  expect(reply.keepsDaemonAlive).toBe(true)
})

test("the bot panel lists the routines that deliver into the bot's chat without that reminder", async () => {
  const wake = { id: "r-wake", name: "wake", enabled: true, schedule: "0 10,14,18 * * *", tag: "bot" }
  let asks = 0
  const { api } = fakeApi({ "automation.list": () => (asks++ === 0 ? { automations: [wake] } : listed) })
  const reply = (await chatOps["bots.routines"]?.run({ taskId: "T-BOT" }, { api } as never)) as typeof listed
  expect(reply.automations.map((row) => row.id)).toEqual(["r-wake", "r-brief", "r-year"])
})
