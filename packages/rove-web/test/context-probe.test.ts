import { afterEach, expect, test } from "bun:test"
import type { AppModel } from "../src/model.ts"
import { detailed, losesBreakdown, probedMeter } from "../src/transcript/context/context-percent.ts"
import type { ContextMeter } from "../src/transcript/context/context-view.tsx"

const bare: ContextMeter = {
  percent: 5,
  used: 10,
  window: 200,
  rows: [{ key: "used", tokens: 10, share: 5 }],
  approximate: true,
}
const full: ContextMeter = { ...bare, rows: [...bare.rows, { key: "messages", tokens: 10, share: 5 }] }
const at = { taskId: "t", tabId: "tab-1" }
const realDocument = globalThis.document
afterEach(() => void Object.assign(globalThis, { document: realDocument }))

function answering(replies: (n: number) => object) {
  let asked = 0
  const model = { client: { request: async () => replies(++asked) } } as unknown as AppModel
  return { model, asked: () => asked }
}

test("used and free space alone are not a breakdown", () => {
  expect(detailed({ ...bare, rows: [...bare.rows, { key: "free", tokens: 190 }] })).toBe(false)
  expect(detailed(full)).toBe(true)
  expect(detailed(null)).toBe(false)
})

test("asks again until the breakdown is in", async () => {
  const daemon = answering((n) => (n < 3 ? { meter: bare, probing: true } : { meter: full }))
  expect(await probedMeter(daemon.model, at, () => true, 0)).toEqual(full)
  expect(daemon.asked()).toBe(3)
})

test("a probe that never finishes is given up on, and its bare reading does not replace a kept breakdown", async () => {
  const daemon = answering(() => ({ meter: bare, probing: true }))
  const meter = await probedMeter(daemon.model, at, () => true, 0)
  expect(daemon.asked()).toBe(21)
  expect(losesBreakdown(meter, full)).toBe(true)
  expect(losesBreakdown(full, full)).toBe(false)
  expect(losesBreakdown(bare, bare)).toBe(false)
})

test("an estimated breakdown gives way to a newer total: its engine recomputes it on every read", () => {
  expect(losesBreakdown(bare, { ...full, estimated: true })).toBe(false)
  expect(losesBreakdown(null, { ...full, estimated: true })).toBe(true)
})

test("a bridge that does not know about background probes is asked once", async () => {
  const daemon = answering(() => ({ meter: full }))
  expect(await probedMeter(daemon.model, at, () => true, 0)).toEqual(full)
  expect(daemon.asked()).toBe(1)
})

test("a hidden page asks nothing until it shows again", async () => {
  const page = Object.assign(new EventTarget(), { hidden: true })
  Object.assign(globalThis, { document: page })
  const daemon = answering(() => ({ meter: full }))
  const read = probedMeter(daemon.model, at, () => true, 0)
  await Promise.resolve()
  page.dispatchEvent(new Event("visibilitychange"))
  await Promise.resolve()
  expect(daemon.asked()).toBe(0)
  page.hidden = false
  page.dispatchEvent(new Event("visibilitychange"))
  expect(await read).toEqual(full)
})
