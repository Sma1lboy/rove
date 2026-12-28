import { afterAll, beforeAll, expect, test } from "bun:test"
import type { AppModel } from "../src/model.ts"
import { registerCommands } from "../src/shell/commands.ts"
import { paletteRows } from "../src/shell/palette-view.tsx"
import { createStore } from "../src/store.ts"

const model = {
  tasks: createStore({ tasks: [], archived: [], gates: [], attention: [] }),
  remote: createStore([]),
  tabs: createStore({}),
  selection: createStore({ taskId: null, tabId: null }),
  installedMods: createStore(new Set<string>()),
} as unknown as AppModel

const prevDocument = Object.getOwnPropertyDescriptor(globalThis, "document")
let registered = true

beforeAll(() => {
  Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: { activeElement: null } })
})
afterAll(() => {
  registered = false
  if (prevDocument) Object.defineProperty(globalThis, "document", prevDocument)
  else Reflect.deleteProperty(globalThis, "document")
})

test("two commands with the same name are one row in the command search, the one for the open view first", () => {
  registerCommands(() =>
    registered
      ? [
          { id: "task.new.global", chords: ["n"], prefix: true, run: () => {} },
          { id: "chat.tab.new", chords: ["ctrl+t"], prefix: false, surface: "workspace", run: () => {} },
          { id: "settings.open", chords: [","], prefix: true, run: () => {} },
        ]
      : [],
  )
  const rows = paletteRows(model, "workspace")
  const names = rows.map((row) => row.name)
  expect(names.filter((name) => name === "New session")).toHaveLength(1)
  expect(rows.find((row) => row.name === "New session")?.command.id).toBe("chat.tab.new")
  expect(new Set(names).size).toBe(names.length)
})
