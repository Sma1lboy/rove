import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { publicMessages } from "@sma1lboy/rove-core/bots/group-public.ts"
import { changeMemberSession } from "@sma1lboy/rove-core/bots/group-session.ts"
import { postGroup, readThread } from "@sma1lboy/rove-core/bots/group-store.ts"
import { groupBusy } from "@sma1lboy/rove-core/bots/group.ts"
import { addGroupPage } from "@sma1lboy/rove-core/bots/group/pages.ts"
import { createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { groupSessionHooks } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/group-chat.ts"
import type { HeadlessHost } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { groupDeps, groupOps } from "../src/ops/bots/bot-groups.ts"
import { fakeApi } from "./task-ops-harness.ts"

const env = { home: process.env.ROVE_HOME_DIR, task: process.env.ROVE_TASK_ID }
const original = { ...groupDeps }
const PAGE = { taskId: "T-scout", view: "files", path: "/draft/index.html" } as const
const members = ["scout", "writer"].map((id) => ({ id, taskId: `T-${id}` }))
const api = {
  ...fakeApi().api,
  rpc: async (_: string, payload: unknown) =>
    ({ task: { id: (payload as { taskId: string }).taskId, connector: "bot" } }) as never,
}

beforeEach(() => {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-bot-pages-"))
  process.env.ROVE_TASK_ID = "T-scout"
  for (const { id, taskId } of members) {
    createBot({ id, name: id === "scout" ? "Scout" : "Writer", soul: "role" })
    updateBot(id, { taskId })
  }
})
afterEach(() => {
  Object.assign(groupDeps, original)
  rmSync(process.env.ROVE_HOME_DIR as string, { recursive: true, force: true })
  for (const [key, was] of [
    ["ROVE_HOME_DIR", env.home],
    ["ROVE_TASK_ID", env.task],
  ] as const)
    if (was === undefined) Reflect.deleteProperty(process.env, key)
    else process.env[key] = was
})

const create = () =>
  groupOps["bots.groupSave"]?.run({ name: "Crew", members }, { api }) as Promise<{
    id: string
    updated: number
  }>

test("a page a bot shows while it answers stands on that answer, and the other bots read of it", async () => {
  const group = await create()
  Object.assign(groupDeps, {
    wake: undefined,
    run: async (_: unknown, _bot: unknown, _input: string, opts: { judge?: boolean }) => {
      if (opts.judge) return JSON.stringify({ speak: false, why: "nothing-new" })
      addGroupPage(group.id, "T-scout", PAGE)
      return "The page is ready."
    },
  })
  await groupOps["bots.groupSend"]?.run({ id: group.id, updated: group.updated, text: "@Scout show me" }, { api })
  for (let i = 0; i < 2000 && groupBusy(readThread(group.id).turn); i++) await Bun.sleep(1)
  const turn = readThread(group.id).turn
  expect(turn?.replies.find((r) => r.state === "done")).toMatchObject({
    state: "done",
    text: "The page is ready.",
    pages: [PAGE],
  })
  expect(turn && publicMessages(turn).at(-1)?.text).toContain("/draft/index.html")
})

test("a page no message followed is posted when the bot's turn ends, and only then", async () => {
  const group = await create()
  const { turnEnd } = groupSessionHooks(group.id, { update() {}, note() {} } as unknown as HeadlessHost)
  turnEnd(undefined, "s1", false)
  expect(readThread(group.id).turn).toBeNull()
  postGroup(group.id, readThread(group.id).group.updated, { text: "@Scout show me" })
  addGroupPage(group.id, "T-scout", PAGE)
  changeMemberSession(group.id, "T-scout", (s) => ({ ...s, called: true, spoke: true }))
  turnEnd(undefined, "s1", false)
  expect(readThread(group.id).turn).toMatchObject({ author: { taskId: "T-scout" }, text: "index.html", pages: [PAGE] })
  turnEnd(undefined, "s1", false)
  expect(readThread(group.id).group.seq).toBe(2)
})
