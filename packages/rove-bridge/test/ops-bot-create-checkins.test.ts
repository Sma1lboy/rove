import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { getBot } from "@sma1lboy/rove-core/bots/store.ts"
import { chatDeps, chatOps } from "../src/ops/bots/chat.ts"
import { fakeApi } from "./task-ops-harness.ts"

const before = process.env.ROVE_HOME_DIR
let home = ""

afterEach(() => {
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

test("a bot created with check-ins off gets its check-in switched off from the start, the next bot and a restored Rove keep theirs, and the reply says what is really set", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  const found = chatDeps.claude
  const routines: { id: string; enabled: boolean; tag?: string }[] = []
  let failCreate = false
  let hidden = false
  const { api, calls } = fakeApi({
    "task.openDir": () => ({ taskId: `T-${calls.filter((c) => "rpc" in c && c.rpc === "task.openDir").length}` }),
    "task.list": () => ({ tasks: [{ id: "T-1" }, { id: "T-2" }, { id: "T-3", archived: hidden }, { id: "T-4" }] }),
    "automation.create": () => {
      if (failCreate) throw new Error("daemon busy")
      const last = calls.at(-1) as { payload: { enabled?: boolean; tag?: string } }
      const row = { id: `A-${routines.length + 1}`, enabled: last.payload.enabled !== false, tag: last.payload.tag }
      routines.push(row)
      return { automation: row }
    },
    "automation.list": () => ({ automations: routines }),
  })
  const create = (args: Record<string, unknown>) => chatOps["bots.create"]?.run(args, { api })
  const updates = () =>
    calls.filter((c) => "rpc" in c && c.rpc === "automation.update").map((c) => "rpc" in c && c.payload)
  chatDeps.claude = async () => "/bin/claude"
  try {
    expect(await create({ name: "Quiet", checkins: false })).toEqual({ taskId: "T-1", checkins: false })
    expect(routines).toEqual([{ id: "A-1", enabled: false, tag: "bot" }])
    expect(getBot("quiet")).toMatchObject({ wake: "A-1" })

    expect(await create({ name: "Watch" })).toEqual({ taskId: "T-2", checkins: true })
    expect(routines[1]).toEqual({ id: "A-2", enabled: true, tag: "bot" })

    expect(await create({ template: "rove" })).toEqual({ taskId: "T-3", checkins: true })
    hidden = true
    expect(await create({ template: "rove", checkins: false })).toEqual({ taskId: "T-3", checkins: true })
    expect(calls.filter((c) => "verb" in c && c.verb === "unarchive")).toEqual([
      { verb: "unarchive", argv: ["--task-id=T-3"] },
    ])
    expect(routines[2]?.enabled).toBe(true)
    expect(updates().some((p) => p && "enabled" in (p as object))).toBe(false)

    failCreate = true
    expect(await create({ name: "Later", checkins: false })).toEqual({ taskId: "T-4", checkins: null })
    failCreate = false
    const { ensureBotSession } = await import("@sma1lboy/rove-core/bots/session.ts")
    await ensureBotSession({ request: api.rpc.bind(api) }, getBot("later") as never)
    expect(routines[3]).toEqual({ id: "A-4", enabled: false, tag: "bot" })

    await expect(create({ name: "Odd", checkins: "no" })).rejects.toThrow("checkins")
    expect(getBot("odd")).toBeNull()
  } finally {
    chatDeps.claude = found
  }
})
