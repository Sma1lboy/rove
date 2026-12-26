import { expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { applyTasksPatch, diffPayload, indexPayload, isStampPatch } from "../src/feeds/tasks-patch.ts"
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
    const before = await read()
    writeFileSync(join(dir, "inbox.json"), "{}")
    const start = Date.now()
    while (pushed === 0 && Date.now() - start < 3000) await Bun.sleep(20)
    expect(pushed).toBeGreaterThan(0)
    const after = await read()
    const patch = diffPayload(indexPayload(before), indexPayload(after), after, 1)
    if (!patch) throw new Error("a delivery that changes no row must still reach open pages")
    expect(isStampPatch(patch)).toBe(true)
    expect(applyTasksPatch({ ...before, rev: 1 }, patch)).toEqual({ ...after, rev: 2 })
    expect(reads).toBe(2)
    rows = []
    const seen = pushed
    writeFileSync(join(dir, "inbox.json"), "{ }")
    const again = Date.now()
    while (pushed === seen && Date.now() - again < 3000) await Bun.sleep(20)
    expect(await marked()).toEqual([])
    expect(reads).toBe(3)
  } finally {
    process.env.ROVE_HOME_DIR = home
    rmSync(dir, { recursive: true, force: true })
  }
})

test("the channel list is read once until inbox.json changes; a daemon without the op hides nothing", async () => {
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
  await none()
  expect(asked).toEqual(["inbox.botRows"])
  expect((await none()).inboxChannels).toBeUndefined()
  const old = withInboxBotRows({ tasks: async () => payload([row("a", "inbox")]) }, client, dir, () => {})
  expect((await old()).tasks[0]?.inboxBot).toBeUndefined()
  rmSync(dir, { recursive: true, force: true })
})

test("a renamed channel's thread rows show the new name only where the title is still the automatic one", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rove-inbox-rows-"))
  const client = {
    request: async () => ({
      rows: [],
      channels: [{ id: "c1", createdAt: "t", name: "Builds" }],
      titles: { auto: { was: "build_watch_demo", now: "Builds" }, mine: { was: "build_watch_demo", now: "Builds" } },
    }),
  } as unknown as RoveDaemonClient
  const titled = (id: string, title: string) => ({ ...row(id, "inbox"), title, label: title }) as TaskRow
  const read = withInboxBotRows(
    {
      tasks: async () =>
        payload([
          titled("auto", "build_watch_demo 12-16 15:20"),
          titled("mine", "nightly, watch this"),
          titled("other", "x 12-16 15:20"),
        ]),
    },
    client,
    dir,
    () => {},
  )
  const out = await read()
  expect(out.tasks.map((t) => t.title)).toEqual(["Builds 12-16 15:20", "nightly, watch this", "x 12-16 15:20"])
  expect(out.tasks.map((t) => t.label)).toEqual(["Builds 12-16 15:20", "nightly, watch this", "x 12-16 15:20"])
  expect(out.inboxChannels).toEqual([{ id: "c1", createdAt: "t", name: "Builds" }])
  rmSync(dir, { recursive: true, force: true })
})
