import { afterAll, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { BotPanel } from "../src/bot-panel.tsx"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"

const before = globalThis.sessionStorage
afterAll(() => void Object.assign(globalThis, { sessionStorage: before }))

test("each panel read has its own cache slot, and a wrong-shaped one does not crash the panel", () => {
  const keys: string[] = []
  Object.assign(globalThis, {
    sessionStorage: {
      getItem: (key: string) => {
        keys.push(key)
        return key.includes("bots.files") ? '{"on":true}' : null
      },
    },
  })
  const model = { tasks: createStore(null) } as unknown as AppModel
  const task = { id: "T1", label: "bot", repo: "/r" } as TaskRow
  expect(() => renderToStaticMarkup(<BotPanel model={model} task={task} />)).not.toThrow()
  expect(keys.length).toBeGreaterThan(1)
  expect(new Set(keys).size).toBe(keys.length)
})
