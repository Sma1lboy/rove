import { expect, test } from "bun:test"
import { applyPick, pickerItems, pickerTrigger, replyQuote } from "../src/transcript/chat-picker.ts"

const data = {
  commands: [
    { name: "compact", source: "builtin" as const },
    { name: "ship", source: "project" as const, description: "Ship it" },
    { name: "git:sync", source: "project" as const },
  ],
  files: ["src/app.ts", "src/rail/app-row.tsx", "docs/APP.md", "README.md", "packages/a/p/pie.ts"],
  sessions: [
    { id: "T-1", label: "Fix the app header" },
    { id: "T-2", label: "Bump deps" },
  ],
}

test("a slash opens the picker only as the first thing typed; an at-sign opens it after a space or at the start", () => {
  expect(pickerTrigger("/co", 3)).toEqual({ kind: "slash", query: "co", from: 0 })
  expect(pickerTrigger("/", 1)).toEqual({ kind: "slash", query: "", from: 0 })
  expect(pickerTrigger("see /co", 7)).toBeNull()
  expect(pickerTrigger("/compact now", 12)).toBeNull()
  expect(pickerTrigger("look at @src/a", 14)).toEqual({ kind: "at", query: "src/a", from: 8 })
  expect(pickerTrigger("@", 1)).toEqual({ kind: "at", query: "", from: 0 })
  expect(pickerTrigger("mail me@home", 12)).toBeNull()
  expect(pickerTrigger("look at @src/a and more", 14)).toEqual({ kind: "at", query: "src/a", from: 8 })
  expect(pickerTrigger("@src", -1)).toBeNull()
  expect(pickerTrigger("@src", 99)).toEqual({ kind: "at", query: "src", from: 0 })
})

test("commands match anywhere in the name, the ones that start with the query first", () => {
  const names = (query: string) => pickerItems({ kind: "slash", query, from: 0 }, data).map((item) => item.name)
  expect(names("")).toEqual(["/compact", "/ship", "/git:sync"])
  expect(names("s")).toEqual(["/ship", "/git:sync"])
  expect(names("zzz")).toEqual([])
  expect(pickerItems({ kind: "slash", query: "sh", from: 0 }, data)[0]).toEqual({
    key: "command:ship",
    group: "command",
    name: "/ship",
    note: "Ship it",
    insert: "/ship ",
  })
})

test("a command whose description has a word starting with the query is found after the name matches", () => {
  const commands = [
    { name: "pr-check", source: "project" as const, description: "Review the open pull request" },
    { name: "rev", source: "user" as const, description: "Bump the version" },
    { name: "lint", source: "builtin" as const, description: "Preview lint fixes" },
  ]
  const names = (query: string) =>
    pickerItems({ kind: "slash", query, from: 0 }, { commands, files: [], sessions: [] }).map((item) => item.name)
  expect(names("rev")).toEqual(["/rev", "/pr-check"])
  expect(names("PULL")).toEqual(["/pr-check"])
  expect(names("view")).toEqual([])
})

test("an at-sign lists files by how well the file name matches, then sessions", () => {
  const found = pickerItems({ kind: "at", query: "app", from: 0 }, data)
  expect(found.map((item) => item.key)).toEqual([
    "file:src/app.ts",
    "file:docs/APP.md",
    "file:src/rail/app-row.tsx",
    "file:packages/a/p/pie.ts",
    "session:T-1",
  ])
  expect(found[0]).toEqual({
    key: "file:src/app.ts",
    group: "file",
    name: "app.ts",
    note: "src",
    insert: "@src/app.ts ",
  })
  expect(found.at(-1)?.insert).toBe('session "Fix the app header" (T-1) ')
  expect(pickerItems({ kind: "at", query: "", from: 0 }, data)).toHaveLength(7)
})

test("a pick replaces what was typed since the trigger and leaves the rest of the draft alone", () => {
  const text = "look at @ap and more"
  const trigger = pickerTrigger(text, 11)
  if (!trigger) throw new Error("no trigger")
  expect(applyPick(text, 11, trigger, "@src/app.ts ")).toEqual({ text: "look at @src/app.ts and more", caret: 19 })
  expect(applyPick("/co", 3, { kind: "slash", query: "co", from: 0 }, "/compact ")).toEqual({
    text: "/compact ",
    caret: 9,
  })
})

test("a reply quotes each line and ends with a blank line to type under", () => {
  expect(replyQuote("\nfirst\n\nsecond  \n")).toBe("> first\n>\n> second\n\n")
  expect(replyQuote("  \n")).toBeNull()
})
