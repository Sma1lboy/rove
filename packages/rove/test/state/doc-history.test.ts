import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DocAuthor } from "@sma1lboy/rove-daemon/daemon/contracts/doc-contracts.ts"
import { type AuthorDeps, authorsOf } from "@sma1lboy/rove-daemon/daemon/docs/doc-authors.ts"
import { AUTHOR_TRIES, type DocChange, DocHistory, onDocChange } from "@sma1lboy/rove-daemon/daemon/docs/doc-history.ts"
import { ProjectDocs } from "@sma1lboy/rove-daemon/daemon/docs/project-docs.ts"
import { readTextFile } from "@sma1lboy/rove-daemon/text-file.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

let folder: string
let clock: number
let history: DocHistory
const file = (name: string) => join(folder, name)

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "rove-doc-history-"))
  clock = Date.parse("2026-12-23T10:00:00Z")
  history = new DocHistory(folder, () => clock)
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

function put(name: string, text: string): void {
  writeFileSync(file(name), text)
  utimesSync(file(name), clock / 1000, clock / 1000)
}
function edit(name: string, text: string, after = 10 * 60_000): void {
  clock += after
  put(name, text)
}
const byPerson = (...names: string[]) => history.observe({ names })
const giveUp = () => {
  for (let i = 0; i < AUTHOR_TRIES; i++)
    for (const c of history.unsettled()) history.settle(c.version.id, { kind: "unknown" })
}
const told = (name: string) => history.versions(name).versions.map((v) => `${v.action} ${v.by.kind}`)
const codeOf = (run: () => unknown): string => {
  try {
    run()
  } catch (err) {
    return (err as Error).name
  }
  return "no error"
}

