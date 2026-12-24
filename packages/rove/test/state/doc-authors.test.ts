import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type AuthorDeps, authorsOf } from "@sma1lboy/rove-daemon/daemon/docs/doc-authors.ts"
import { DocHistory } from "@sma1lboy/rove-daemon/daemon/docs/doc-history.ts"
import { ProjectDocs } from "@sma1lboy/rove-daemon/daemon/docs/project-docs.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"

const START = Date.parse("2026-12-20T10:00:00Z")
const project = { repo: "/work/app" }
const MONDAY = "# Plan\n\nShip on Monday.\n"
const WITH_OWNER = `${MONDAY}\nBo owns the login fix.\n`
const FRIDAY = WITH_OWNER.replace("Monday", "Friday")

interface Call {
  readonly asked: number
  readonly done?: number
  readonly failed?: boolean
}

let home: string
let dir: string
let clock: number
let history: DocHistory

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-doc-authors-"))
  vi.stubEnv("CLAUDE_CONFIG_DIR", join(home, "claude"))
  mkdirSync(join(home, "claude", "projects", "-work-app"), { recursive: true })
  const docs = new ProjectDocs(home)
  docs.create(project, "plan.md", MONDAY)
  dir = docs.folder(project)
  clock = START
  history = new DocHistory(dir, () => clock)
  save(0, MONDAY)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

function save(second: number, text: string): void {
  clock = START + second * 1000
  writeFileSync(join(dir, "plan.md"), text)
  utimesSync(join(dir, "plan.md"), clock / 1000, clock / 1000)
  history.observe()
}

function said(session: string, calls: readonly Call[]): void {
  const record = (role: string, second: number, block: object) =>
    JSON.stringify({
      type: role,
      sessionId: session,
      timestamp: new Date(START + second * 1000).toISOString(),
      message: { role, content: [block] },
    })
  const command = `sed -i '' 's/Ship on Monday./Ship on Friday./' ${join(dir, "plan.md")}`
  const lines = calls.flatMap(({ asked, done, failed }, i) => {
    const id = `toolu_${session}_${i}`
    const call = record("assistant", asked, { type: "tool_use", id, name: "Bash", input: { command } })
    if (done === undefined) return [call]
    return [call, record("user", done, { type: "tool_result", tool_use_id: id, content: "ok", is_error: !!failed })]
  })
  writeFileSync(join(home, "claude", "projects", "-work-app", `${session}.jsonl`), `${lines.join("\n")}\n`)
}

async function lastAuthor(...sessions: string[]): Promise<string> {
  const deps = {
    homeDir: home,
    orch: {
      listTasks: () =>
        sessions.map((id) => ({ id, title: id, vendor: "claude", worktreePath: "/work/app", ...project })),
    },
    tabsOf: (id: string) => ({ nextOrdinal: 2, tabs: [{ id: "tab-1", ordinal: 1, kind: "engine", sessionId: id }] }),
    liveSessions: () => [],
    runtime: daemonRuntime,
  } as unknown as AuthorDeps
  const by = (await authorsOf(dir, history.unsettled(), deps)).at(-1)
  return by?.kind === "session" ? by.taskId : String(by?.kind)
}

describe("a tool call that waited for approval while the document was saved again", () => {
  beforeEach(() => {
    save(30, WITH_OWNER)
    save(60, FRIDAY)
  })

  test("is the author of what it wrote in the end", async () => {
    said("waited", [{ asked: 10, done: 61 }])
    expect(await lastAuthor("waited")).toBe("waited")
  })

  test("is not passed over for another session that asked for the same edit later", async () => {
    said("waited", [{ asked: 10, done: 61 }])
    said("other", [{ asked: 40, done: 45, failed: true }])
    expect(await lastAuthor("waited", "other")).toBe("unknown")
  })

  test("leaves the author unknown while nobody can tell how it ended", async () => {
    said("waited", [{ asked: 10 }])
    said("other", [{ asked: 40, done: 45, failed: true }])
    expect(await lastAuthor("waited")).toBe("unknown")
    expect(await lastAuthor("other")).toBe("unknown")
    expect(await lastAuthor("waited", "other")).toBe("unknown")
  })

  test("is not the author when it was turned down, or had ended before the change", async () => {
    said("waited", [{ asked: 10, done: 61, failed: true }])
    expect(await lastAuthor("waited")).toBe("unknown")
    said("waited", [{ asked: 10, done: 45 }])
    expect(await lastAuthor("waited")).toBe("unknown")
  })
})

test("a session is not blamed when somebody else brings its earlier edit back", async () => {
  save(10, MONDAY.replace("Monday", "Friday"))
  said("first", [{ asked: 9, done: 11 }])
  save(30, MONDAY)
  save(60, MONDAY.replace("Monday", "Friday"))
  expect(await lastAuthor("first")).toBe("unknown")
  said("second", [{ asked: 59, done: 61 }])
  expect(await lastAuthor("first", "second")).toBe("second")
})
