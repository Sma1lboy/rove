import { afterAll, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { BotPanel } from "../src/bots/bot-panel.tsx"
import { locale } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"

const before = globalThis.localStorage
afterAll(() => void Object.assign(globalThis, { localStorage: before }))

const meter = {
  percent: 8.7,
  used: 17_400,
  window: 200_000,
  rows: [
    { key: "system_prompt", tokens: 6_000, share: 3 },
    { key: "messages", tokens: 11_400, share: 5.7 },
  ],
  approximate: false,
}

function firstPaint(stored: string | null, id = "T1"): string {
  Object.assign(globalThis, { localStorage: { getItem: () => stored, setItem: () => {}, removeItem: () => {} } })
  locale.set("en")
  const client = { conn: createStore({ state: "connecting", hello: null, failures: 0 }) }
  const model = { tasks: createStore(null), client } as unknown as AppModel
  return renderToStaticMarkup(<BotPanel model={model} task={{ id, label: "bot", repo: "/r" } as TaskRow} />)
}

test("after a refresh the context section paints at once: last reading dimmed, else a placeholder", () => {
  const kept = firstPaint(JSON.stringify([{ at: "T1/tab-1", meter }]))
  expect(kept).toContain("8.7% used")
  expect(kept).toContain('aria-busy="true"')
  const cold = firstPaint(null)
  expect(cold).toContain("Context")
  expect(cold).toContain('aria-label="Reading context…"')
})

test("routines wait as placeholder bars, and say they are empty only after a reply", () => {
  const cold = firstPaint(null)
  expect(cold).toContain("data-pending")
  expect(cold).not.toContain("No routine wakes this bot yet")
  const at = 'bots.routines {"taskId":"T2"}'
  const kept = firstPaint(JSON.stringify([{ at, value: { automations: [] } }]), "T2")
  expect(kept).toContain("No routine wakes this bot yet")
})
