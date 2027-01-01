import { expect, test } from "bun:test"
import { awaitsTerminal, sessionStarting } from "../src/new-session/opening-session.ts"
import { notePainted, whenPainted } from "../src/terminal/term-painted.ts"

const NOW = Date.parse("2026-12-13T10:00:00Z")

test("a session this page started a moment ago, whose terminal has not drawn yet, is still opening", () => {
  sessionStarting("fresh", NOW - 3_000)
  expect(awaitsTerminal("fresh", NOW)).toBe(true)
})

test("a task this page did not start is not opening: with no tabs it offers to start one", () => {
  expect(awaitsTerminal("worktree-only", NOW)).toBe(false)
})

test("once its terminal has drawn the session is open, and it stays open", () => {
  sessionStarting("drawn", NOW - 3_000)
  expect(awaitsTerminal("drawn", NOW)).toBe(true)
  notePainted("drawn")
  expect(awaitsTerminal("drawn", NOW)).toBe(false)
})

test("the minute is counted from when this page started the session, whatever the host's clock says", () => {
  sessionStarting("slow", NOW - 59_000)
  sessionStarting("old", NOW - 61_000)
  expect(awaitsTerminal("slow", NOW)).toBe(true)
  expect(awaitsTerminal("old", NOW)).toBe(false)
})

test("everything waiting on a session's first draw hears about it, and a late listener hears at once", () => {
  const heard: string[] = []
  whenPainted("shared", () => heard.push("placeholder"))
  whenPainted("shared", () => heard.push("wave"))
  const off = whenPainted("shared", () => heard.push("left"))
  off()
  notePainted("shared")
  expect(heard).toEqual(["placeholder", "wave"])
  whenPainted("shared", () => heard.push("late"))
  expect(heard).toEqual(["placeholder", "wave", "late"])
})
