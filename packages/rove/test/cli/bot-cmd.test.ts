import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { botCheckinScript, botCommand, ensureBotSession } from "@sma1lboy/rove-core/bots/session.ts"
import { BOT_CHECKIN_SCHEDULE, BOT_CONNECTOR, botHome, createBot, getBot } from "@sma1lboy/rove-core/bots/store.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

let home: string
let before: string | undefined

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-bot-cmd-"))
  before = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = home
})

afterEach(() => {
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

function daemon(tasks: { id: string; command?: string; vendor?: string }[]) {
  const calls: [string, unknown][] = []
  const client = {
    request: async (name: string, payload?: unknown) => {
      calls.push([name, payload])
      if (name === "task.list") return { tasks }
      if (name === "task.openDir") return { taskId: "T-new" }
      if (name === "automation.create") return { automation: { id: "A1" } }
      return {}
    },
  } as unknown as DaemonRpc
  return { client, calls }
}

describe("ensureBotSession", () => {
  it("opens a pinned session in the bot's home, marks it and remembers it", async () => {
    const bot = createBot({ name: "Butler", engine: "codex" })
    const { client, calls } = daemon([])
    expect(await ensureBotSession(client, bot)).toBe("T-new")
    expect(calls).toEqual([
      ["task.openDir", { dir: botHome("butler"), title: "Butler", vendor: "codex" }],
      ["task.setCommand", { taskId: "T-new", command: botCommand("codex"), vendor: "codex" }],
      ["task.pin", { taskId: "T-new", pinned: true }],
      ["task.connector", { taskId: "T-new", connector: BOT_CONNECTOR }],
      [
        "automation.create",
        { name: "Butler check-in", schedule: BOT_CHECKIN_SCHEDULE, script: botCheckinScript("T-new"), tag: "bot" },
      ],
    ])
    expect(getBot("butler")).toMatchObject({ taskId: "T-new", wake: "A1" })
    expect(botCheckinScript("T-new").command).toContain("--task-id T-new --if-runnable --plain --prompt '[check-in] ")
  })

  it("keeps a live session and replaces a deleted one, and sets up the check-in once", async () => {
    createBot({ name: "Butler" })
    const live = daemon([{ id: "T-old", command: botCommand("claude"), vendor: "claude" }])
    expect(await ensureBotSession(live.client, { ...getBot("butler")!, taskId: "T-old" })).toBe("T-old")
    expect(live.calls.map(([name]) => name)).toEqual(["task.list", "automation.create"])
    const stale = daemon([{ id: "T-old", command: "rove _claude-sdk", vendor: "claude-sdk" }])
    expect(await ensureBotSession(stale.client, { ...getBot("butler")!, taskId: "T-old" })).toBe("T-old")
    expect(stale.calls.map(([name]) => name)).toEqual(["task.list", "task.setCommand", "automation.update"])
    const gone = daemon([])
    expect(await ensureBotSession(gone.client, { ...getBot("butler")!, taskId: "T-old" })).toBe("T-new")
    expect(gone.calls.at(-1)).toEqual([
      "automation.update",
      { id: "A1", script: botCheckinScript("T-new"), tag: "bot" },
    ])
    expect(gone.calls.map(([name]) => name)).not.toContain("automation.create")
  })
})