describe("DocHistory", () => {
  test("keeps what a person saved and what appeared on disk, newest first", () => {
    put("plan.md", "one\n")
    byPerson("plan.md")
    edit("plan.md", "two\n")
    history.observe()
    giveUp()
    history.observe()
    expect(told("plan.md")).toEqual(["edited unknown", "created person"])
    const [now, was] = history.versions("plan.md").versions
    expect(history.text("plan.md", was?.id as number).text).toBe("one\n")
    expect(history.changes("plan.md")).toMatchObject({
      from: was?.id,
      to: now?.id,
      sections: [{ kind: "changed", before: { text: "one" }, after: { text: "two" } }],
      patch: expect.stringContaining("-one\n+two"),
    })
    const reopened = new DocHistory(folder, () => clock)
    reopened.observe()
    expect(reopened.versions("plan.md")).toEqual(history.versions("plan.md"))
  })

  test("a person's change does not swallow one an agent made just before it", () => {
    put("a.md", "one")
    byPerson("a.md")
    edit("a.md", "agent's")
    history.observe()
    edit("a.md", "agent's and mine")
    edit("b.md", "someone else's", 0)
    byPerson("a.md")
    giveUp()
    expect(told("a.md")).toEqual(["edited person", "edited unknown", "created person"])
    expect(told("b.md")).toEqual(["created unknown"])
  })

  test("restoring is a version of its own that can be taken back, and never covers a newer text", () => {
    put("a.md", "one")
    byPerson("a.md")
    edit("a.md", "two")
    byPerson("a.md")
    const [two, one] = history.versions("a.md").versions
    edit("a.md", "three")
    expect(history.restore("a.md", one?.id as number, two?.rev ?? null)).toMatchObject({ conflict: { text: "three" } })
    expect(readFileSync(file("a.md"), "utf8")).toBe("three")
    const three = history.versions("a.md").versions[0]
    clock += 1000
    history.restore("a.md", one?.id as number, three?.rev ?? null)
    expect(readFileSync(file("a.md"), "utf8")).toBe("one")
    const restored = history.versions("a.md").versions[0]
    expect(restored).toMatchObject({ action: "restored", from: one?.id, by: { kind: "person" } })
    history.restore("a.md", three?.id as number, restored?.rev ?? null)
    expect(readFileSync(file("a.md"), "utf8")).toBe("three")
  })

  test.each([
    ["binary", Buffer.from([1, 0, 2, 255])],
    ["not UTF-8", Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a])],
    ["over 4 MB", Buffer.alloc(4 * 1024 * 1024 + 1, "x")],
  ])("a file history could not keep (%s) is in the trash after a restore, byte for byte", (_what, bytes) => {
    put("a.md", "one")
    byPerson("a.md")
    clock += 600_000
    writeFileSync(file("a.md"), bytes)
    const id = history.versions("a.md").versions[0]?.id as number
    const base = readTextFile(folder, "a.md")?.rev as string
    expect(history.restore("a.md", id, "stale")).toHaveProperty("conflict")
    expect(readFileSync(file("a.md")).equals(bytes)).toBe(true)
    expect(existsSync(file(".trash")) ? readdirSync(file(".trash")) : []).toEqual([])

    const wrote = history.restore("a.md", id, base)
    expect(readFileSync(file("a.md"), "utf8")).toBe("one")
    expect(wrote.replaced).toBeNull()
    const kept = readdirSync(file(".trash"))
    expect(kept).toEqual([expect.stringMatching(/ a\.md$/)])
    expect(wrote.trash).toBe(join(folder, ".trash", kept[0] as string))
    expect(readFileSync(wrote.trash as string).equals(bytes)).toBe(true)
  })

  test("a restore over text that history kept puts nothing in the trash", () => {
    put("a.md", "one")
    byPerson("a.md")
    const [one] = history.versions("a.md").versions
    edit("a.md", "two")
    byPerson("a.md")
    const [two] = history.versions("a.md").versions
    expect(history.restore("a.md", one?.id as number, two?.rev ?? null)).toMatchObject({ replaced: two?.id })
    expect(existsSync(file(".trash"))).toBe(false)
  })

  test("history survives a rename and a removal, by Rove or by anyone's own tools", () => {
    put("a.md", "one")
    byPerson("a.md")
    clock += 60_000
    renameSync(file("a.md"), file("b.md"))
    history.observe()
    edit("b.md", "two")
    renameSync(file("b.md"), file("c.md"))
    history.observe()
    giveUp()
    expect(told("c.md")).toEqual(["renamed unknown", "renamed unknown", "created person"])
    expect(codeOf(() => history.versions("a.md"))).toBe("DOC_NOT_FOUND")
    expect(history.list()).toMatchObject([{ name: "c.md", was: ["a.md", "b.md"] }])
    clock += 60_000
    rmSync(file("c.md"))
    byPerson("c.md")
    expect(history.list()).toMatchObject([{ name: "c.md", deleted: true }])
    const [removal, last] = history.versions("c.md").versions
    expect(codeOf(() => history.restore("c.md", removal?.id as number, null))).toBe("DOC_VERSION_GONE")
    history.restore("c.md", last?.id as number, null)
    expect(readFileSync(file("c.md"), "utf8")).toBe("two")
    expect(told("c.md").slice(0, 2)).toEqual(["restored person", "deleted person"])
  })

  test("a removed document is not restored over a new one of the same name in another history", () => {
    put("a.md", "old")
    byPerson("a.md")
    const old = history.versions("a.md").versions[0]
    clock += 1000
    rmSync(file("a.md"))
    byPerson("a.md")
    put("b.md", "other")
    byPerson("b.md")
    clock += 1000
    renameSync(file("b.md"), file("a.md"))
    byPerson("a.md")
    expect(codeOf(() => history.restore("a.md", old?.id as number, null))).toBe("DOC_EXISTS")
    expect(readFileSync(file("a.md"), "utf8")).toBe("other")
  })

  test("one author's saves within a minute become one version, and an old id still answers", () => {
    put("a.md", "0")
    byPerson("a.md")
    const first = history.versions("a.md").versions[0]?.id as number
    const ids: number[] = []
    for (let i = 1; i <= 20; i++) {
      edit("a.md", `${i}`, 20_000)
      byPerson("a.md")
      ids.push(history.versions("a.md").versions[0]?.id as number)
    }
    const kept = history.versions("a.md").versions
    expect(kept.length).toBeGreaterThan(2)
    expect(kept.length).toBeLessThan(5)
    expect(history.changes("a.md", ids[0])).toMatchObject({
      from: first,
      sections: [{ before: { text: "0" }, after: { text: "20" } }],
    })
    expect(readdirSync(join(folder, ".history")).filter((name) => name.endsWith(".md"))).toHaveLength(kept.length)
  })

  test("old versions go once there are too many, never the last text of a document", () => {
    history = new DocHistory(folder, () => clock, { perDoc: 4, total: 6, bytes: 40, gone: 1 })
    for (let i = 0; i < 9; i++) {
      edit("a.md", `text ${i}`)
      byPerson("a.md")
      edit("b.md", `other ${i}`)
      byPerson("b.md")
    }
    const kept = ["a.md", "b.md"].flatMap((name) => history.versions(name).versions)
    expect(kept.length).toBeLessThanOrEqual(6)
    expect(kept.reduce((sum, v) => sum + v.size, 0)).toBeLessThanOrEqual(40)
    expect(readdirSync(join(folder, ".history"))).toHaveLength(kept.length + 1)
    expect(history.text("a.md", history.versions("a.md").versions[0]?.id as number).text).toBe("text 8")
    for (const name of ["a.md", "b.md"]) {
      clock += 1000
      rmSync(file(name))
      byPerson(name)
    }
    expect(history.list().map((doc) => doc.name)).toEqual(["b.md"])
    expect(history.versions("b.md").versions.some((v) => v.rev !== null)).toBe(true)
  })

  test("a half-written file waits for the next look, and does not read as a removal", () => {
    put("a.md", "one")
    byPerson("a.md")
    clock += 60_000
    put("a.md", "tw")
    history.observe(undefined, { waitForWriters: true })
    expect(told("a.md")).toEqual(["created person"])
    renameSync(file("a.md"), file("b.md"))
    history.observe(undefined, { waitForWriters: true })
    expect(history.list()).toMatchObject([{ name: "a.md", deleted: false }])
  })

  test("a file whose text cannot be kept still shows as changed, and says so when asked for it", () => {
    put("a.md", "one")
    byPerson("a.md")
    clock += 60_000
    writeFileSync(file("a.md"), Buffer.from([0x63, 0xe9, 0x0a]))
    byPerson("a.md")
    const [bad] = history.versions("a.md").versions
    expect(bad).toMatchObject({ unsaved: true })
    expect(codeOf(() => history.text("a.md", bad?.id as number))).toBe("DOC_VERSION_GONE")
  })

  test("an unreadable index is set aside, and a linked history folder is refused", () => {
    put("a.md", "one")
    byPerson("a.md")
    writeFileSync(join(folder, ".history/index.json"), "{ not json")
    const again = new DocHistory(folder, () => clock)
    again.observe()
    expect(again.list()).toHaveLength(1)
    expect(readdirSync(join(folder, ".history")).some((name) => name.startsWith("index.broken-"))).toBe(true)

    const other = join(folder, "linked")
    const outside = join(folder, "outside")
    mkdirSync(other)
    mkdirSync(outside)
    symlinkSync(outside, join(other, ".history"))
    writeFileSync(join(other, "a.md"), "x")
    expect(codeOf(() => new DocHistory(other).observe())).toBe("DOC_UNSAFE")
    expect(readdirSync(outside)).toEqual([])
    expect(existsSync(join(other, "a.md"))).toBe(true)
  })

  test("tells listeners about a change once, when its author is known", () => {
    const heard: DocChange[] = []
    const stop = onDocChange((change) => heard.push(change))
    put("a.md", "one")
    byPerson("a.md")
    edit("a.md", "two")
    history.observe()
    expect(heard).toHaveLength(1)
    const [open] = history.unsettled()
    history.settle(open?.version.id as number, { kind: "session", taskId: "t1", title: "Plan it" })
    history.observe()
    stop()
    expect(heard).toHaveLength(2)
    expect(heard[1]).toMatchObject({ name: "a.md", from: heard[0]?.to, by: { taskId: "t1" }, action: "edited" })
  })
})

