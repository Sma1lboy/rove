import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { kvStatePath } from "@sma1lboy/rove-core/env.ts"
import {
  type DiffComment,
  buildDiffReview,
  commentAtRow,
  commentRange,
  computeReviewPaint,
  diffCommentsKey,
  formatDiffComment,
  formatDiffComments,
  unifiedDiffRows,
  unsentComments,
} from "@sma1lboy/rove-core/worktree/diff-comments.ts"
import { afterEach, beforeEach, describe, expect, it, test } from "vitest"
import { createKvCore } from "../../src/tui-react/context/kv-core"

function comment(over: Partial<DiffComment>): DiffComment {
  return { id: "c1", filePath: "a.ts", line: 1, body: "note", createdAt: 1, ...over }
}

describe("formatDiffComment", () => {
  it("renders File / Line / quoted comment", () => {
    expect(formatDiffComment(comment({ filePath: "src/a.ts", line: 12, body: "rename this" }))).toBe(
      'File: src/a.ts\nLine: 12\nUser comment: "rename this"',
    )
  })

  it("renders a range as Lines: start-end", () => {
    expect(formatDiffComment(comment({ line: 14, startLine: 12 }))).toContain("Lines: 12-14")
  })

  it("treats startLine === line as a single line", () => {
    expect(formatDiffComment(comment({ line: 5, startLine: 5 }))).toContain("Line: 5")
  })

  it("escapes backslashes, quotes, and newlines (orca contract)", () => {
    const out = formatDiffComment(comment({ body: 'a\\b "quoted"\r\nnext' }))
    expect(out).toContain('User comment: "a\\\\b \\"quoted\\"\\r\\nnext"')
  })

  it("joins multiple comments with a blank line", () => {
    const out = formatDiffComments([comment({ line: 1 }), comment({ line: 2 })])
    expect(out.split("\n\n")).toHaveLength(2)
  })

  it("quotes the code the note covers, in a fence the code cannot close", () => {
    const out = formatDiffComment(comment({ line: 3, code: "-old\n+const s = ```x```" }))
    expect(out).toBe(
      ["File: a.ts", "Line: 3", "Code:", "````diff", "-old", "+const s = ```x```", "````", 'User comment: "note"'].join(
        "\n",
      ),
    )
  })
})

const SAMPLE_DIFF = [
  "diff --git a/a.ts b/a.ts",
  "index 1111111..2222222 100644",
  "--- a/a.ts",
  "+++ b/a.ts",
  "@@ -1,3 +1,4 @@",
  " const a = 1",
  "-const b = 2",
  "+const b = 3",
  "+const c = 4",
  " const d = 5",
  "@@ -10,2 +11,2 @@",
  " x",
  "-y",
  "+z",
  "\\ No newline at end of file",
  "",
].join("\n")

describe("unifiedDiffRows", () => {
  it("mirrors opentui's unified row order with display line numbers", () => {
    expect(unifiedDiffRows(SAMPLE_DIFF).map(({ kind, line }) => ({ kind, line }))).toEqual([
      { kind: "ctx", line: 1 },
      { kind: "del", line: 2 },
      { kind: "add", line: 2 },
      { kind: "add", line: 3 },
      { kind: "ctx", line: 4 },
      { kind: "ctx", line: 11 },
      { kind: "del", line: 11 },
      { kind: "add", line: 12 },
    ])
  })

  it("returns no rows for non-diff text", () => {
    expect(unifiedDiffRows("just some file contents\nno hunks here")).toEqual([])
  })
})

describe("commentRange", () => {
  const rows = unifiedDiffRows(SAMPLE_DIFF)

  it("is a single line without an anchor", () => {
    expect(commentRange(rows, 3, null)).toEqual({ line: 3, code: "+const c = 4" })
  })

  it("spans anchor..cursor in either direction", () => {
    expect(commentRange(rows, 4, 2)).toEqual({
      line: 4,
      startLine: 2,
      code: "+const b = 3\n+const c = 4\n const d = 5",
    })
    expect(commentRange(rows, 2, 4)).toEqual({
      line: 4,
      startLine: 2,
      code: "+const b = 3\n+const c = 4\n const d = 5",
    })
  })

  it("collapses a non-monotonic range to the cursor line", () => {
    expect(commentRange(rows, 2, 1)).toEqual({ line: 2, code: "+const b = 3" })
  })

  it("returns null when the cursor is out of range", () => {
    expect(commentRange(rows, 99, null)).toBeNull()
  })
})

