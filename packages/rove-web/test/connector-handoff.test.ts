import { afterEach, beforeEach, expect, test } from "bun:test"
import { BridgeRequestError } from "../src/bridge.ts"
import {
  HandoffChanged,
  handConnector,
  handoffKind,
  landed,
  moveConnector,
  releaseCopy,
} from "../src/connectors/connector-handoff.tsx"
import { locale, t } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { dialog, toasts } from "../src/ui.ts"

test("a hand-over is told apart by who had the chat app and who gets it", () => {
  expect(handoffKind(null, "ledger")).toBe("give")
  expect(handoffKind(undefined, "ledger")).toBe("give")
  expect(handoffKind("scout", "ledger")).toBe("take")
  expect(handoffKind("scout", null)).toBe("release")
  expect(handoffKind("scout", "scout")).toBe("none")
  expect(handoffKind(null, null)).toBe("none")
})

test("the question names who loses the chat app", () => {
  for (const lang of ["en", "zh"] as const) {
    locale.set(lang)
    expect(releaseCopy({ name: "Lark", from: "Scout" }).body).toContain("Scout")
  }
  locale.set("en")
})

test("a hand-over counts as done only when the server says the chat app is where it was sent", () => {
  const rows = { connectors: [{ id: "lark", connected: true, botTaskId: "scout" }] }
  expect(landed(rows, "lark", "scout")).toBe(true)
  expect(landed(rows, "lark", "ledger")).toBe(false)
  expect(landed(rows, "lark", null)).toBe(false)
  expect(landed({ connectors: [{ id: "lark", connected: true }] }, "lark", null)).toBe(true)
})

const rowsWith = (bot?: string, name?: string) => ({
  connectors: [{ id: "lark", connected: true, ...(bot ? { botTaskId: bot, botName: name ?? bot } : {}) }],
})
const HAND = { id: "lark", name: "Lark", from: { id: "scout", name: "Scout" }, to: { id: "ledger", name: "Ledger" } }
function server(reads: (ReturnType<typeof rowsWith> | Error)[], update?: Error) {
  const calls: string[] = []
  const ask = async <T>(op: string): Promise<T> => {
    calls.push(op)
    if (op === "connectors.chatUpdate") {
      if (update) throw update
      return {} as T
    }
    const next = reads.shift()
    if (!next || next instanceof Error) throw next ?? new Error("no more reads")
    return next as T
  }
  return { ask, calls }
}

test("a window with an old picture does not overwrite a hand-over made elsewhere, and names who has it now", async () => {
  locale.set("en")
  const { ask, calls } = server([rowsWith("pilot", "Pilot")])
  const err = await moveConnector(ask, HAND).catch((e) => e)
  expect(err).toBeInstanceOf(HandoffChanged)
  expect(err.message).toContain("Pilot")
  expect(err.rows).toEqual(rowsWith("pilot", "Pilot"))
  expect(calls).toEqual(["connectors.chat"])
})

test("when the result cannot be read back it is reported as unknown, never as unchanged", async () => {
  locale.set("en")
  const lost = await moveConnector(server([rowsWith("scout"), new Error("socket closed")]).ask, HAND).catch((e) => e)
  expect(lost.message).toContain("couldn’t confirm")
  expect(lost.message).not.toContain("Nothing changed")
  const dropped = await moveConnector(server([rowsWith("scout")], new Error("socket closed")).ask, HAND).catch((e) => e)
  expect(dropped.message).toContain("couldn’t confirm")
  const cut = await moveConnector(
    server([rowsWith("scout")], new BridgeRequestError("NOT_CONNECTED", "connection lost")).ask,
    HAND,
  ).catch((e) => e)
  expect(cut.message).toContain("couldn’t confirm")
  const refused = await moveConnector(
    server([rowsWith("scout")], new BridgeRequestError("INTERNAL", "disk is read-only")).ask,
    HAND,
  ).catch((e) => e)
  expect(refused.message).toContain("Nothing changed: Lark still goes to Scout.")
})

test("a hand-over the server did not keep says where the chat app really goes", async () => {
  locale.set("en")
  const err = await moveConnector(server([rowsWith("scout"), rowsWith("scout", "Scout")]).ask, HAND).catch((e) => e)
  expect(err.message).toContain("Lark goes to Scout now.")
  expect(await moveConnector(server([rowsWith("scout"), rowsWith("ledger")]).ask, HAND)).toEqual(rowsWith("ledger"))
})

const page = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement }
const clear = () => {
  dialog.set(null)
  toasts.set([])
}
beforeEach(() => {
  Object.assign(globalThis, {
    window: { setTimeout: () => 0 },
    HTMLElement: class {},
    document: { activeElement: null, body: null },
  })
  clear()
})
afterEach(() => {
  clear()
  Object.assign(globalThis, page)
})

function live(refuse?: Error) {
  let bot: string | null = "scout"
  const moves: unknown[] = []
  const request = async (op: string, params: { botTaskId: string | null }) => {
    if (op !== "connectors.chatUpdate") return rowsWith(bot ?? undefined)
    if (refuse) throw refuse
    moves.push(params)
    bot = params.botTaskId
    return {}
  }
  return { model: { client: { request } } as unknown as AppModel, moves }
}

test("giving a chat app to another bot moves it at once, and Undo moves it back", async () => {
  const { model, moves } = live()
  await handConnector(model, { ...HAND, done() {} })
  expect(dialog.get()).toBeNull()
  expect(moves).toEqual([{ id: "lark", botTaskId: "ledger" }])
  expect(toasts.get().map((one) => one.text)).toEqual([
    t("settings.connectors.handMoved", { name: "Lark", from: "Scout", to: "Ledger" }),
  ])
  toasts.get()[0]?.action?.run()
  await Bun.sleep(0)
  expect(moves).toEqual([
    { id: "lark", botTaskId: "ledger" },
    { id: "lark", botTaskId: "scout" },
  ])
})

test("leaving a chat app with no bot still asks before anything is sent", () => {
  const { model, moves } = live()
  handConnector(model, { ...HAND, to: null, done() {} })
  expect(dialog.get()).not.toBeNull()
  expect(moves).toEqual([])
})

test("a move that fails says so, offers no Undo and rejects so the control goes back", async () => {
  const { model } = live(new BridgeRequestError("INTERNAL", "disk is read-only"))
  const err = await Promise.resolve(handConnector(model, { ...HAND, done() {} })).catch((e) => e)
  expect(err).toBeInstanceOf(Error)
  expect(toasts.get().map((one) => [one.tone, one.action])).toEqual([["error", undefined]])
})