describe("what the history must not lose", () => {
  test("two writers nobody can name keep a version each", () => {
    put("a.md", "one")
    byPerson("a.md")
    edit("a.md", "first stranger's", 60_000)
    history.observe()
    giveUp()
    edit("a.md", "second stranger's", 30_000)
    history.observe()
    giveUp()
    expect(history.versions("a.md").versions.map((v) => history.text("a.md", v.id).text)).toEqual([
      "second stranger's",
      "first stranger's",
      "one",
    ])
  })

  test("a file that cannot be read stops neither the others nor a save", () => {
    put("a.md", "one")
    put("locked.md", "secret")
    byPerson("a.md")
    clock += 60_000
    put("locked.md", "secret 2")
    chmodSync(file("locked.md"), 0)
    edit("a.md", "two")
    byPerson("a.md")
    chmodSync(file("locked.md"), 0o600)
    expect(told("a.md")).toEqual(["edited person", "created person"])
    expect(history.versions("locked.md").deleted).toBe(false)
  })

  test("a file that keeps growing past the limit takes one place, not everyone's", () => {
    put("a.md", "one")
    byPerson("a.md")
    for (let i = 0; i < 5; i++) {
      edit("a.md", "x".repeat(4 * 1024 * 1024 + 1 + i))
      history.observe()
    }
    expect(history.versions("a.md").versions.map((v) => v.unsaved === true)).toEqual([true, false])
  })

  test("a file dated in the future is recorded like any other", () => {
    put("a.md", "one")
    byPerson("a.md")
    writeFileSync(file("a.md"), "two")
    utimesSync(file("a.md"), clock / 1000 + 86_400, clock / 1000 + 86_400)
    history.observe(undefined, { waitForWriters: true })
    expect(history.versions("a.md").versions).toHaveLength(2)
  })

  test("the version that lasted longest outlives a burst", () => {
    history = new DocHistory(folder, () => clock, { perDoc: 3, total: 100, bytes: 1e9, gone: 5 })
    put("a.md", "lasted an hour")
    byPerson("a.md")
    for (let i = 0; i < 6; i++) {
      edit("a.md", `burst ${i}`, i === 0 ? 3_600_000 : 61_000)
      byPerson("a.md")
    }
    const kept = history.versions("a.md").versions
    expect(kept).toHaveLength(3)
    expect(history.text("a.md", kept[2]?.id as number).text).toBe("lasted an hour")
  })

  test("a linked folder has no history to read or restore", () => {
    put("a.md", "one")
    byPerson("a.md")
    const link = `${folder}-link`
    symlinkSync(folder, link)
    try {
      const linked = new DocHistory(link)
      expect(codeOf(() => linked.versions("a.md"))).toBe("DOC_UNSAFE")
      expect(codeOf(() => linked.restore("a.md", 1, null))).toBe("DOC_UNSAFE")
    } finally {
      rmSync(link)
    }
  })

  test("a name spelled with separate accents is the same document", () => {
    put("re\u0301sume\u0301.md", "one")
    byPerson("r\u00e9sum\u00e9.md")
    expect(told("r\u00e9sum\u00e9.md")).toEqual(["created person"])
  })

  test("of two deleted documents with one name, the restored one gets its own history back", () => {
    put("a.md", "older")
    byPerson("a.md")
    rmSync(file("a.md"))
    byPerson("a.md")
    edit("b.md", "newer")
    byPerson("b.md")
    renameSync(file("b.md"), file("a.md"))
    byPerson("a.md")
    rmSync(file("a.md"))
    byPerson("a.md")
    const [newer, older] = history.list()
    expect([newer?.deleted, older?.deleted]).toEqual([true, true])
    history.restore("a.md", older?.text as number, null)
    expect(told("a.md")).toEqual(["restored person", "deleted person", "created person"])
  })

  test("files that were there long before are listed, and no session is searched for them", () => {
    put("old.md", "one")
    clock += 3_600_000
    history.observe()
    expect(told("old.md")).toEqual(["created unknown"])
    expect(history.unsettled()).toEqual([])
  })
})

