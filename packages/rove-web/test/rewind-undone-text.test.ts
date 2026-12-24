import { expect, test } from "bun:test"
import { type RewindFile, flippedText, withAside } from "../src/transcript/rewind/rewind-data.ts"
import { forkNote } from "../src/transcript/rewind/use-forks.ts"

const file = (path: string, owner: RewindFile["owner"], reverts: boolean): RewindFile => ({
  path,
  owner,
  reverts,
  change: "modified",
})

test("undo names the files it left alone because they were edited after going back", () => {
  const said = (files: readonly RewindFile[]) => flippedText(false, { files, queued: [] })
  expect(said([file("made.txt", "mine", true)])).toBe("Undone.")
  const left = said([file("made.txt", "mine", true), file("notes.txt", "hand", false)])
  expect(left).toContain("Undone.")
  expect(left).toContain("notes.txt")
  expect(left).not.toContain("made.txt")
})

test("a hundred files left alone are three names and a count", () => {
  const many = Array.from({ length: 100 }, (_, i) => `packages/web/src/f${i}.txt`)
  const left = flippedText(false, { files: many.map((path) => file(path, "other", false)), queued: [] })
  expect(left).toEndWith(": f0.txt, f1.txt, f2.txt and 97 more.")
})

const kept = (paths: readonly string[]) => withAside("Undone.", { files: [], queued: [], aside: paths })
const folder = "/home/me/repo/.git/worktrees/fix/rove-rewind-4242-mk3abc-1a2b3c4d-x7y8z9"

test("a copy kept aside is named with the folder it is in", () => {
  expect(kept([`${folder}/out/src/a.txt`])).toEndWith(`(in ${folder}): out/src/a.txt`)
})

test("a hundred copies name their folder once, then three and a count", () => {
  const many = Array.from({ length: 100 }, (_, i) => `${folder}/out/src/f${i}.txt`)
  expect(kept(many)).toEndWith(`(in ${folder}): out/src/f0.txt, out/src/f1.txt, out/src/f2.txt and 97 more`)
})

test("a long path loses its middle folders, never the folder of the copies or the file name", () => {
  const name = `${"LongComponentName".repeat(4)}.tsx`
  expect(kept([`${folder}/back/packages/web/src/features/${name}`])).toEndWith(`(in ${folder}): back/…/${name}`)
})

test("copies in two folders name both, even when the second one holds none of the three", () => {
  const other = "/home/me/repo/.rove-rewind-7-mk3abd-1a2b3c4d-q1w2e3"
  const said = kept([0, 1, 2].map((i) => `${folder}/out/f${i}.txt`).concat(`${other}/out/last.txt`))
  expect(said).toContain(`(in ${folder}, ${other})`)
  expect(said).toEndWith("and 1 more")
})

test("a fork names the files that were too large to come along", () => {
  const note = (large?: { count: number; names: string[] }) =>
    forkNote({
      taskId: "t",
      tabId: "tab-1",
      files: "then",
      started: true,
      conversation: { available: true },
      ...(large ? { large } : {}),
    })
  expect(note()).not.toContain("too large")
  expect(note({ count: 1, names: ["a.bin"] })).toEndWith("too large to save, so they are not here: a.bin")
  expect(note({ count: 3, names: ["a.bin"] })).toEndWith("not here: a.bin and 2 more")
})
