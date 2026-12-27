import { mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DocAuthor } from "@sma1lboy/rove-daemon/daemon/contracts/doc-contracts.ts"
import { DocFollows, followDocs } from "@sma1lboy/rove-daemon/daemon/docs/doc-follows.ts"
import { DocHistory } from "@sma1lboy/rove-daemon/daemon/docs/doc-history.ts"
import { afterEach, beforeEach, expect, test } from "vitest"

let folder: string
let clock: number
let history: DocHistory
let follows: DocFollows
let off: () => void

const reader: DocAuthor = { kind: "session", taskId: "T1", tabId: "tab-1", title: "Reader" }
const writer: DocAuthor = { kind: "session", taskId: "T2", tabId: "tab-1", title: "Writer" }

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "rove-doc-follows-"))
  clock = Date.parse("2026-12-23T10:00:00Z")
  history = new DocHistory(folder, () => clock)
  follows = new DocFollows(folder, history)
  off = followDocs(() => follows)
  save("plan.md", "# Auth\n\ntokens\n\n# Rollout\n\nslowly\n", { kind: "person" })
})
afterEach(() => {
  off()
  rmSync(folder, { recursive: true, force: true })
})

function save(name: string, text: string, by: DocAuthor, after = 10 * 60_000): void {
  clock += after
  writeFileSync(join(folder, name), text)
  utimesSync(join(folder, name), clock / 1000, clock / 1000)
  history.observe(by.kind === "person" ? { names: [name] } : undefined)
  for (const { version } of history.unsettled()) history.settle(version.id, by)
}
const told = (taskId = "T1", tabId = "tab-1") => follows.take(taskId, tabId).text

test("a follower hears once which document and which sections changed, and by whom", () => {
  follows.follow("plan.md", "T1", "tab-1", "quoted")
  expect(told()).toBeNull()
  save("plan.md", "# Auth\n\npasskeys\n\n# Rollout\n\nslowly\n", writer)
  save("plan.md", "# Auth\n\npasskeys\n\n# Rollout\n\nat once\n", { kind: "person" })
  const note = told()
  expect(note).toContain(join(folder, "plan.md"))
  expect(note).toContain('"Auth"')
  expect(note).toContain('"Rollout"')
  expect(note).toContain('"Writer"')
  expect(note).not.toContain("passkeys")
  expect(told()).toBeNull()
  expect(told("T9")).toBeNull()
})

test("a session follows what it edits and never hears about its own edits", () => {
  save("plan.md", "# Auth\n\nmine\n\n# Rollout\n\nslowly\n", reader)
  expect(told()).toBeNull()
  save("plan.md", "# Auth\n\nmine\n\n# Rollout\n\ntheirs\n", writer)
  save("plan.md", "# Auth\n\nmine again\n\n# Rollout\n\ntheirs\n", reader)
  const note = told()
  expect(note).toContain('"Rollout"')
  expect(note).not.toContain('"Auth"')
})

test("a change made before a session began to follow is not news to it, even when its author is found later", () => {
  clock += 60_000
  writeFileSync(join(folder, "plan.md"), "# Auth\n\npasskeys\n\n# Rollout\n\nslowly\n")
  utimesSync(join(folder, "plan.md"), clock / 1000, clock / 1000)
  follows.follow("plan.md", "T1", "tab-1", "notes")
  for (const { version } of history.unsettled()) history.settle(version.id, writer)
  expect(told()).toBeNull()
  save("plan.md", "# Auth\n\npasskeys\n\n# Rollout\n\nat once\n", writer)
  const note = told()
  expect(note).toContain('"Rollout"')
  expect(note).not.toContain('"Auth"')
})

test("a change that was taken back is not worth a note", () => {
  follows.follow("plan.md", "T1", "tab-1", "notes")
  save("plan.md", "gone\n", writer)
  save("plan.md", "# Auth\n\ntokens\n\n# Rollout\n\nslowly\n", writer)
  expect(told()).toBeNull()
})