describe("computeReviewPaint", () => {
  const rows = unifiedDiffRows(SAMPLE_DIFF)

  it("marks the cursor row", () => {
    const paint = computeReviewPaint(rows, 0, null, [], "a.ts")
    expect(paint.get(0)).toBe("cursor")
    expect(paint.size).toBe(1)
  })

  it("marks the anchor..cursor range with the cursor winning", () => {
    const paint = computeReviewPaint(rows, 3, 1, [], "a.ts")
    expect(paint.get(1)).toBe("range")
    expect(paint.get(2)).toBe("range")
    expect(paint.get(3)).toBe("cursor")
  })

  it("marks rows covered by UNSENT comments on this file only", () => {
    const comments = [
      comment({ line: 3, startLine: 2 }),
      comment({ id: "c2", line: 4, sentAt: 99 }),
      comment({ id: "c3", filePath: "other.ts", line: 1 }),
    ]
    const paint = computeReviewPaint(rows, 0, null, comments, "a.ts")
    expect(paint.get(1)).toBe("note")
    expect(paint.get(2)).toBe("note")
    expect(paint.get(3)).toBe("note")
    expect(paint.get(4)).toBeUndefined()
    expect(paint.get(0)).toBe("cursor")
  })
})

describe("a note on one side of the diff", () => {
  const rows = unifiedDiffRows(SAMPLE_DIFF)
  const noteOn = (row: number) => {
    const range = commentRange(rows, row, null)
    if (!range) throw new Error("no such row")
    return comment(range)
  }

  it("tints and drops from its own row, not the row with the same number on the other side", () => {
    const added = noteOn(2)
    expect(computeReviewPaint(rows, 0, null, [added], "a.ts").get(1)).toBeUndefined()
    expect(computeReviewPaint(rows, 0, null, [added], "a.ts").get(2)).toBe("note")
    expect(commentAtRow(rows, 1, [added], "a.ts")).toBeUndefined()

    const deleted = noteOn(1)
    expect(computeReviewPaint(rows, 0, null, [deleted], "a.ts").get(1)).toBe("note")
    expect(computeReviewPaint(rows, 0, null, [deleted], "a.ts").get(2)).toBeUndefined()
    expect(commentAtRow(rows, 2, [deleted], "a.ts")).toBeUndefined()
  })
})

describe("sent bookkeeping", () => {
  it("unsentComments keeps only the notes without a send time", () => {
    const list = [comment({ id: "a" }), comment({ id: "b", sentAt: 5 })]
    expect(unsentComments(list).map((c) => c.id)).toEqual(["a"])
  })
})

describe("commentAtRow", () => {
  const rows = unifiedDiffRows(["@@ -1,2 +1,3 @@", " a", "+b", "+c"].join("\n"))
  const notes: DiffComment[] = [
    { id: "n1", filePath: "a.ts", line: 3, startLine: 2, body: "range", createdAt: 1 },
    { id: "n2", filePath: "b.ts", line: 2, body: "other file", createdAt: 2 },
  ]

  it("finds the note whose range covers the cursor row's display line", () => {
    expect(commentAtRow(rows, 1, notes, "a.ts")?.id).toBe("n1")
    expect(commentAtRow(rows, 2, notes, "a.ts")?.id).toBe("n1")
  })

  it("ignores notes on another file and rows outside every range", () => {
    expect(commentAtRow(rows, 1, notes, "c.ts")).toBeUndefined()
    expect(commentAtRow(rows, 1, notes, "b.ts")?.id).toBe("n2")
    expect(commentAtRow(rows, 0, notes, "a.ts")).toBeUndefined()
    expect(commentAtRow(rows, 99, notes, "a.ts")).toBeUndefined()
  })

  it("prefers the newest note when two cover the same line", () => {
    const overlapping: DiffComment[] = [
      ...notes,
      { id: "n3", filePath: "a.ts", line: 3, startLine: 2, body: "newer", createdAt: 3 },
    ]
    expect(commentAtRow(rows, 1, overlapping, "a.ts")?.id).toBe("n3")
  })
})

