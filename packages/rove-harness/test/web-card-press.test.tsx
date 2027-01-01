// @vitest-environment jsdom
import { cardName } from "@sma1lboy/rove-core/engine/screen/question-card.ts"
import type { ScreenMenu } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { type BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { CardGone, useCardPress } from "rove-web/src/transcript/live/card-press.ts"
import { afterEach, expect, test } from "vitest"

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const container = document.body.appendChild(document.createElement("div"))
let root: ReturnType<typeof createRoot> | undefined
afterEach(async () => void (await act(async () => root?.unmount())))

const CARD: ScreenMenu = {
  title: "Which pets?",
  body: [],
  options: [
    { label: "Cat", keys: "\r" },
    { label: "Dog", keys: "\x1b[B\r" },
  ],
}

const NEXT: ScreenMenu = { ...CARD, title: "Delete them?" }
const name = cardName(CARD)

type Args = { id?: string; keys?: string; option?: number; data?: string }

async function show(answer: (op: string, args: Args) => unknown) {
  const asked: [string, Args][] = []
  const client = {
    request: async (op: string, { stream: _s, protocol: _p, ...args }: Args & { stream: string; protocol: string }) => {
      asked.push([op, args])
      return answer(op, args)
    },
  } as unknown as BridgeClient
  let press: (keys: string) => Promise<void> = async () => {}
  const Card = ({ menu }: { menu: ScreenMenu | null }) => {
    press = useCardPress({ client, stream: "t::tab-1", protocol: "claude", menu })
    return null
  }
  root = createRoot(container)
  const draw = (menu: ScreenMenu | null) => act(async () => root?.render(<Card menu={menu} />))
  await draw(CARD)
  return { asked, draw, press: (keys: string) => press(keys) }
}
const pressed = (asked: [string, Args][]) => asked.filter(([, args]) => (args.keys ?? args.data) !== undefined)

test("every press names the card it was made on, and quick ones follow on from each other", async () => {
  let n = 1
  const { asked, press } = await show((_op, { keys }) => (keys === undefined ? { id: "q-1", name } : { pressed: true, id: `q-${++n}`, name }))
  await act(async () => void (await Promise.all([press("\x1b[B\r"), press("\r"), press("\x1b")])))
  expect(pressed(asked)).toEqual([
    ["term.card", { id: "q-1", keys: "\x1b[B\r", option: 1 }],
    ["term.card", { id: "q-2", keys: "\r", option: 0 }],
    ["term.card", { id: "q-3", keys: "\x1b" }],
  ])
})

test("a press on a card that is gone types nothing and says so to the card", async () => {
  const { asked, draw, press } = await show((_op, { keys }) => (keys === undefined ? { id: "q-1", name } : { pressed: false, id: null }))
  await act(async () => void (await expect(press("\r")).rejects.toBeInstanceOf(CardGone)))
  expect(asked.map(([op]) => op)).not.toContain("term.input")
  await draw(null)
  const before = pressed(asked).length
  await expect(press("\r")).rejects.toBeInstanceOf(CardGone)
  expect(pressed(asked)).toHaveLength(before)
})

test("a press on a card still drawn never lands on the next question, whose card then takes presses at once", async () => {
  const next = { id: "q-2", name: cardName(NEXT) }
  let there = { id: "q-1", name }
  const { asked, draw, press } = await show((_op, { keys }) => {
    if (keys !== undefined) there = next
    return { pressed: true, ...there }
  })
  await act(async () => {
    const first = press("\x1b[B\r")
    await expect(press("\r")).rejects.toBeInstanceOf(CardGone)
    await first
  })
  await act(async () => void (await expect(press("\r")).rejects.toBeInstanceOf(CardGone)))
  expect(pressed(asked).map(([, { id }]) => id)).toEqual(["q-1"])
  await draw(NEXT)
  await act(async () => void (await press("\r")))
  expect(pressed(asked).map(([, { id }]) => id)).toEqual(["q-1", "q-2"])
})

test("a card read while the page still draws the one before it takes no press", async () => {
  const { asked, press } = await show(() => ({ id: "q-2", name: cardName(NEXT) }))
  await act(async () => void (await expect(press("\r")).rejects.toBeInstanceOf(CardGone)))
  expect(pressed(asked)).toEqual([])
})

test("a bridge from before this still takes the keys", async () => {
  const { asked, press } = await show((op) => {
    if (op === "term.card") throw new BridgeRequestError("UNKNOWN_OP", "unknown op")
    return {}
  })
  await act(async () => press("\r"))
  expect(pressed(asked)).toEqual([["term.input", { data: "\r" }]])
})
