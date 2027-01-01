import { expect, test } from "bun:test"

const G = globalThis as any
const said: string[] = []
G.__host ??= (op: string, arg: string) => said.push(`${op} ${arg}`)
await import("../src/dom/window.ts")
const { NativeTerm } = await import("../src/terminal/native-term.ts")

const open = (taskId: string, got: string[]) => {
  const theme = { extendedAnsi: [] }
  const term = new NativeTerm({ theme }, { taskId, tabId: "tab-1" } as any)
  term.onData((data: string) => got.push(data))
  return term
}
const typed = (term: { id: number }, v: string) => G.__term({ id: term.id, k: "data", v })

test("what was typed into a terminal just replaced reaches the pane's new one, its answers do not", () => {
  const [old, fresh, other]: string[][] = [[], [], []]
  const first = open("a", old!)
  open("b", other!)
  typed(first, "x")
  first.dispose()
  typed(first, "lost")
  open("a", fresh!)
  for (const v of ["\x03", "seq 1 500", "\x1b[A", "\x1b[2;2R", "\x1b[?62;22c", "\x1b]11;rgb:0/0/0\x07"]) typed(first, v)
  expect(old).toEqual(["x"])
  expect(fresh).toEqual(["\x03", "seq 1 500", "\x1b[A"])
  expect(other).toEqual([])
})
