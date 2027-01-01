import { afterEach, beforeEach, expect, test } from "bun:test"
import { execFile } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as tick } from "node:timers/promises"
import { wakeMember } from "@sma1lboy/rove-core/bots/group-session.ts"
import { type GroupThread, groupBusy } from "@sma1lboy/rove-core/bots/group.ts"
import { groupFault } from "@sma1lboy/rove-core/bots/group/fault.ts"
import { createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { groupDeps, groupOps } from "../src/ops/bots/bot-groups.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { fakeApi } from "./task-ops-harness.ts"

const home = process.env.ROVE_HOME_DIR
const original = groupDeps.run
const members = ["scout", "writer", "desk"].map((id) => ({ id, taskId: `T-${id}` }))
const SECRET = "sk-fake-0000 /Users/someone/private/notes.md"
const api: BridgeApi = {
  ...fakeApi().api,
  async rpc(name, payload) {
    if (name !== "task.get") throw new Error(name)
    return { task: { id: (payload as { taskId: string }).taskId, connector: "bot" } } as never
  },
}

function child(stderr: string, timeout = 10_000, sleepMs = 0): Promise<string> {
  const script = "await Bun.sleep(Number(process.env.WAIT)); console.error(process.env.SAY); process.exit(1)"
  const env = { ...process.env, SAY: stderr, WAIT: String(sleepMs) }
  return new Promise((resolve, reject) =>
    execFile(process.execPath, ["-e", script], { timeout, env }, (error, out) =>
      error ? reject(error) : resolve(out),
    ),
  )
}

beforeEach(() => {
  groupDeps.wake = undefined
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-bot-fail-"))
  for (const { id, taskId } of members) {
    createBot({ id, name: id[0]?.toUpperCase() + id.slice(1), soul: `# ${id}` })
    updateBot(id, { taskId })
  }
})

afterEach(() => {
  groupDeps.wake = wakeMember
  groupDeps.run = original
  const fixture = process.env.ROVE_HOME_DIR
  if (fixture?.startsWith(join(tmpdir(), "rove-bot-fail-"))) rmSync(fixture, { recursive: true, force: true })
  if (home === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = home
})

const run = <T>(op: string, args: Record<string, unknown>) => groupOps[`bots.${op}`].run(args, { api }) as Promise<T>
const read = (id: string) => run<GroupThread>("groupRead", { id })
async function send(text: string) {
  const { id } = await run<GroupThread["group"]>("groupSave", { name: "Crew", members })
  const { group } = await read(id)
  await run("groupSend", { id, updated: group.updated, text })
  const deadline = Date.now() + 10_000
  while (groupBusy((await read(id)).turn) && Date.now() < deadline) await tick(5)
  const { turn } = await read(id)
  expect(groupBusy(turn)).toBe(false)
  return turn
}
const rows = (turn: Awaited<ReturnType<typeof send>>) =>
  turn?.replies.map((r) => `${r.member.id}:${r.state}:${r.stage ?? ""}:${r.fault ?? ""}`).toSorted()

test("a real engine child's error reaches the parent and is sorted by cause, not by stray numbers", async () => {
  const fault = (stderr: string) => child(stderr).then(() => "ok", groupFault)
  expect(await fault("error: Not logged in · Please run /login")).toBe("auth")
  expect(await fault("error: Invalid API key · Fix external API key")).toBe("auth")
  expect(await fault("API Error: 401 Unauthorized")).toBe("auth")
  expect(await fault("    at run (/tmp/build-401/engine.ts:401:7)\nerror: socket hang up")).toBe("engine")
  expect(await fault("error: 401 tests failed in /srv/a401")).toBe("engine")
  expect(await child("", 200, 5000).then(() => "ok", groupFault)).toBe("timeout")
})

test("when every judgment fails, each bot is marked with its cause and nothing from the error is kept", async () => {
  groupDeps.run = (_, bot, _input, opts) =>
    opts.judge
      ? child(bot.id === "desk" ? `fatal: engine crashed ${SECRET}` : `error: Not logged in ${SECRET}`)
      : Promise.resolve("never")
  const turn = await send("这个怎么修")
  expect(rows(turn)).toEqual(["desk:failed:judge:engine", "scout:failed:judge:auth", "writer:failed:judge:auth"])
  expect(JSON.stringify(turn)).not.toContain("sk-fake")
  expect(JSON.stringify(turn)).not.toContain("/Users/someone")
})

test("a bot that decides to stay quiet is never a failure; a failed one next to it is still told apart", async () => {
  groupDeps.run = (_, bot, _input, opts) =>
    !opts.judge
      ? Promise.resolve("never")
      : bot.id === "scout"
        ? child("error: Not logged in")
        : Promise.resolve(JSON.stringify({ speak: false, why: "nothing-new" }))
  expect(rows(await send("这个怎么修"))).toEqual(["desk:silent::", "scout:failed:judge:auth", "writer:silent::"])
  groupDeps.run = (_, _bot, _input, opts) =>
    Promise.resolve(opts.judge ? JSON.stringify({ speak: false, why: "nothing-new" }) : "never")
  expect(rows(await send("这个怎么修"))).toEqual(["desk:silent::", "scout:silent::", "writer:silent::"])
})

test("a follow-up judgment that fails is kept as a failure instead of vanishing", async () => {
  let deskJudged = 0
  groupDeps.run = (_, bot, _input, opts) => {
    if (!opts.judge) return Promise.resolve("Desk should look at this")
    if (bot.id === "desk" && ++deskJudged === 2) return child("error: Not logged in")
    return Promise.resolve(JSON.stringify({ speak: bot.id === "writer", why: "adds" }))
  }
  const turn = await send("这个怎么修")
  expect(deskJudged).toBe(2)
  expect(rows(turn)).toContain("desk:failed:judge:auth")
  expect(rows(turn)).toContain("writer:done::")
})
