import { diffHunks, docPatch, docSections } from "@sma1lboy/rove-daemon/daemon/docs/doc-diff.ts"
import { expect, test, vi } from "vitest"

const PLAN = ["# Plan", "", "First we build.", "Then we ship.", "", "## Risks", "", "None yet.", ""].join("\n")

test("names the paragraphs that changed, with their heading and lines", () => {
  const next = PLAN.replace("Then we ship.", "Then we wait.").replace("None yet.\n", "None yet.\n\nToo slow.\n")
  expect(docSections(PLAN, next)).toEqual([
    {
      kind: "changed",
      heading: "Plan",
      before: { line: 3, count: 2, text: "First we build.\nThen we ship." },
      after: { line: 3, count: 2, text: "First we build.\nThen we wait." },
    },
    { kind: "added", heading: "Risks", before: null, after: { line: 10, count: 1, text: "Too slow." } },
  ])
  expect(docSections(next, PLAN).map((s) => s.kind)).toEqual(["changed", "removed"])
  expect(docSections("", PLAN)).toHaveLength(1)
})

test("blank lines and line endings are not changes, and a code block is one paragraph", () => {
  expect(docSections(PLAN, PLAN.replaceAll("\n", "\r\n").replace("\r\n\r\n", "\r\n\r\n\r\n"))).toEqual([])
  const code = "```sh\n# not a heading\n\nls\n```\n"
  const [only, ...rest] = docSections(code, code.replace("ls", "pwd"))
  expect(rest).toEqual([])
  expect(only).toMatchObject({ kind: "changed", heading: null, after: { line: 1, count: 5 } })
})

test("the patch is a unified diff of the two texts", () => {
  const patch = docPatch("plan.md", "a\nb\nc\n", "a\nB\nc\nd\n")
  expect(patch).toContain("+++ plan.md")
  expect(patch).toContain("@@ -1,3 +1,4 @@\n a\n-b\n+B\n c\n+d\n")
})

test("hunks rebuild the new text from the old one, however different they are", () => {
  let seed = 7
  const next = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed % n
  }
  const words = () => Array.from({ length: next(30) }, () => "abcde"[next(5)] as string)
  for (let round = 0; round < 500; round++) {
    const a = words()
    const b = words()
    const out: string[] = []
    let x = 0
    for (const hunk of diffHunks(a, b)) {
      out.push(...a.slice(x, hunk.a), ...b.slice(hunk.b, hunk.bEnd))
      x = hunk.aEnd
    }
    expect([...out, ...a.slice(x)]).toEqual(b)
  }
  const many = (tag: string) => Array.from({ length: 20_000 }, (_, i) => `${tag}${i}`)
  let asked = 0
  const clock = vi.spyOn(Date, "now").mockImplementation(() => ++asked)
  expect(diffHunks(many("a"), many("b"))).toEqual([{ a: 0, aEnd: 20_000, b: 0, bEnd: 20_000 }])
  clock.mockRestore()
  expect(asked).toBeGreaterThan(1000)
  expect(asked).toBeLessThan(1010)
})
