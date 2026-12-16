import { describe, expect, test } from "bun:test"
import { mentionAction } from "../../src/tui-react/workspace/hooks/use-editor-handles"

describe("mentionAction", () => {
  test("pastes the `@<path>` mention through the engine paste handle", () => {
    const pasted: string[] = []
    const ref = {
      current: (text: string) => {
        pasted.push(text)
        return true
      },
    }
    mentionAction(ref, () => {
      throw new Error("a delivered paste must not report a refusal")
    })("src/a.ts")
    expect(pasted).toEqual(["@src/a.ts"])
  })

  test("reports a refusal when no paste handle has been handed up yet", () => {
    let refused = 0
    const ref: { current: ((text: string) => boolean) | null } = { current: null }
    mentionAction(ref, () => {
      refused += 1
    })("src/a.ts")
    expect(refused).toBe(1)
  })
})
