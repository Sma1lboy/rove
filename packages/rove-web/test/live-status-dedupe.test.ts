import { expect, test } from "bun:test"
import { runningToolInView } from "../src/transcript/transcript-follow.ts"

const box = (top: number, height: number) => ({ getBoundingClientRect: () => ({ top, bottom: top + height }) })

const thread = (rowTop: number) =>
  ({
    ...box(0, 800),
    querySelectorAll: (sel: string) =>
      sel === '[data-tp-part="tool"] [data-row-lead="running"]' ? [box(rowTop, 20)] : [],
  }) as unknown as HTMLElement

test("the running tool row on screen above the composer hides the status line", () => {
  expect(runningToolInView(thread(600), 700)).toBe(true)
})

test("scrolled up, the running row is below the composer's top and the status line stays", () => {
  expect(runningToolInView(thread(750), 700)).toBe(false)
  expect(runningToolInView(thread(-200), 700)).toBe(false)
})
