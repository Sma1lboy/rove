import { quickTaskBindings } from "@/tui-react/component/quick-task-bindings"
import type { KeyEvent } from "@opentui/core"
import { describe, expect, test } from "vitest"

function handlers() {
  const calls: string[] = []
  return {
    calls,
    h: {
      cycleField: (d: 1 | -1) => calls.push(`field${d}`),
      stepAttempts: (d: 1 | -1) => calls.push(`attempts${d}`),
      stepEngine: (d: 1 | -1) => calls.push(`engine${d}`),
      stepEffort: (d: 1 | -1) => calls.push(`effort${d}`),
      moveModel: (d: 1 | -1) => calls.push(`model${d}`),
      commit: () => calls.push("commit"),
      pasteAttachment: () => calls.push("paste"),
      removeLastAttachment: () => calls.push("remove"),
    },
  }
}

const KEY = {} as KeyEvent

const keysOn = (field: Parameters<typeof quickTaskBindings>[0]) =>
  quickTaskBindings(field, handlers().h).map((b) => b.key)

const press = (field: Parameters<typeof quickTaskBindings>[0], ...keys: string[]) => {
  const { calls, h } = handlers()
  const bindings = quickTaskBindings(field, h)
  keys.map((key) => bindings.find((b) => b.key === key)?.cmd(KEY))
  return calls
}

describe("quickTaskBindings registration gating", () => {
  test.each(["prompt", "model", "branch"] as const)("text field %s registers neither arrows nor enter", (field) => {
    expect(keysOn(field).filter((key) => ["return", "left", "right", "h", "l"].includes(key))).toEqual([])
  })

  test.each(["attempts", "engine", "effort"] as const)(
    "chip row %s registers them, and steps its own value",
    (field) => {
      expect(keysOn(field)).toEqual(expect.arrayContaining(["left", "right", "h", "l", "return"]))
      expect(press(field, "left", "right")).toEqual([`${field}-1`, `${field}1`])
    },
  )

  test("up and down walk the model list only while the model field has focus", () => {
    expect(press("model", "up", "down")).toEqual(["model-1", "model1"])
    expect(keysOn("effort")).not.toEqual(expect.arrayContaining(["up"]))
  })

  test("h / l are the arrow twins on a chip row", () => {
    expect(press("attempts", "h", "l")).toEqual(["attempts-1", "attempts1"])
  })

  test.each(["prompt", "attempts", "engine", "branch"] as const)("field-independent chords stay on %s", (field) => {
    expect(keysOn(field)).toEqual(expect.arrayContaining(["tab", "shift+tab", "ctrl+e", "ctrl+v", "ctrl+x"]))
  })
})