describe("who changed a document", () => {
  const project = { repo: "/work/app" }
  const task = (id: string) => ({ id, title: `Task ${id}`, vendor: "claude", worktreePath: "/work/app", ...project })
  const authored = async (
    calls: Record<string, unknown[]>,
    change: (path: string) => void = (path) => writeFileSync(path, "# Plan\n\nShip on Friday.\n"),
  ): Promise<DocAuthor> => {
    const docs = new ProjectDocs(folder)
    docs.create(project, "plan.md", "# Plan\n\nShip on Monday.\n")
    const dir = docs.folder(project)
    const here = new DocHistory(dir)
    here.observe({ names: ["plan.md"] })
    change(join(dir, "plan.md"))
    here.observe()
    const deps = {
      homeDir: folder,
      orch: { listTasks: () => Object.keys(calls).map(task) },
      tabsOf: (id: string) => ({
        nextOrdinal: 2,
        tabs: [{ id: "tab-1", ordinal: 1, kind: "engine", sessionId: `s-${id}` }],
      }),
      liveSessions: () => [],
      runtime: {
        toolCallsNaming: async (_vendor: string, session: string) =>
          (calls[session.slice(2)] ?? []).map((input) => ({
            at: input === before ? Date.now() - 60_000 : Date.now(),
            input: JSON.parse(JSON.stringify(input).replaceAll("$DIR", dir)),
          })),
      },
    } as unknown as AuthorDeps
    return (await authorsOf(dir, here.unsettled(), deps))[0] as DocAuthor
  }
  const edited = { file_path: "$DIR/plan.md", old_string: "Monday", new_string: "Friday" }
  const read = { file_path: "$DIR/plan.md" }
  const before = { file_path: "$DIR/plan.md", content: "# Plan\n\nShip on Monday.\n" }
  const t1 = { kind: "session", taskId: "t1", tabId: "tab-1", title: "Task t1" }

  test("is the session whose tool call carried the new text", async () => {
    expect(await authored({ t1: [edited], t2: [read] })).toEqual(t1)
  })

  test("also when the call is a patch or a shell command", async () => {
    const patch = { input: "*** Update File: $DIR/plan.md\n-Ship on Monday.\n+Ship on Friday.\n" }
    rmSync(folder, { recursive: true })
    mkdirSync(folder)
    expect(await authored({ t1: [patch] })).toEqual(t1)
    rmSync(folder, { recursive: true })
    mkdirSync(folder)
    const shell = { cmd: 'apply("$DIR/plan.md", "# Plan\\n\\nShip on Friday.\\n")' }
    expect(await authored({ t1: [shell] })).toEqual(t1)
  })

  test("is unknown when no call explains it, or two do", async () => {
    const search = { pattern: "Friday", path: "$DIR/plan.md" }
    const elsewhere = { file_path: "/work/app/plan.md", old_string: "Monday", new_string: "Friday" }
    expect(await authored({ t1: [read, search], t2: [elsewhere] })).toEqual({ kind: "unknown" })
    rmSync(folder, { recursive: true })
    mkdirSync(folder)
    expect(await authored({ t1: [edited], t2: [edited] })).toEqual({ kind: "unknown" })
  })

  test("a line appended from the shell names the session, looking for that line does not", async () => {
    const more = (path: string) => writeFileSync(path, "# Plan\n\nShip on Monday.\nBo owns the login fix.\n")
    const append = { command: "echo 'Bo owns the login fix.' >> $DIR/plan.md" }
    const look = { command: "grep 'Bo owns the login fix.' $DIR/plan.md" }
    expect(await authored({ t1: [append], t2: [look] }, more)).toEqual(t1)
  })

  test("whoever wrote a line earlier is not blamed when somebody else removes it", async () => {
    const cut = (path: string) => writeFileSync(path, "# Plan\n")
    expect(await authored({ t1: [before] }, cut)).toEqual({ kind: "unknown" })
  })

  test("commands that only read prove nothing, whatever words they share", async () => {
    const more = (path: string) => writeFileSync(path, "# Plan\n\nShip on Monday.\nBo owns the login fix, bash.\n")
    const calls = [
      { command: "grep 'Bo owns the login fix, bash.' $DIR/plan.md 2>/dev/null" },
      { command: ["bash", "-lc", "cat $DIR/plan.md"] },
      { command: "echo 'Bo owns the login fix, bash.' > /tmp/other.txt; cat $DIR/plan.md" },
    ]
    expect(await authored({ t1: calls }, more)).toEqual({ kind: "unknown" })
  })

  test("an edit that talks about removing is not a removal", async () => {
    const talk = { file_path: "$DIR/plan.md", old_string: "x", new_string: "Remove the login step from plan.md" }
    expect(await authored({ t1: [talk] }, (path) => rmSync(path))).toEqual({ kind: "unknown" })
  })

  test("a removal needs a call that removes it", async () => {
    const gone = (path: string) => rmSync(path)
    expect(await authored({ t1: [{ command: "rm '$DIR/plan.md'" }], t2: [read] }, gone)).toEqual(t1)
  })
})