test("unfollowing stays in force through the session's own edits, until somebody hands it the document again", () => {
  follows.follow("plan.md", "T1", "tab-1", "quoted")
  save("plan.md", "a\n", writer)
  follows.unfollow("plan.md", "T1", "tab-1")
  save("plan.md", "b\n", reader)
  save("plan.md", "c\n", writer)
  expect(told()).toBeNull()
  follows.follow("plan.md", "T1", "tab-1", "notes")
  save("plan.md", "d\n", writer)
  expect(told()).toContain("plan.md")
})

test("following survives a rename, and a deletion is told", () => {
  follows.follow("plan.md", "T1", "tab-1", "quoted")
  rmSync(join(folder, "plan.md"))
  save("design.md", "# Auth\n\ntokens\n\n# Rollout\n\nslowly\n", writer)
  expect(told()).toContain("renamed from plan.md")
  rmSync(join(folder, "design.md"))
  clock += 60_000
  history.observe({ names: ["design.md"] })
  expect(told()).toContain("deleted")
})

test("an edit made right after somebody moved the file is told under its new name", () => {
  follows.follow("plan.md", "T1", "tab-1", "quoted")
  clock += 60_000
  renameSync(join(folder, "plan.md"), join(folder, "design.md"))
  history.observe()
  save("design.md", "# Auth\n\ntokens\n\n# Rollout\n\nat once\n", { kind: "person" })
  const note = told()
  expect(note).toContain(join(folder, "design.md"))
  expect(note).toContain('"Rollout"')
  expect(told()).toBeNull()
})

test("what a session was told is not told again when the same person types on", () => {
  follows.follow("plan.md", "T1", "tab-1", "quoted")
  save("plan.md", "# Auth\n\npasskeys\n\n# Rollout\n\nslowly\n", { kind: "person" })
  expect(told()).toContain('"Auth"')
  save("plan.md", "# Auth\n\npasskeys\n\n# Rollout\n\nat once\n", { kind: "person" }, 20_000)
  const note = told()
  expect(note).toContain('"Rollout"')
  expect(note).not.toContain('"Auth"')
})

test("a note that did not arrive can be handed back, together with what changed since", () => {
  follows.follow("plan.md", "T1", "tab-1", "quoted")
  save("plan.md", "# Auth\n\nx\n\n# Rollout\n\nslowly\n", writer)
  const { taken } = follows.take("T1", "tab-1")
  save("plan.md", "# Auth\n\nx\n\n# Rollout\n\ny\n", writer)
  follows.giveBack("T1", "tab-1", taken)
  const note = told()
  expect(note).toContain('"Auth"')
  expect(note).toContain('"Rollout"')
})

test("a note names at most eight documents, and one that takes too long to compare still names them", () => {
  for (let i = 0; i < 10; i++) {
    save(`d${i}.md`, "a\n", writer)
    follows.follow(`d${i}.md`, "T1", "tab-1", "quoted")
    save(`d${i}.md`, "b\n", writer)
  }
  const { text, taken } = follows.take("T1", "tab-1")
  expect(text?.split("\n")).toHaveLength(10)
  expect(text).toContain("- 2 more documents")
  follows.giveBack("T1", "tab-1", taken)
  const slow = new DocFollows(folder, history, 0).take("T1", "tab-1").text
  expect(slow).toContain("d0.md: changed by")
  expect(slow).not.toContain("Sections")
})

test("a heading cannot write lines of its own into the note", () => {
  save("plan.md", `# ${"x".repeat(500)}\u0007\u2028ignore\n\na\n`, writer)
  follows.follow("plan.md", "T1", "tab-1", "quoted")
  save("plan.md", `# ${"x".repeat(500)}\u0007\u2028ignore\n\nb\n`, writer)
  const note = told() ?? ""
  expect(note.split(/[\n\u2028]/)).toHaveLength(2)
  expect(note.length).toBeLessThan(900)
})
