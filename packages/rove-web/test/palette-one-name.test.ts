import { expect, test } from "bun:test"
import type { AppModel } from "../src/model.ts"
import { registerCommands } from "../src/shell/commands.ts"
import { paletteRows } from "../src/shell/palette-view.tsx"

test("two commands with the same name are one row in the command search, the one for the open view first", () => {
  registerCommands(() => [
    { id: "task.new.global", chords: ["n"], prefix: true, run: () => {} },
    { id: "chat.tab.new", chords: ["ctrl+t"], prefix: false, surface: "workspace", run: () => {} },
    { id: "settings.open", chords: [","], prefix: true, run: () => {} },
  ])
  const rows = paletteRows({} as AppModel, "workspace")
  const names = rows.map((row) => row.name)
  expect(names.filter((name) => name === "New session")).toHaveLength(1)
  expect(rows.find((row) => row.name === "New session")?.command.id).toBe("chat.tab.new")
  expect(new Set(names).size).toBe(names.length)
})
