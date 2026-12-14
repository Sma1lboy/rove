import { expect, test } from "bun:test"
import { awaitsTerminal, sessionStarting } from "../src/opening-session.ts"
import { notePainted, whenPainted } from "../src/term-painted.ts"

const NOW = Date.parse("2026-12-13T10:00:00Z")
const ago = (ms: number): string => new Date(NOW - ms).toISOString()

test("a session this page started a moment ago, whose terminal has not drawn yet, is still opening", () => {
  sessionStarting("fresh")
  expect(awaitsTerminal({ id: "fresh", createdAt: ago(3_000) }, NOW)).toBe(true)
})

test("a new task this page did not start is not opening: with no tabs it offers to start one", () => {
  expect(awaitsTerminal({ id: "worktree-only", createdAt: ago(3_000) }, NOW)).toBe(false)
})

test("once its terminal has drawn the session is open, and it stays open", () => {
  const task = { id: "drawn", createdAt: ago(3_000) }
  sessionStarting(task.id)
  expect(awaitsTerminal(task, NOW)).toBe(true)
  notePainted(task.id)
  expect(awaitsTerminal(task, NOW)).toBe(false)
})

test("a session started more than a minute ago is not opening any more", () => {
  sessionStarting("old")
  sessionStarting("undated")
  expect(awaitsTerminal({ id: "old", createdAt: ago(10 * 60_000) }, NOW)).toBe(false)
  expect(awaitsTerminal({ id: "undated" }, NOW)).toBe(false)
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