describe("buildDiffReview", () => {
  function fakeKv(): {
    store: Map<string, unknown>
    get: (k: string, d?: unknown) => unknown
    update: (k: string, mutate: (current: unknown) => unknown) => boolean
  } {
    const store = new Map<string, unknown>()
    return {
      store,
      get: (k, d) => store.get(k) ?? d,
      update: (k, mutate) => {
        store.set(k, mutate(store.get(k)))
        return true
      },
    }
  }

  it("adds notes with generated id/createdAt under the task key", () => {
    const kv = fakeKv()
    const review = buildDiffReview(kv, "t1", () => true)
    review.add({ filePath: "a.ts", line: 3, body: "note one" })
    review.add({ filePath: "a.ts", line: 5, startLine: 4, body: "note two" })
    const stored = kv.store.get(diffCommentsKey("t1")) as DiffComment[]
    expect(stored).toHaveLength(2)
    expect(stored[0]?.id).toBeTruthy()
    expect(stored[0]?.createdAt).toBeGreaterThan(0)
    expect(stored[1]?.startLine).toBe(4)
  })

  it("send() batches ALL unsent notes into one prompt and marks them sent", () => {
    const kv = fakeKv()
    const sends: string[] = []
    const review = buildDiffReview(kv, "t1", (text) => {
      sends.push(text)
      return true
    })
    review.add({ filePath: "a.ts", line: 3, body: "first" })
    review.add({ filePath: "b.ts", line: 7, body: "second" })
    review.send()
    expect(sends).toHaveLength(1)
    expect(sends[0]).toContain("File: a.ts")
    expect(sends[0]).toContain("File: b.ts")
    expect(sends[0]).toContain('User comment: "first"')
    const stored = kv.store.get(diffCommentsKey("t1")) as DiffComment[]
    expect(stored.every((c) => c.sentAt !== undefined)).toBe(true)
    review.send()
    expect(sends).toHaveLength(1)
  })

  it("keeps the notes unsent when the engine send is refused", () => {
    const kv = fakeKv()
    const review = buildDiffReview(kv, "t1", () => false)
    review.add({ filePath: "a.ts", line: 3, body: "keep me" })
    expect(review.send()).toBe(false)
    const stored = kv.store.get(diffCommentsKey("t1")) as DiffComment[]
    expect(unsentComments(stored)).toHaveLength(1)
    const sends: string[] = []
    const live = buildDiffReview(kv, "t1", (text) => {
      sends.push(text)
      return true
    })
    expect(live.send()).toBe(true)
    expect(sends[0]).toContain('User comment: "keep me"')
  })

  it("nothing to send is not a failure", () => {
    const kv = fakeKv()
    expect(buildDiffReview(kv, "t1", () => false).send()).toBe(true)
  })

  it("remove() drops one note and leaves the rest", () => {
    const kv = fakeKv()
    const review = buildDiffReview(kv, "t1", () => true)
    review.add({ filePath: "a.ts", line: 3, body: "typo" })
    review.add({ filePath: "a.ts", line: 9, body: "keep" })
    const stored = kv.store.get(diffCommentsKey("t1")) as DiffComment[]
    buildDiffReview(kv, "t1", () => true).remove(stored[0]?.id ?? "")
    const after = kv.store.get(diffCommentsKey("t1")) as DiffComment[]
    expect(after.map((c) => c.body)).toEqual(["keep"])
  })
})

