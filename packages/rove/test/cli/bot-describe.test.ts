import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { botDeps } from "@sma1lboy/rove-api/cli/api/handlers/service/handlers-bots.ts"
import { botListRows } from "@sma1lboy/rove-api/cli/api/runtime/bot-rows.ts"
import { describeBot, purposeLine } from "@sma1lboy/rove-core/bots/home/describe.ts"
import { DESCRIPTION_MAX, descriptionLength } from "@sma1lboy/rove-core/bots/home/description.ts"
import { type BotRecord, botHome, createBot, getBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { botTable } from "../../src/cli/commands/bot-table.ts"
import { expectApiError } from "./api-handler-fixtures.ts"

let home: string
const before = process.env.ROVE_HOME_DIR

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-bot-describe-"))
  process.env.ROVE_HOME_DIR = home
  createBot({ name: "Scout", prompt: "Watch the iOS release. Chase the review when it stalls." })
  updateBot("scout", { taskId: "T-SCOUT" })
})

afterEach(() => {
  vi.restoreAllMocks()
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

const client = { request: async () => ({}) } as unknown as DaemonRpc
type Said = { bot: BotRecord; kept?: boolean }
async function describeAs(session: string | null, ...argv: string[]): Promise<Said> {
  vi.spyOn(botDeps, "self").mockResolvedValue(session ? { taskId: session } : null)
  return (await invokeVerb("bot-describe", argv, { client })) as Said
}

it("a bot has a line from its SOUL.md at once, then its own, then the owner's, which it cannot replace", async () => {
  expect(describeBot(getBot("scout")!)).toEqual({ description: "Watch the iOS release", descriptionSource: "auto" })
  await describeAs("T-SCOUT", "--text", "Fixing\nthe\tsearch \u0007box")
  expect(getBot("scout")).toMatchObject({ description: "Fixing the search box", descriptionSource: "auto" })
  await describeAs(null, "--id", "scout", "--text", "管搜索框")
  expect(await describeAs("T-SCOUT", "--text", "Something else")).toMatchObject({
    kept: true,
    bot: { description: "管搜索框", descriptionSource: "manual" },
  })
  await describeAs("T-SCOUT", "--text", "The owner told me this", "--owner")
  expect(getBot("scout")).toMatchObject({ description: "The owner told me this", descriptionSource: "manual" })
  expect((await describeAs(null, "--id", "scout", "--clear")).bot.description).toBe("Watch the iOS release")
  await describeAs("T-SCOUT", "--text", "Mine again")
  expect(getBot("scout")).toMatchObject({ description: "Mine again", descriptionSource: "auto" })
})

it("refuses a line that is too long or empty, and a bot that names another bot or clears its line", async () => {
  createBot({ name: "Other" })
  const long = "字".repeat(DESCRIPTION_MAX + 1)
  await expectApiError(() => describeAs(null, "--id", "scout", "--text", long), "BAD_DESCRIPTION", /61 characters/)
  await expectApiError(() => describeAs(null, "--id", "scout", "--text", " \n"), "BAD_DESCRIPTION")
  await expectApiError(() => describeAs("T-SCOUT", "--id", "other", "--text", "x"), "BOT_DESCRIBE_REFUSED")
  await expectApiError(() => describeAs("T-SCOUT", "--clear"), "BOT_DESCRIBE_REFUSED")
  expect(getBot("scout")?.description).toBeUndefined()
})

it("every other change to a bot keeps its line", () => {
  updateBot("scout", { describe: { description: "Mine", descriptionSource: "manual" } })
  updateBot("scout", { name: "Ranger", paused: true, model: "m", wake: "A1" })
  expect(getBot("scout")).toMatchObject({ name: "Ranger", description: "Mine", descriptionSource: "manual" })
  expect(readFileSync(join(botHome("scout"), "AGENTS.md"), "utf8")).toContain("bot-describe --text")
})

it("the automatic line is the first sentence of what the bot is for, plain and at most 60 characters", () => {
  const soul = (text: string) => purposeLine(`# Who\n\nhi\n\n## 我负责什么\n\n${text}\n\n## Boundaries\n\nno`)
  expect(soul("- **看住** [发布](https://x.y)。别的不管。")).toBe("看住 发布")
  expect(soul("Runs v1.2 of the site. Then more.")).toBe("Runs v1.2 of the site")
  const cut = soul("Looks after every open pull request in all of the owner's repositories, all day long")
  expect(descriptionLength(cut)).toBeLessThanOrEqual(DESCRIPTION_MAX)
  expect(cut).toBe("Looks after every open pull request in all of the owner's…")
  expect(purposeLine("# Who\n\nnothing")).toBe("")
})

it("the list says who is working, waiting on the owner or idle, and still lists bots without a daemon", async () => {
  for (const [name, taskId] of [
    ["Busy", "T-BUSY"],
    ["Parent", "T-PARENT"],
  ] as const) {
    createBot({ name })
    updateBot(name.toLowerCase(), { taskId })
  }
  const kind = (value: string) => ({ task: { kind: value, since: 1 }, tabs: {} })
  const replies: Record<string, unknown> = {
    "status.list": { tasks: { "T-SCOUT": kind("unseen"), "T-BUSY": kind("running"), "T-PARENT": kind("idle") } },
    "gate.list": { gates: [{ taskId: "T-CHILD", status: "open" }] },
    "task.list": {
      tasks: [{ id: "T-SCOUT" }, { id: "T-BUSY" }, { id: "T-PARENT" }, { id: "T-CHILD", parentTaskId: "T-PARENT" }],
    },
  }
  const rows = await botListRows({ request: async (name: string) => replies[name] } as unknown as DaemonRpc)
  expect(Object.fromEntries(rows.map((row) => [row.id, row.state]))).toEqual({
    scout: "idle",
    busy: "working",
    parent: "waiting",
  })
  const broken = await botListRows({ request: () => Promise.reject(new Error("down")) } as unknown as DaemonRpc)
  expect(broken.map((row) => [row.id, row.description, row.state])).toContainEqual([
    "scout",
    "Watch the iOS release",
    undefined,
  ])
})

it("the table lines up across Chinese and English names and cuts the line to a narrow terminal", () => {
  const now = Date.parse("2026-12-25T12:00:00Z")
  const at = new Date(now - 3 * 3_600_000).toISOString()
  const row = { createdAt: "", home: "/h", taskId: "T1", state: "idle" as const, lastActiveAt: at }
  const bots = [
    { ...row, id: "a", name: "北极星", description: "盯着 iOS 发布，审核卡住就去催" },
    { ...row, id: "scout", name: "Scout", paused: true, taskId: undefined, description: "Watches the iOS release" },
  ]
  const wide = botTable(bots, undefined, now).split("\n")
  const cells = (line: string | undefined, word: string) => displayWidth(line?.slice(0, line.indexOf(word)) ?? "")
  expect(cells(wide[0], "盯着")).toBe(cells(wide[1], "Watches"))
  expect(wide[0]).toMatch(/^a +北极星 +active +T1 +idle +3h +盯着 iOS 发布，审核卡住就去催$/)
  for (const line of botTable(bots, 64, now).split("\n")) expect(displayWidth(line)).toBeLessThanOrEqual(64)
})
