import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseJsonl } from "@sma1lboy/rove-core/engine/adapters/codex-local/history.ts"
import { readHeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterAll, describe, expect, it } from "vitest"

const SID = "aaaaaaaa-1111-2222-3333-444444444444"
const CITATION = [
  "<oai-mem-citation>",
  "<citation_entries>",
  "MEMORY.md:10-12|note=[example]",
  "</citation_entries>",
  "<rollout_ids>",
  "00000000-0000-0000-0000-000000000000",
  "</rollout_ids>",
  "</oai-mem-citation>",
].join("\n")
const BODY = "Done. See [the guide](https://example.com/guide) and run `bun test`.\n\n- one\n- two"

const row = (role: string, text: string, type = role === "user" ? "input_text" : "output_text") =>
  JSON.stringify({
    type: "response_item",
    timestamp: "2026-01-01T00:00:00Z",
    payload: { type: "message", role, content: [{ type, text }] },
  })
const texts = (raw: string) =>
  parseJsonl(raw, SID).map((m) => [m.role, m.blocks.map((b) => (b.type === "text" ? b.text : b.type)).join("|")])

describe("Codex memory citations in history", () => {
  it("drops the closing citation block and keeps the reply", () => {
    expect(texts(row("assistant", `${BODY}\n\n${CITATION}`))).toEqual([["assistant", BODY]])
  })

  it("drops several closing blocks, empty lists and the old thread_ids form", () => {
    const old =
      "<oai-mem-citation>\n<citation_entries>\n</citation_entries>\n<thread_ids>\n</thread_ids>\n</oai-mem-citation>"
    expect(texts(row("assistant", `${BODY}\n${CITATION}\n\n${old}\n`))).toEqual([["assistant", BODY]])
  })

  it("drops a block glued to the reply's last sentence", () => {
    expect(texts(row("assistant", `${BODY}. All set.${CITATION}`))).toEqual([["assistant", `${BODY}. All set.`]])
    expect(texts(row("assistant", `全部整理好了。${CITATION}${CITATION}`))).toEqual([["assistant", "全部整理好了。"]])
  })

  it("leaves nothing for a reply that is only a citation", () => {
    expect(texts(row("assistant", CITATION))).toEqual([])
  })

  it("strips a citation cut anywhere across output_text parts, trailing blank part included", () => {
    const full = `${BODY}\n\n${CITATION}`
    for (const cut of [BODY.length + 2, BODY.length + 7, full.length - 4]) {
      const content = [full.slice(0, cut), full.slice(cut), "\n"].map((text) => ({ type: "output_text", text }))
      const raw = JSON.stringify({
        type: "response_item",
        timestamp: "2026-01-01T00:00:00Z",
        payload: { type: "message", role: "assistant", content },
      })
      expect(texts(raw)).toEqual([["assistant", BODY]])
    }
  })

  it("keeps the reply's own parts apart", () => {
    const content = ["First part.", "Second part.", `\n\n${CITATION}`].map((text) => ({ type: "output_text", text }))
    const raw = JSON.stringify({
      type: "response_item",
      timestamp: "2026-01-01T00:00:00Z",
      payload: { type: "message", role: "assistant", content },
    })
    expect(texts(raw)).toEqual([["assistant", "First part.|Second part."]])
  })

  it("stays quick on a long malformed tail", () => {
    const open = "<oai-mem-citation>\n"
    const junk = `${open}${"<citation_entries>a".repeat(20_000)}\n</oai-mem-citation>`
    const many = `${BODY}\n${`${open}</oai-mem-citation>\n`.repeat(5_000)}`
    const started = performance.now()
    expect(texts(row("assistant", junk))).toEqual([["assistant", junk]])
    expect(texts(row("assistant", many))[0]?.[1]?.startsWith(`${BODY}\n${open}`)).toBe(true)
    expect(performance.now() - started).toBeLessThan(500)
  })

  it("drops a block whose note holds a <", () => {
    const note = CITATION.replace("note=[example]", "note=[a < b]")
    expect(texts(row("assistant", `${BODY}\n\n${note}`))).toEqual([["assistant", BODY]])
  })

  it("drops a block after a four-backtick fence that quotes a three-backtick one", () => {
    const quoted = "````md\n```ts\nconst x = 1\n```\n````"
    expect(texts(row("assistant", `${quoted}\n\n${CITATION}`))).toEqual([["assistant", quoted]])
  })

  it("keeps a citation the reply talks about, quotes in a fence, or that is not last", () => {
    const fenced = `Codex ends with this:\n\n\`\`\`xml\n${CITATION}\n\`\`\``
    const open = `Unclosed fence:\n\n\`\`\`\n${CITATION}`
    const middle = `${CITATION}\n\nand then the reply goes on.`
    const inline = "The tag `<oai-mem-citation>` marks it.\n\n<oai-mem-citation>not the shape</oai-mem-citation>"
    for (const text of [fenced, open, middle, inline])
      expect(texts(row("assistant", text))).toEqual([["assistant", text]])
  })

  it("keeps a citation the user typed", () => {
    expect(texts(row("user", `${BODY}\n\n${CITATION}`))).toEqual([["user", `${BODY}\n\n${CITATION}`]])
  })
})

describe("Codex memory citations in a bot's live snapshot", () => {
  const dir = mkdtempSync(join(tmpdir(), "codex-cite-"))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const read = (engine: string, text: string, settled: string) => {
    const path = join(dir, "live.json")
    writeFileSync(path, JSON.stringify({ pid: process.pid, engine, text, settled, working: true }))
    return readHeadlessLive(path)
  }

  it("hides the block an older Codex process left in settled text", () => {
    expect(read("codex", "", `${BODY}\n\n${CITATION}`)?.settled).toBe(BODY)
  })

  it("hides a closing block while it streams in, however far it got", () => {
    for (const cut of [5, 22, 60, CITATION.length - 3])
      expect(read("codex", `${BODY}\n\n${CITATION.slice(0, cut)}`, "")?.text).toBe(BODY)
    expect(read("codex", `${BODY}\n<`, "")?.text).toBe(`${BODY}\n<`)
  })

  it("hides a block on the last sentence's line at every point of the stream", () => {
    const said = "全部整理好了。"
    for (let cut = 2; cut <= CITATION.length; cut++)
      expect(read("codex", `${said}${CITATION.slice(0, cut)}`, "")?.text, CITATION.slice(0, cut)).toBe(said)
  })

  it("keeps a tag that is only mentioned while the reply streams", () => {
    for (const text of [
      "The tag `<oai-mem-cita",
      "The tag `<oai-mem-citation>` marks",
      "Two ticks ``<oai-mem-citation>",
      "The <oai-mem-citation> tag marks it",
      "```xml\nsee <oai-mem-cita",
    ])
      expect(read("codex", text, "")?.text).toBe(text)
  })

  it("leaves other engines alone", () => {
    expect(read("claude", "", `${BODY}\n\n${CITATION}`)?.settled).toBe(`${BODY}\n\n${CITATION}`)
  })
})
