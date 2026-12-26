import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { resetVerifiedSelfSession, verifiedSelfSession } from "@sma1lboy/rove-api/cli/api/runtime/dispatcher.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { FakeClient, expectApiError, stubRuntime } from "./api-handler-fixtures.ts"

const invocationOverride = vi.hoisted(() => ({ current: null as string[] | null }))

vi.mock("@sma1lboy/rove-core/lib/node/process/invocation.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sma1lboy/rove-core/lib/node/process/invocation.ts")>()
  return {
    ...actual,
    roveCliInvocation: (opts?: { sameInstall?: boolean }) =>
      invocationOverride.current ?? actual.roveCliInvocation(opts),
  }
})

import { botCheckinScript, botCommand, ensureBotSession, refreshBots } from "@sma1lboy/rove-core/bots/session.ts"
import {
  BOT_CHECKIN_SCHEDULE,
  BOT_CONNECTOR,
  botCheckinPrompt,
  botHome,
  createBot,
  getBot,
  updateBot,
} from "@sma1lboy/rove-core/bots/store.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { engineLaunchArgv } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { parseEngineCommand } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"

let home: string
let before: string | undefined

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-bot-cmd-"))
  before = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = home
})

afterEach(() => {
  invocationOverride.current = null
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

function daemon(tasks: { id: string; title?: string; command?: string; vendor?: string; deletion?: object }[]) {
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

  it("gives every bot that already exists this Rove's wake-up prompt when the daemon starts", async () => {
    createBot({ name: "Butler" })
    updateBot("butler", { taskId: "T-old", wake: "A1" })
    createBot({ name: "Fresh" })
    const { client, calls } = daemon([])
    await refreshBots(client)
    expect(calls.filter(([name]) => name !== "task.list")).toEqual([
      ["automation.update", { id: "A1", script: botCheckinScript("T-old"), tag: "bot" }],
    ])
    expect(botCheckinPrompt()).not.toContain("'")
  })

  it("starts a sleeping bot from this install once the folder it was saved with is gone", async () => {
    for (const name of ["Moved", "Current", "Leaving"]) updateBot(createBot({ name }).id, { taskId: `T-${name}` })
    const gone = "/gone/bun /gone/rove-run.js _headless claude"
    const { client, calls } = daemon([
      { id: "T-Moved", title: "Moved", command: gone, vendor: "claude" },
      { id: "T-Current", title: "Current", command: botCommand("claude"), vendor: "claude" },
      { id: "T-Leaving", title: "Leaving", command: gone, vendor: "claude", deletion: { phase: "running" } },
    ])
    await refreshBots(client)
    expect(calls.filter(([name]) => name.startsWith("task.") && name !== "task.list")).toEqual([
      ["task.setCommand", { taskId: "T-Moved", command: botCommand("claude"), vendor: "claude" }],
    ])
  })

  it("dates what a bot noted through an older Rove and gives each such bot a reminder, five minutes apart", async () => {
    const notedAt = Math.floor((Date.now() - 3 * 60 * 60_000) / 60_000) * 60
    for (const name of ["One", "Two", "Empty"]) {
      const { id } = createBot({ name })
      updateBot(id, { taskId: `T-${id}` })
      mkdirSync(join(botHome(id), "memory"), { recursive: true })
      const file = join(botHome(id), "memory", "open.md")
      writeFileSync(file, name === "Empty" ? "" : `Essay of ${name}; next: publish\n`)
      utimesSync(file, notedAt, notedAt)
    }
    const rows: { id: string; nextRunAt: string; target: { taskId: string }; schedule: string }[] = []
    const dismissed: string[] = []
    const client = {
      request: async (name: string, p: Record<string, never>) => {
        if (name === "attention.dismissRoutine") dismissed.push(p.automationId ?? "")
        if (name === "automation.create") {
          const [m = 0, h = 0, d = 0, mo = 0] = String(p.schedule).split(" ").map(Number)
          const nextRunAt = new Date(new Date().getFullYear(), mo - 1, d, h, m).toISOString()
          rows.push({ ...p, id: `A${rows.length}`, nextRunAt } as never)
        }
        return { automations: rows, tasks: [] }
      },
    } as unknown as DaemonRpc
    await refreshBots(client)
    await refreshBots(client)
    expect(rows.map((row) => row.target.taskId).sort()).toEqual(["T-one", "T-two"])
    expect(dismissed.sort()).toEqual(["A0", "A1"])
    const [a = 0, b = 0] = rows.map((row) => Date.parse(row.nextRunAt))
    expect(b - a).toBeGreaterThanOrEqual(5 * 60_000)
    expect(a - Date.now()).toBeLessThan(2 * 60_000)
    const at = new Date(notedAt * 1000)
    const two = (n: number) => String(n).padStart(2, "0")
    const stamp = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`
    expect(readFileSync(join(botHome("one"), "memory", "open.md"), "utf8")).toBe(
      `- Essay of One; next: publish (since ${stamp}; asked 0)\n`,
    )
  })

  it("keeps a live session and replaces a deleted one, and sets up the check-in once", async () => {
    createBot({ name: "Butler" })
    const live = daemon([{ id: "T-old", title: "Butler", command: botCommand("claude"), vendor: "claude" }])
    expect(await ensureBotSession(live.client, { ...getBot("butler")!, taskId: "T-old" })).toBe("T-old")
    expect(live.calls.map(([name]) => name)).toEqual(["task.list", "automation.create"])
    const stale = daemon([{ id: "T-old", title: "Butler", command: "rove _claude-sdk", vendor: "claude-sdk" }])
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

  it("puts the bot's name back on a session whose title drifted from it", async () => {
    createBot({ name: "Butler" })
    const { client, calls } = daemon([
      { id: "T-old", title: "Sorting the inbox", command: botCommand("claude"), vendor: "claude" },
    ])
    await ensureBotSession(client, { ...getBot("butler")!, taskId: "T-old" })
    expect(calls).toContainEqual(["task.rename", { taskId: "T-old", title: "Butler" }])
  })

  it("shell-quotes Windows backslash paths in botCheckinScript and botCommand so bash keeps the backslashes", async () => {
    const cases = [
      [
        "C:\\Users\\alice\\AppData\\Roaming\\npm\\node_modules\\bun\\bin\\bun.exe",
        "C:\\Users\\alice\\AppData\\Roaming\\npm\\node_modules\\@sma1lboy\\rove\\dist\\cli\\rove-run.js",
      ],
      [
        "C:\\Users\\O'Brien\\Program Files\\bun\\bin\\bun.exe",
        "C:\\Users\\O'Brien\\AppData\\Roaming\\npm\\node_modules\\@sma1lboy\\rove\\dist\\cli\\rove-run.js",
      ],
    ] as const
    for (const inv of cases) {
      invocationOverride.current = [...inv]
      const script = botCheckinScript("T-win")
      const direct = spawnSync("bash", ["-c", script.command], { encoding: "utf8" })
      expect(direct.stderr).toContain(inv[0])

      const parsed = execFileSync("bash", ["-c", `printf '%s\\0' ${script.command}`], { encoding: "utf8" })
        .split("\0")
        .slice(0, -1)
      expect(parsed).toEqual([
        inv[0],
        inv[1],
        "api",
        "send",
        "--task-id",
        "T-win",
        "--if-runnable",
        "--plain",
        "--prompt",
        botCheckinPrompt(),
      ])

      const cmd = botCommand("claude")
      const expectedArgv = [inv[0], inv[1], "_headless", "claude", "--dangerously-skip-permissions"]
      expect(parseEngineCommand(cmd)).toEqual(expectedArgv)
      expect(engineLaunchArgv({ command: cmd, vendor: "claude" })).toEqual(expectedArgv)
    }

    invocationOverride.current = [...cases[0]]
    createBot({ name: "Butler" })
    updateBot("butler", { taskId: "T-win", wake: "A1" })
    const { client, calls } = daemon([
      { id: "T-win", title: "Butler", command: botCommand("claude"), vendor: "claude" },
    ])
    await ensureBotSession(client, getBot("butler")!)
    expect(calls).toContainEqual(["automation.update", { id: "A1", script: botCheckinScript("T-win"), tag: "bot" }])
  })
})

describe("update --title on a bot's session", () => {
  const tasks = { "task.list": () => ({ tasks: [{ id: "T-BOT" }] }), "task.rename": () => ({}), "task.pin": () => ({}) }

  async function runAs(taskId: string | null, argv: string[], verb = "update") {
    resetVerifiedSelfSession()
    if (taskId)
      await verifiedSelfSession(
        { ROVE_TASK_ID: taskId, ROVE_TAB_ID: "tab-1" },
        {
          sessions: async () => [{ key: `${taskId}::tab-1`, pid: 100, alive: true }],
          ps: async () => "  100     1 rove headless claude\n  500   100 bun rove api update",
          pid: 500,
        },
      )
    else await verifiedSelfSession({})
    const client = new FakeClient(tasks)
    try {
      return { client, out: await invokeVerb(verb, argv, { client, runtime: stubRuntime() }) }
    } finally {
      resetVerifiedSelfSession()
    }
  }

  beforeEach(() => {
    createBot({ name: "Butler" })
    updateBot("butler", { taskId: "T-BOT" })
  })

  it("is refused from the bot's own session, with or without --task-id, and writes nothing", async () => {
    for (const argv of [
      ["--title", "Sorting the inbox", "--pinned", "false"],
      ["--task-id", "T-BOT", "--title", "Sorting the inbox"],
    ]) {
      await expectApiError(() => runAs("T-BOT", argv), "BOT_RENAME_REFUSED", /the bot "Butler"/)
      await runAs("T-BOT", argv).catch((err) => expect(err.data.hint).toMatch(/bot-rename --name/))
    }
    expect(getBot("butler")?.name).toBe("Butler")
  })

  it("still lets the bot change its other fields", async () => {
    const { client } = await runAs("T-BOT", ["--pinned", "true"])
    expect(client.requests.map((r) => r.name)).toContain("task.pin")
  })

  it("renames the bot when the owner or another session runs it", async () => {
    await runAs(null, ["--task-id", "T-BOT", "--title", "Jeeves"])
    expect(getBot("butler")?.name).toBe("Jeeves")
    const { client } = await runAs("T-OTHER", ["--task-id", "T-BOT", "--title", "Wooster"])
    expect(getBot("butler")?.name).toBe("Wooster")
    expect(client.requests).toContainEqual({ name: "task.rename", payload: { taskId: "T-BOT", title: "Wooster" } })
  })

  it("bot-rename lets the bot rename itself, everywhere its name shows", async () => {
    const { client } = await runAs("T-BOT", ["--name", "铆钉"], "bot-rename")
    expect(client.requests).toContainEqual({ name: "task.rename", payload: { taskId: "T-BOT", title: "铆钉" } })
    expect(getBot("butler")?.name).toBe("铆钉")
    expect(readFileSync(join(botHome("butler"), "AGENTS.md"), "utf8")).toMatch(/^# 铆钉/)
  })

  it("bot-rename refuses a bot renaming another bot, and works from the owner's shell", async () => {
    createBot({ name: "Scout" })
    updateBot("scout", { taskId: "T-SCOUT" })
    await expectApiError(() => runAs("T-BOT", ["--id", "scout", "--name", "X"], "bot-rename"), "BOT_RENAME_REFUSED")
    expect(getBot("scout")?.name).toBe("Scout")
    await runAs(null, ["--id", "scout", "--name", "Ranger"], "bot-rename")
    expect(getBot("scout")?.name).toBe("Ranger")
  })
})
