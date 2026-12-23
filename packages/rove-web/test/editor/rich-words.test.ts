import { expect, test } from "bun:test"
import { runWords } from "./rich-words.ts"

const SEEDS = [10, 39, 54, 82, 100, 159, 188, 217, 240, 265]

test("typing, undoing and closing while an agent edits the same file loses no word", async () => {
  for (const seed of SEEDS) {
    const { did } = await runWords(seed, 30)
    for (const step of ["type", "compose", "undo", "agent: word", "agent: move"]) expect(did[step]).toBeGreaterThan(0)
  }
}, 60_000)
