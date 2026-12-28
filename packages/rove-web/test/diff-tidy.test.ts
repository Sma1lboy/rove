import { describe, expect, test } from "bun:test"
import { linesAbove, tidyRows } from "../src/diff/diff-tidy.ts"
import { fileHashes } from "../src/diff/diff-viewed.ts"
import { type DiffRow, fileStats, parseUnifiedDiff } from "../src/diff/diff.ts"

const EDITED = `diff --git a/src/a.ts b/src/a.ts
index b25bb1a..e97f594 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -3,3 +3,4 @@ export interface Line {
   path: string
+  ip?: string
 }
 
@@ -20,2 +21,2 @@ function log() {
-  old()
+  now()
 }
`
const seen = (rows: readonly DiffRow[]) =>
  rows.map((row) =>
    row.gap ? `⋯${row.gap.lines}${row.gap.first ? " above" : ""} ${row.text}` : `${row.kind} ${row.text}`,
  )

describe("what a diff shows", () => {
  test("no line of git's own header: the file, how many lines are skipped, then code", () => {
    expect(seen(tidyRows(parseUnifiedDiff(EDITED)))).toEqual([
      "file src/a.ts",
      "⋯2 above export interface Line {",
      "ctx   path: string",
      "add   ip?: string",
      "ctx }",
      "ctx ",
      "⋯14 function log() {",
      "del   old()",
      "add   now()",
      "ctx }",
    ])
  })

  test("a change that starts on line 1 has nothing above it, and a new file says it is new", () => {
    const rows = tidyRows(
      parseUnifiedDiff(
        "diff --git a/n.ts b/n.ts\nnew file mode 100644\nindex 0000000..1111111\n--- /dev/null\n+++ b/n.ts\n@@ -0,0 +1,2 @@\n+one\n+two\n",
      ),
    )
    expect(seen(rows)).toEqual(["file n.ts", "add one", "add two"])
    expect(rows[0]?.change).toBe("added")
    const gone = tidyRows(
      parseUnifiedDiff(
        "diff --git a/n.ts b/n.ts\ndeleted file mode 100644\nindex 1..0\n--- a/n.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-one\n",
      ),
    )
    expect(seen(gone)).toEqual(["file n.ts", "del one"])
    expect(gone[0]?.change).toBe("deleted")
  })

  test("renames, modes, binaries and empty files are said in words", () => {
    const say = (body: string) => seen(tidyRows(parseUnifiedDiff(`diff --git a/x b/y\n${body}`)))
    expect(say("similarity index 100%\nrename from x\nrename to y\n")).toEqual([
      "file y",
      "meta Renamed from x with no other change",
    ])
    expect(
      say(
        "similarity index 90%\nrename from x\nrename to y\nindex 1..2 100644\n--- a/x\n+++ b/y\n@@ -1 +1 @@\n-a\n+b\n",
      ),
    ).toEqual(["file y", "meta Renamed from x", "del a", "add b"])
    expect(say("old mode 100644\nnew mode 100755\n")).toEqual([
      "file y",
      "meta Only the file mode changed: 100644 → 100755",
    ])
    expect(say("index 1..2 100644\nBinary files a/x and b/y differ\n")).toEqual([
      "file y",
      "meta Binary file changed. Its content is not shown as text.",
    ])
    expect(say("new file mode 100644\nindex 0000000..e69de29\n")).toEqual(["file y", "meta Empty file added"])
  })

  test("opening a gap puts the nearest lines above the change, numbered on both sides", () => {
    const raw = parseUnifiedDiff(EDITED)
    const gap = tidyRows(raw)
      .filter((row) => row.gap)
      .at(-1)?.gap
    if (!gap) throw new Error("no gap")
    const file = Array.from({ length: 23 }, (_, i) => `line ${i + 1}`).join("\n")
    const above = linesAbove(file, gap)
    expect(above).toEqual(Array.from({ length: 14 }, (_, i) => `line ${i + 7}`))
    const part = tidyRows(raw, new Map([[gap.id, above.slice(-2)]]))
    const at = part.findIndex((row) => row.gap?.id === gap.id)
    expect(part[at]?.gap).toMatchObject({ lines: 12, end: 18 })
    expect(part.slice(at + 1, at + 3).map((row) => [row.oldNo, row.newNo, row.text])).toEqual([
      [18, 19, "line 19"],
      [19, 20, "line 20"],
    ])
    expect(tidyRows(raw, new Map([[gap.id, above]])).filter((row) => row.gap)).toHaveLength(1)
  })

  test("counts stay the same, and a file marked viewed before this change stays viewed", () => {
    const raw = parseUnifiedDiff(EDITED)
    const total = (rows: readonly DiffRow[]) => [...fileStats(rows).values()]
    expect(total(tidyRows(raw))).toEqual(total(raw))
    expect(fileHashes(raw).get("src/a.ts")).toBe("dcabfe21")
  })
})
