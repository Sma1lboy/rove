import { mkdir, mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { readUsageSnapshot } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import { describe, expect, it } from "vitest"

const assistant = (usage: Record<string, number> | undefined, id = "m") =>
  JSON.stringify({
    type: "assistant",
    message: { role: "assistant", id, content: "turn", ...(usage ? { usage } : {}) },
  })
const compact = (postTokens?: number) =>
  JSON.stringify({
    type: "system",
    subtype: "compact_boundary",
    compactMetadata: { preTokens: 368_005, ...(postTokens ? { postTokens } : {}) },
  })

async function session(lines: string[]) {
  const root = await mkdtemp(path.join(tmpdir(), "rove-claude-usage-"))
  await mkdir(path.join(root, "proj"))
  await writeFile(path.join(root, "proj", "s1.jsonl"), `${lines.join("\n")}\n`)
  return readUsageSnapshot("s1", { projectsDir: () => root, readdir: async () => ["proj"] })
}

describe("readUsageSnapshot", () => {
  it("takes the last reply's full prompt as context", async () => {
    expect(
      await session([
        assistant({ input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 5 }),
        assistant({
          input_tokens: 200,
          output_tokens: 40,
          cache_read_input_tokens: 1000,
          cache_creation_input_tokens: 50,
        }),
      ]),
    ).toEqual({ context_tokens: 1250, context_tokens_approximate: true })
  })

  it("after a compaction, the first reply's usage is the compacted size", async () => {
    const before = assistant({ input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 360_000 })
    const after = assistant({ input_tokens: 30_000, output_tokens: 5, cache_read_input_tokens: 2_000 })
    expect((await session([before, compact(32_018), after]))?.context_tokens).toBe(32_000)
  })

  it("right after a compaction, before any reply, reads the boundary's post-compact size, not the old one", async () => {
    const before = assistant({ input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 360_000 })
    expect((await session([before, compact(32_018)]))?.context_tokens).toBe(32_018)
    expect(await session([before, compact()])).toBeUndefined()
  })

  it("looks past a zero-usage synthetic reply (an API error) to the last real one", async () => {
    const real = assistant({ input_tokens: 2, output_tokens: 276, cache_read_input_tokens: 851_303 })
    const errored = assistant({ input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0 }, "err")
    expect((await session([real, errored]))?.context_tokens).toBe(851_305)
  })

  it("returns undefined when the session has no usage records — not a zero", async () => {
    expect(await session([assistant(undefined)])).toBeUndefined()
  })
})