describe("two clients on one task's notes", () => {
  let savedHome: string | undefined
  let home: string

  beforeEach(() => {
    savedHome = process.env.ROVE_HOME_DIR
    home = mkdtempSync(join(tmpdir(), "rove-diff-notes-"))
    process.env.ROVE_HOME_DIR = home
  })

  afterEach(() => {
    if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = savedHome
    rmSync(home, { recursive: true, force: true })
  })

  it("a note added in one window survives a note added in another", () => {
    const a = createKvCore()
    const b = createKvCore()
    buildDiffReview(b, "t1", () => true).add({ filePath: "a.ts", line: 1, body: "from b" })
    buildDiffReview(a, "t1", () => true).add({ filePath: "a.ts", line: 2, body: "from a" })
    a.flush()
    b.flush()
    const onDisk = createKvCore().get(diffCommentsKey("t1")) as DiffComment[]
    expect(onDisk.map((c) => c.body)).toEqual(["from b", "from a"])
    expect((a.get(diffCommentsKey("t1")) as DiffComment[]).map((c) => c.body)).toEqual(["from b", "from a"])
  })

  it("retries failed note mutations against fresh disk notes after recovery", () => {
    const a = createKvCore()
    const key = diffCommentsKey("t1")
    buildDiffReview(a, "t1", () => true).add({ filePath: "a.ts", line: 1, body: "remove me" })
    const removed = (a.get(key) as DiffComment[])[0]!
    writeFileSync(kvStatePath(), "{")
    const errors: unknown[] = []
    a.onWriteError((error) => errors.push(error))
    buildDiffReview(a, "t1", () => true).add({ filePath: "a.ts", line: 2, body: "typed note" })
    buildDiffReview(a, "t1", () => true).remove(removed.id)
    expect(buildDiffReview(a, "t1", () => true).send()).toBe(true)
    expect(a.flush()).toBe(false)
    expect(errors).toHaveLength(1)
    expect((a.get(key) as DiffComment[]).map((c) => c.body)).toEqual(["typed note"])
    a.follow({ [key]: [removed] })
    expect((a.get(key) as DiffComment[]).map((c) => c.body)).toEqual(["typed note"])

    const remote = comment({ id: "remote", body: "from another window" })
    writeFileSync(kvStatePath(), JSON.stringify({ [key]: [removed, remote], keep: 1 }))
    expect(a.flush()).toBe(true)
    const disk = createKvCore()
    const notes = disk.get(key) as DiffComment[]
    expect(notes.map((c) => c.body)).toEqual(["from another window", "typed note"])
    expect(unsentComments(notes).map((c) => c.body)).toEqual(["from another window"])
    expect(disk.get("keep")).toBe(1)
    expect(a.flush()).toBe(true)
    expect(createKvCore().get(key)).toEqual(notes)
  })

  it("sending from one window leaves a note added meanwhile in another unsent", () => {
    const a = createKvCore()
    const b = createKvCore()
    buildDiffReview(a, "t1", () => true).add({ filePath: "a.ts", line: 1, body: "sent" })
    const sent: string[] = []
    const review = buildDiffReview(a, "t1", (text) => {
      buildDiffReview(b, "t1", () => true).add({ filePath: "a.ts", line: 2, body: "late" })
      sent.push(text)
      return true
    })
    expect(review.send()).toBe(true)
    a.flush()
    const onDisk = createKvCore().get(diffCommentsKey("t1")) as DiffComment[]
    expect(sent[0]).not.toContain("late")
    expect(unsentComments(onDisk).map((c) => c.body)).toEqual(["late"])
  })
})

describe("stale paths in the sent prompt", () => {
  const note = { filePath: "src/parser.js", line: 2, body: "use String() not trim" }
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "rove-notes-"))
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  test("marks a note whose path the branch no longer has", () => {
    const out = formatDiffComments([note], root)
    expect(out).toContain("File: src/parser.js")
    expect(out).toContain("no longer in the branch")
  })

  test("says nothing about a path that is still there", () => {
    mkdirSync(join(root, "src"), { recursive: true })
    writeFileSync(join(root, "src", "parser.js"), "x\n")
    expect(formatDiffComments([note], root)).not.toContain("no longer in the branch")
  })

  test("finds a note on a file outside the worktree by its own path", () => {
    const filePath = join(root, "elsewhere.md")
    writeFileSync(filePath, "x\n")
    expect(formatDiffComments([{ ...note, filePath }], join(root, "wt"))).not.toContain("no longer in the branch")
  })

  test("with no worktree to check against, marks nothing", () => {
    expect(formatDiffComments([note])).not.toContain("no longer in the branch")
  })
})
