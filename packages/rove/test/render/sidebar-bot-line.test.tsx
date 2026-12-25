/** @jsxImportSource @opentui/react */

import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BOT_CONNECTOR, createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { SidebarTree } from "../../src/tui-react/panes/sidebar/SidebarTree"
import { waitingBots, waitingBotsCell } from "../../src/tui-react/workspace/sidebar/bot-waiting"
import { resetBots } from "../../src/tui/panes/sidebar/bot-about"
import { act, renderComponent, waitForFrameText } from "./harness"

const savedHome = process.env.ROVE_HOME_DIR
const home = mkdtempSync(join(tmpdir(), "rove-bot-line-"))
afterAll(() => {
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
  waitingBotsCell.set("")
  resetBots()
  rmSync(home, { recursive: true, force: true })
})

const task = (id: string, extra: Partial<Task>): Task => ({
  id: toTaskId(id),
  title: id,
  repo: home,
  branch: "",
  worktreePath: home,
  kind: "task",
  status: "in_progress",
  vendor: "claude",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  ...extra,
})

test("a bot's row says what it is for, and that it needs the owner when its worker asks", async () => {
  process.env.ROVE_HOME_DIR = home
  createBot({ name: "Scout", prompt: "Watch the release." })
  updateBot("scout", { taskId: "T-SCOUT" })
  const bot = task("T-SCOUT", { title: "Scout", connector: BOT_CONNECTOR })
  const worker = task("T-WORKER", { parentTaskId: toTaskId("T-SCOUT") })
  const { frame } = await renderComponent(
    <SidebarTree tasks={[bot]} selectedId={null} onSelect={() => {}} focused={true} width={40} />,
    { width: 40, height: 16, providers: { kv: true } },
  )
  expect(await waitForFrameText(frame, "Watch the release")).not.toContain("needs you")

  expect(waitingBots([bot, worker], [{ taskId: "T-WORKER", status: "answered" }])).toEqual([])
  const waiting = waitingBots([bot, worker], [{ taskId: "T-WORKER", status: "open" }])
  act(() => waitingBotsCell.set(waiting.join("|")))
  await waitForFrameText(frame, "needs you · Watch the release")
})
