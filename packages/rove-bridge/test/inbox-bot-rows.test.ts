import { expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client"
import { withInboxBotRows } from "../src/inbox-agent.ts"
import type { TaskRow, TasksPayload } from "../src/transport/protocol.ts"

const row = (id: string, connector?: string) => ({ id, ...(connector ? { connector } : {}) }) as TaskRow
const payload = (tasks: TaskRow[]): TasksPayload => ({ tasks, attention: [], gates: [] })

test("rows left to a bot are marked, read again only when inbox.json changes, and the change is pushed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rove-inbox-rows-"))
  const home = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = dir
  try {
    let rows = ["old"]
    let reads = 0
    const client = {
      request: async () => {
        reads++
        return { rows }
      },
    } as unknown as RoveDaemonClient
    let pushed = 0
    const tasks = async () => payload([row("old", "inbox"), row("loose", "inbox"), row("plain")])
    const read = withInboxBotRows({ tasks }, client, dir, () => pushed++)
    const marked = async () => (await read()).tasks.filter((r) => r.inboxBot).map((r) => r.id)
    expect(await marked()).toEqual(["old"])
    expect(await marked()).toEqual(["old"])
    expect(reads).toBe(1)
    rows = []
    writeFileSync(join(dir, "inbox.json"), "{}")
    const start = Date.now()
    while (pushed === 0 && Date.now() - start < 3000) await Bun.sleep(20)
    expect(pushed).toBeGreaterThan(0)
    expect(await marked()).toEqual([])
    expect(reads).toBe(2)
  } finally {
    process.env.ROVE_HOME_DIR = home
    rmSync(dir, { recursive: true, force: true })
  }
})

test("no External messages rows, no read; a daemon without the op hides nothing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rove-inbox-rows-"))
  const asked: string[] = []
  const client = {
    request: async (name: string) => {
      asked.push(name)
      throw new Error("unknown request")
    },
  } as unknown as RoveDaemonClient
  const none = withInboxBotRows({ tasks: async () => payload([row("plain")]) }, client, dir, () => {})
  expect((await none()).tasks).toHaveLength(1)
  expect(asked).toEqual([])
  const old = withInboxBotRows({ tasks: async () => payload([row("a", "inbox")]) }, client, dir, () => {})
  expect((await old()).tasks[0]?.inboxBot).toBeUndefined()
  rmSync(dir, { recursive: true, force: true })
})
