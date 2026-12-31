import { expect, test } from "bun:test"
import { failedTurn, modelFailure } from "../src/transcript/failed-turn.ts"
import { unsettled, unwritten } from "../src/transcript/headless-live.ts"
import type { Entry } from "../src/transcript/transcript-data.ts"

const entry = (index: number, role: Entry["role"], text: string, tools: Entry["tools"] = []): Entry => ({
  index,
  role,
  at: "",
  text,
  tools,
})
const tool = (callId: string) =>
  ({ callId, name: "Bash", summary: "ls", input: {} }) as unknown as Entry["tools"][number]
const MODEL = "There's an issue with the selected model (nope). It may not exist or you may not have access to it."

test("a failed turn knows the message that got no answer and why", () => {
  const turn = failedTurn(MODEL, [
    entry(0, "user", "an older question"),
    entry(1, "assistant", "an older answer"),
    entry(2, "user", "What is the capital of France?"),
    entry(3, "system", MODEL),
  ])
  expect(turn).toEqual({ kind: "model", sent: "What is the capital of France?", ran: 0 })
  expect(modelFailure(MODEL)).toEqual({ model: "nope" })
  expect(modelFailure('Model "nope" is not available on Claude')).toEqual({ model: "nope" })
  expect(modelFailure("The model `nope` does not exist or you do not have access to it.")).toEqual({ model: "nope" })
  expect(modelFailure("model_not_found")).toEqual({ model: "" })
  expect(modelFailure("Connection error.")).toBeNull()
  expect(failedTurn("Connection error.", []).kind).toBe("other")
})

test("a failed turn that already ran steps says how many, and a hidden wake is not offered back", () => {
  const ran = failedTurn("Connection error.", [
    entry(0, "user", "Tidy the notes folder"),
    entry(1, "assistant", "", [tool("a"), tool("b")]),
  ])
  expect(ran).toEqual({ kind: "other", sent: "Tidy the notes folder", ran: 2 })
  expect(failedTurn(MODEL, [entry(0, "user", "an older question"), entry(1, "user", "[wake] say hello")]).sent).toBe("")
})

test("an error the engine also printed is not shown again as something the bot said", () => {
  const live = {
    pid: 1,
    engine: "claude",
    working: false,
    compacting: false,
    mode: null,
    modes: [],
    text: "",
    settled: MODEL,
    tool: null,
    ask: null,
    model: null,
    error: MODEL,
  } as Parameters<typeof unsettled>[0]
  expect(unsettled(live, [entry(0, "system", MODEL)])).toBe("")
  expect(unsettled({ ...live, error: null }, [])).toBe(MODEL)
})

test("a reply still being written leaves in the frame its saved copy arrives, and only then", () => {
  const live = { working: true, settled: "", text: "Here is the\nplan: fir" }
  const asked = entry(4, "user", "plan?")
  const saved = entry(5, "assistant", "Here is the plan: first, second.")
  expect(unwritten(live, [asked])).toBe(live.text)
  expect(unwritten(live, [asked, saved])).toBe("")
  const again = [{ ...saved, at: "2026-12-29T10:00:05Z" }, entry(6, "user", "again")]
  const since = Date.parse("2026-12-29T10:00:40.300Z")
  expect(unwritten({ ...live, text: saved.text }, again, since)).toBe(saved.text)
  const sameSecond = [asked, { ...saved, at: "2026-12-29T10:00:40Z" }]
  expect(unwritten(live, sameSecond, since)).toBe("")
  const next = { working: true, settled: saved.text, text: "Here is" }
  expect(unwritten(next, [asked, saved])).toBe("Here is")
  expect(unwritten(next, [asked, saved, entry(6, "assistant", "Here is more.")])).toBe("")
  expect(unwritten(next, [asked, entry(5, "assistant", `${saved.text}\n\nHere is more.`)])).toBe("")
  expect(unwritten({ working: true, settled: "", text: "[qui" }, [asked])).toBe("")
})

test("an answer that already stands above a newer message is never drawn again below it", () => {
  const at = (second: string) => `2026-12-29T10:0${second}Z`
  const answer = { ...entry(5, "assistant", "Found it:\n\n- the button ships with the game."), at: at("1:00") }
  const chat = [answer, { ...entry(6, "user", "never mind that one"), at: at("1:35") }]
  const live = { working: true, settled: "", text: answer.text } as Parameters<typeof unsettled>[0]
  expect(unwritten(live, chat, Date.parse(at("0:50")))).toBe("")
  expect(unwritten({ ...live, text: `${answer.text}\n[quiet]` }, chat, Date.parse(at("0:50")))).toBe("")
  const settled = { ...live, text: "", settled: "Words the record spells another way." }
  expect(unsettled({ ...settled, settledAt: Date.parse(at("1:01")) }, chat)).toBe("")
  expect(unsettled({ ...settled, settledAt: Date.parse(at("1:36")) }, chat)).toBe(settled.settled)
})
