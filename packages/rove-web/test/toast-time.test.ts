import { afterEach, expect, test } from "bun:test"
import { setToastDriver, toast, toasts } from "../src/ui.ts"

afterEach(() => {
  setToastDriver(null)
  toasts.set([])
})

test("a notice stands as long as it asked for, also when it came before the part that draws it", () => {
  const drawn: [string, number][] = []
  const undo = { label: "Undo", run() {} }
  const say = (when: string) => {
    toast(`${when} plain`)
    toast(`${when} undo`, "info", undo)
    toast(`${when} back`, "info", undo, 20_000)
  }
  say("before")
  setToastDriver({ push: (item, ms) => void drawn.push([item.text, ms]), dismiss() {} })
  say("after")
  const times = (when: string) => [
    [`${when} plain`, 4000],
    [`${when} undo`, 8000],
    [`${when} back`, 20_000],
  ]
  expect(drawn as unknown[]).toEqual([...times("before"), ...times("after")])
})
