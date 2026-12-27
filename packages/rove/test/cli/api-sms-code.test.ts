import { chmodSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { selfDeps } from "@sma1lboy/rove-api/cli/api/bot-group/group-self.ts"
import { smsDeps } from "@sma1lboy/rove-api/cli/api/bot-group/verbs-sms-code.ts"
import { codeIn } from "@sma1lboy/rove-core/bots/home/sms-code.ts"
import { createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { getPersistedBool } from "@sma1lboy/rove-core/state/store.ts"
import { openSqlite } from "@sma1lboy/rove-daemon/sqlite.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const real = { self: selfDeps.self, ...smsDeps }
const before = process.env.ROVE_HOME_DIR
let home = ""
let gate: Record<string, unknown> | undefined
const client = {
  request: async (op: string) => (op === "gate.list" ? { gates: gate ? [gate] : [] } : {}),
} as unknown as DaemonRpc
const run = (...args: string[]) => invokeVerb("sms-code", args, { client }) as Promise<Record<string, unknown>>
const code = (...args: string[]) => run("--since", new Date().toISOString(), "--wait", "1", ...args)
const answered = (option: string, over: Record<string, unknown> = {}) => ({
  id: "g-1",
  taskId: "T-scout",
  answer: { option, by: "web", at: new Date().toISOString(), ...over },
})

const blob = (text: string): Buffer => {
  const body = Buffer.from(text)
  const size = body.length < 0x80 ? [body.length] : [0x81, body.length & 0xff, body.length >> 8]
  return Buffer.concat([
    Buffer.from("\x04\x0bstreamtyped\x81NSAttributedString\x00NSString\x01\x94\x84\x01", "latin1"),
    Buffer.from([0x2b, ...size]),
    body,
    Buffer.from([0x86, 0x84]),
  ])
}

async function message(sender: string, text: string, opts: { blob?: boolean; at?: number; mine?: boolean } = {}) {
  const db = await openSqlite(smsDeps.path())
  db.exec(`CREATE TABLE IF NOT EXISTS handle (id TEXT);
    CREATE TABLE IF NOT EXISTS message (text TEXT, attributedBody BLOB, date INTEGER, handle_id INTEGER, is_from_me INTEGER)`)
  db.prepare("INSERT INTO handle (id) VALUES (?)").run(sender)
  const [{ id }] = db.prepare("SELECT MAX(ROWID) AS id FROM handle").all() as [{ id: number }]
  const seconds = Math.floor((opts.at ?? Date.now()) / 1000) - 978_307_200
  db.prepare(
    `INSERT INTO message (text, attributedBody, date, handle_id, is_from_me) VALUES (?, ?, ${seconds}000000000, ?, ?)`,
  ).run(opts.blob ? null : text, opts.blob ? blob(text) : null, id, opts.mine ? 1 : 0)
  db.close()
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-sms-"))
  process.env.ROVE_HOME_DIR = home
  createBot({ id: "scout", name: "Scout", soul: "I am Scout." })
  updateBot("scout", { taskId: "T-scout" })
  selfDeps.self = async () => ({ taskId: "T-scout", tabId: "tab-1" })
  smsDeps.path = () => join(home, "chat.db")
  smsDeps.platform = "darwin"
  gate = undefined
})
afterEach(() => {
  selfDeps.self = real.self
  Object.assign(smsDeps, { path: real.path, platform: real.platform })
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

describe("sms-code", () => {
  it("says before anything is sent why a code could not be read", async () => {
    expect(await run()).toMatchObject({ ready: false, reason: "no-messages" })
    smsDeps.platform = "linux"
    expect(await run()).toMatchObject({ ready: false, reason: "unsupported" })
    smsDeps.platform = "darwin"
    await message("+1", "hello", { at: Date.now() - 60 * 86_400_000 })
    expect(await run()).toMatchObject({ ready: true, allowed: false, stale: true })
    await message("+1", "hello again")
    expect(await run()).not.toHaveProperty("stale")
    chmodSync(smsDeps.path(), 0)
    expect(await run()).toMatchObject({ ready: false, reason: "no-permission" })
    await expect(code("--gate", "g-1")).rejects.toMatchObject({ code: "SMS_UNREADABLE" })
  })

  it("gives nothing until the owner allowed it in Rove, and remembers only Always", async () => {
    await message("Daytona", "Your Daytona code is 482913")
    const refused = { code: "SMS_NEEDS_OWNER_OK" }
    await expect(code()).rejects.toMatchObject(refused)
    for (const bad of [
      answered("self"),
      answered("always", { by: "cli" }),
      { ...answered("always"), taskId: "T-other" },
      answered("once", { at: new Date(Date.now() - 11 * 60_000).toISOString() }),
    ]) {
      gate = bad
      await expect(code("--gate", "g-1")).rejects.toMatchObject(refused)
    }
    gate = answered("once")
    expect(await code("--gate", "g-1")).toMatchObject({ code: "482913", sender: "Daytona" })
    await expect(code()).rejects.toMatchObject(refused)
    gate = answered("always")
    await code("--gate", "g-1")
    expect(getPersistedBool("bots.smsCodes", false)).toBe(true)
    expect(await code()).toMatchObject({ code: "482913" })
  })

  it("takes only the code that came after the request, and returns nothing else of any message", async () => {
    gate = answered("always")
    await message("Bank", "Your code is 111111", { at: Date.now() - 5 * 60_000 })
    await message("Mum", "dinner at 1900, bring 2000 yuan")
    await message("me", "the code is 222222", { mine: true })
    await expect(code("--gate", "g-1")).rejects.toMatchObject({ code: "SMS_NO_CODE" })
    await expect(run("--since", new Date(Date.now() - 11 * 60_000).toISOString())).rejects.toMatchObject({
      code: "BAD_FLAG",
    })
    await message("10690000", `【某云】验证码 739205，${"请勿泄露".repeat(20)}`, { blob: true })
    const got = await code()
    expect(got).toEqual({ code: "739205", sender: "10690000", at: expect.any(String) })
    await message("+44", "Use 555666 as your Other verification code")
    expect(await code("--from", "某云")).toMatchObject({ code: "739205" })
  })

  it("answers only a bot's private chat", async () => {
    selfDeps.self = async () => ({ taskId: "T-coding", tabId: "tab-1" })
    await expect(run()).rejects.toMatchObject({ code: "NOT_A_BOT" })
  })
})

it.each([
  ["Your verification code is 123-456.", "123456"],
  ["G-729104 is your Google verification code.", "729104"],
  ["验证码：8842，5分钟内有效，客服 400-820-8820", "8842"],
  ["829144 (code) expires 12:30, order 20261226", "829144"],
  ["Your sign-in code\n\n@example.com #A1B2C3", "A1B2C3"],
  ["Your parcel 77341290 arrives 10:30", null],
  ["Pay $1200 for postcode search", null],
])("finds the code in %j", (text, want) => {
  expect(codeIn(text)).toBe(want)
})
