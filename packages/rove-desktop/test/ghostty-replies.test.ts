import { expect, test } from "bun:test"
import { withoutHostAnswered } from "../src/ghostty/ghostty-replies"

test("the native terminal does not answer the queries the PTY host already answered", () => {
  expect(withoutHostAnswered("\x1b[?62;22c")).toBe("")
  expect(withoutHostAnswered("\x1b[?2026;2$y")).toBe("")
  expect(withoutHostAnswered("\x1b]11;rgb:1414/1414/1313\x07")).toBe("")
  expect(withoutHostAnswered("\x1b]10;rgb:eaea/e7e7/dfdf\x1b\\")).toBe("")
})

test("typed bytes and the replies only the terminal can give still reach the PTY", () => {
  expect(withoutHostAnswered("ls\r")).toBe("ls\r")
  expect(withoutHostAnswered("\x1b[27;2;13~")).toBe("\x1b[27;2;13~")
  expect(withoutHostAnswered("\x1b[12;40R")).toBe("\x1b[12;40R")
})
