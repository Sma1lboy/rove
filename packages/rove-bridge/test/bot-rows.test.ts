import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { defaultApiRuntime } from "@sma1lboy/rove-api/cli/api/runtime.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import * as bridgeApi from "../src/ops/api.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { createRoveOps } from "../src/rove-ops.ts"

const task = (id: string, extra: Partial<SerializedTask> = {}): SerializedTask =>
  ({
    id,
    title: id,
    repo: "/work/app",
    branch: `b/${id}`,
    worktreePath: `/work/${id}`,
    kind: "dir",
    status: "in_progress",
    pinned: false,
    createdAt: "2026-12-12T00:00:00.000Z",
    updatedAt: "2026-12-12T00:00:00.000Z",
    ...extra,
  }) as SerializedTask

describe("a bot's row in the feed", () => {
  let home: string
  let previous: string | undefined
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "rove-bot-rows-"))
    previous = process.env.ROVE_HOME_DIR
    process.env.ROVE_HOME_DIR = home
    const dir = join(home, ".rove", "bots", "bot-1")
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "bot.json"), JSON.stringify({ id: "bot-1", name: "Rivet", taskId: "botTask" }))
    spyOn(defaultApiRuntime, "liveTaskIds").mockResolvedValue(null)
    spyOn(bridgeApi, "createBridgeApi").mockReturnValue({ verb: async () => ({ engines: [] }) } as unknown as BridgeApi)
  })
  afterEach(() => {
    mock.restore()
    if (previous === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = previous
    rmSync(home, { recursive: true, force: true })
  })

  test("still says bot when the task record lost its connector; other rows are untouched", async () => {
    const tasks = [task("botTask"), task("plain"), task("chat", { connector: "weixin" })]
    const client = {
      request: async (name: string) => (name === "task.list" ? { tasks } : { items: [] }),
    } as unknown as RoveDaemonClient
    const signals = { changes: () => null, tokens: () => new Map(), gates: () => [], remote: () => [] }
    const payload = await createRoveOps(client, signals).tasks()
    const connector = (id: string) => payload.tasks.find((row) => row.id === id)?.connector
    expect(connector("botTask")).toBe("bot")
    expect(connector("plain")).toBeUndefined()
    expect(connector("chat")).toBe("weixin")
  })

  test("an External messages row left to a bot is marked, read once until inbox.json or the rows change", async () => {
    const tasks = [task("old", { connector: "inbox" }), task("loose", { connector: "inbox" }), task("plain")]
    let reads = 0
    let rows = ["old"]
    const client = {
      request: async (name: string) => {
        if (name === "task.list") return { tasks }
        if (name === "inbox.botRows") {
          reads++
          return { rows }
        }
        return { items: [] }
      },
    } as unknown as RoveDaemonClient
    let stamp = 0
    const signals = {
      changes: () => null,
      tokens: () => new Map(),
      gates: () => [],
      remote: () => [],
      inboxStamp: () => stamp,
    }
    const ops = createRoveOps(client, signals)
    const marked = async () => (await ops.tasks()).tasks.filter((row) => row.inboxBot).map((row) => row.id)
    expect(await marked()).toEqual(["old"])
    expect(await marked()).toEqual(["old"])
    expect(reads).toBe(1)
    rows = []
    stamp++
    expect(await marked()).toEqual([])
    expect(reads).toBe(2)
  })

  test("no External messages rows, no read", async () => {
    const asked: string[] = []
    const client = {
      request: async (name: string) => {
        asked.push(name)
        return name === "task.list" ? { tasks: [task("plain")] } : { items: [] }
      },
    } as unknown as RoveDaemonClient
    const signals = { changes: () => null, tokens: () => new Map(), gates: () => [], remote: () => [] }
    await createRoveOps(client, signals).tasks()
    expect(asked).not.toContain("inbox.botRows")
  })
})
