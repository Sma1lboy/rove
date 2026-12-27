import { expect, test } from "bun:test"
import { keepSame, load } from "../src/sessions/preview-load.ts"

const code = (text: string) => load({ kind: "code", text }, "a.ts", false)

test("a file read again with the same text keeps its rows, and any change takes the new ones", () => {
  const was = code("one\ntwo")
  expect(keepSame(was, code("one\ntwo"))).toBe(was)
  for (const text of ["one\nTWO", "one", "one\ntwo\nthree"]) {
    const now = code(text)
    expect(keepSame(was, now)).toBe(now)
  }
  const gone = load({ kind: "binary" }, "a.ts", false)
  expect(keepSame(was, gone)).toBe(gone)
  expect(keepSame(null, was)).toBe(was)
})
