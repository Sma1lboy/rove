import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { claudeCutter } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/cut.ts"
import { parseJsonl as parseClaude } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history-parse.ts"
import { codexCutter } from "@sma1lboy/rove-core/engine/adapters/codex-local/cut.ts"
import { parseJsonl as parseCodex } from "@sma1lboy/rove-core/engine/adapters/codex-local/history-parse.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { afterEach, beforeEach, expect, test } from "vitest"

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rove-cut-"))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const jsonl = (records: readonly object[]) => records.map((r) => `${JSON.stringify(r)}\n`).join("")
const said = (messages: readonly Message[]) =>
  messages.flatMap((m) => m.blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])))
const refOf = (messages: readonly Message[], text: string) => messages.find((m) => said([m])[0] === text)?.ref ?? ""

const SID = "11111111-1111-4111-8111-111111111111"
const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString()

const claude = (uuid: string, parentUuid: string | null, role: "user" | "assistant", text: string, n: number) => ({
  type: role,
  uuid,
  parentUuid,
  sessionId: SID,
  timestamp: at(n),
  message: { role, content: role === "user" ? text : [{ type: "text", text }] },
})

test("Claude: the copy stops before the message, under its own id, and the original is untouched", async () => {
  const file = join(dir, `${SID}.jsonl`)
  const raw = jsonl([
    { type: "attachment", uuid: "h", parentUuid: null, sessionId: SID, attachment: { type: "hook_success" } },
    claude("u1", "h", "user", "first", 1),
    claude("a1", "u1", "assistant", `see ${SID}/tool-results/1.txt \u2028 “ok”`, 2),
    { type: "last-prompt", sessionId: SID },
    claude("u2", "a1", "user", "second", 3),
    claude("a2", "u2", "assistant", "done two", 4),
    claude("u2b", "a1", "user", "second, retyped after a native rewind", 5),
    claude("a2b", "u2b", "assistant", "done again", 6),
  ])
  writeFileSync(file, raw)
  const cutter = claudeCutter(async (id) => join(dir, `${id}.jsonl`))
  const messages = parseClaude(raw, SID)

  const point = await cutter.find(SID, refOf(messages, "second, retyped after a native rewind"))
  expect(point).toMatchObject({ prompt: "second, retyped after a native rewind", at: Date.parse(at(5)) })
  const id = await cutter.save(SID, point?.keep as Buffer)
  const copy = readFileSync(join(dir, `${id}.jsonl`), "utf8")
  expect(said(parseClaude(copy, id))).toEqual(["first", `see ${SID}/tool-results/1.txt \u2028 “ok”`])
  expect(copy).not.toContain(`"sessionId":"${SID}"`)
  expect(readFileSync(file, "utf8")).toBe(raw)

  const kept = async (after: string) => String((await cutter.find(SID, "u2b", after))?.keep)
  expect(said(parseClaude(await kept("u2"), SID)).slice(-2)).toEqual(["second", "done two"])
  expect(said(parseClaude(await kept("u1"), SID))).toHaveLength(2)

  expect((await cutter.find(SID, "u1"))?.keep).toBeNull()
  expect(await cutter.find(SID, "gone")).toBeNull()
})

test("Claude: an id of another length is refused, so no copy is ever written over its neighbours", async () => {
  const raw = jsonl([{ ...claude("u1", null, "user", "first", 1), sessionId: "short" }])
  writeFileSync(join(dir, "short.jsonl"), raw)
  const cutter = claudeCutter(async (id) => join(dir, `${id}.jsonl`))
  await expect(cutter.save("short", Buffer.from(raw))).rejects.toThrow(/not one Rove can copy/)
  expect(readdirSync(dir)).toEqual(["short.jsonl"])
})

test("a copy for another folder names that folder everywhere except inside what the engine signed", async () => {
  const file = join(dir, `${SID}.jsonl`)
  const thought = { type: "thinking", thinking: "look in /wt/old/a.ts", signature: "s1g" }
  const call = { type: "tool_use", input: { signature: "f(x)", file: "/wt/old/a.ts" } }
  const sealed = { type: "reasoning", summary: ["/wt/old/a.ts"], encrypted_content: "/wt/old" }
  writeFileSync(
    file,
    jsonl([
      {
        ...claude("a1", null, "assistant", "", 1),
        cwd: "/wt/old",
        message: { role: "assistant", content: [thought, call] },
      },
      { type: "compacted", payload: { history: [{ type: "message", text: "in /wt/old/sub, not /wt/older" }, sealed] } },
      { type: "backups", files: { "/wt/old/a.ts": 1 } },
    ]),
  )
  const cutter = claudeCutter(async (id) => join(dir, `${id}.jsonl`))
  const folder = { cwd: "/wt/new", from: ["/wt/old"], to: "/wt/new" }
  mkdirSync(join(dir, "p"))
  const inner = claudeCutter(async () => join(dir, "p", `${SID}.jsonl`))
  writeFileSync(join(dir, "p", `${SID}.jsonl`), "")
  const id = await inner.save(SID, (await cutter.whole(SID)) as Buffer, folder)
  const copy = readFileSync(join(dir, "-wt-new", `${id}.jsonl`), "utf8")
    .trim()
    .split("\n")
  expect(copy.map((line) => JSON.parse(line))).toMatchObject([
    { cwd: "/wt/new", message: { content: [thought, { input: { signature: "f(x)", file: "/wt/new/a.ts" } }] } },
    { payload: { history: [{ text: "in /wt/new/sub, not /wt/older" }, sealed] } },
    { files: { "/wt/new/a.ts": 1 } },
  ])
})

test("Codex: the copy holds whole turns only, and a message sent into a running turn has no place to cut", async () => {
  const event = (turn_id: string, type: string) => ({ timestamp: at(1), type: "event_msg", payload: { type, turn_id } })
  const user = (turn_id: string, id: string, text: string) => ({
    timestamp: at(2),
    type: "response_item",
    payload: {
      type: "message",
      id,
      role: "user",
      content: [{ type: "input_text", text }],
      internal_chat_message_metadata_passthrough: { turn_id },
    },
  })
  const reply = (text: string) => ({
    timestamp: at(3),
    type: "response_item",
    payload: { type: "message", role: "assistant", content: [{ type: "output_text", text }] },
  })
  const day = join(dir, "2026", "01", "01")
  mkdirSync(day, { recursive: true })
  const name = (id: string) => readdirSync(day).find((f) => f.endsWith(`${id}.jsonl`)) ?? ""
  const raw = jsonl([
    { timestamp: at(0), type: "session_meta", payload: { id: SID, session_id: SID, cwd: "/w", timestamp: at(0) } },
    event("t1", "task_started"),
    user("t1", "m1", "first"),
    reply("ok one"),
    event("t1", "task_complete"),
    event("t2", "task_started"),
    user("t2", "m2", "second"),
    user("t2", "m3", "and also"),
    reply("ok two"),
  ])
  writeFileSync(join(day, `rollout-2026-01-01T00-00-00-${SID}.jsonl`), raw)
  const cutter = codexCutter(async (id) => join(day, name(id)))
  const messages = parseCodex(raw, SID)

  const point = await cutter.find(SID, refOf(messages, "second"))
  expect(point?.prompt).toBe("second")
  const id = await cutter.save(SID, point?.keep as Buffer)
  const copy = readFileSync(join(day, name(id)), "utf8")
  expect(said(parseCodex(copy, id))).toEqual(["first", "ok one"])
  expect(JSON.parse(copy.split("\n")[0] ?? "").payload).toMatchObject({ id, session_id: id, cwd: "/w" })
  expect(readFileSync(join(day, name(SID)), "utf8")).toBe(raw)

  expect((await cutter.find(SID, refOf(messages, "first")))?.keep).toBeNull()
  expect(await cutter.find(SID, refOf(messages, "and also"))).toBeNull()
})
