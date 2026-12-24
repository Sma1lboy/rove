import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type { HistoryDeps } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import { probeSessionContext, readUsageSnapshot } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import { describe, expect, it, vi } from "vitest"

function deps(sessionId: string, raw: string): HistoryDeps {
  const root = mkdtempSync(path.join(tmpdir(), "rove-probe-"))
  mkdirSync(path.join(root, "proj"))
  writeFileSync(path.join(root, "proj", `${sessionId}.jsonl`), `${raw}\n`)
  return {
    projectsDir: () => root,
    readdir: async () => ["proj"],
    readFile: (p) => readFile(p, "utf8"),
    pathExists: async () => true,
  }
}

const turn = (model: string, input: number, cwd = "/work/repo"): string =>
  JSON.stringify({
    type: "assistant",
    cwd,
    timestamp: "2026-01-01T00:00:01.000Z",
    message: { role: "assistant", model, content: "hi", usage: { input_tokens: input, output_tokens: 5 } },
  })

const reply = (model: string): string =>
  [
    JSON.stringify({ type: "system", subtype: "init" }),
    JSON.stringify({
      type: "control_response",
      response: {
        subtype: "success",
        response: {
          model,
          rawMaxTokens: 200_000,
          categories: [
            { id: "system_prompt", name: "System prompt", tokens: 6_000, kind: "used" },
            { id: "mcp_tools_deferred", name: "MCP tools (deferred)", tokens: 38_000, kind: "deferred" },
            { id: "memory_files", name: "Memory files", tokens: 4_000, kind: "used" },
            { id: "messages", name: "Messages", tokens: 77_777, kind: "used" },
            { id: "free_space", name: "Free space", tokens: 1, kind: "free" },
          ],
          memoryFiles: [
            { path: "/work/repo/CLAUDE.md", tokens: 1_000 },
            { path: "/work/CLAUDE.md", tokens: 3_000 },
          ],
        },
      },
    }),
  ].join("\n")

describe("Claude context probe", () => {
  it("splits the transcript's context into Claude's own parts, messages being the remainder", async () => {
    const d = deps("probe-1", turn("claude-opus-5-5", 50_000))
    const asked: string[] = []
    await probeSessionContext("probe-1", d, async (sessionId, cwd, model) => {
      asked.push(`${sessionId}@${cwd}@${model}`)
      return reply("claude-opus-5-5[1m]")
    }, { mcp: true })
    expect(asked).toEqual(["probe-1@/work/repo@claude-opus-5-5"])
    const snapshot = await readUsageSnapshot("probe-1", d)
    expect(snapshot?.context_tokens).toBe(50_000)
    expect(snapshot?.context_window_tokens).toBe(200_000)
    expect(snapshot?.context_parts).toEqual([
      { key: "system_prompt", tokens: 6_000, label: "System prompt" },
      {
        key: "memory_files",
        tokens: 4_000,
        label: "Memory files",
        items: [
          { name: "/work/CLAUDE.md", tokens: 3_000 },
          { name: "/work/repo/CLAUDE.md", tokens: 1_000 },
        ],
      },
      { key: "messages", tokens: 40_000 },
      { key: "mcp_tools_deferred", tokens: 38_000, label: "MCP tools (deferred)", deferred: true },
    ])
  })

  it("keeps the parts but not the window when the probe came up on another model", async () => {
    const d = deps("probe-2", turn("claude-opus-5-5", 50_000))
    await probeSessionContext("probe-2", d, async () => reply("claude-sonnet-5-5"), { mcp: true })
    const snapshot = await readUsageSnapshot("probe-2", d)
    expect(snapshot?.context_parts).toHaveLength(4)
    expect(snapshot?.context_window_tokens).toBeUndefined()
  })

  it("ranks what costs most, and counts MCP tools as loaded when tool search is off", async () => {
    vi.stubEnv("CLAUDE_CONFIG_DIR", "/cfg")
    const response = (request_id: string, body: object) =>
      JSON.stringify({ type: "control_response", response: { subtype: "success", request_id, response: body } })
    const out = [
      response("mcp_status", { mcpServers: [{ name: "my chrome", scope: "user" }, { name: "plug", scope: "dynamic" }] }),
      response("get_context_usage", {
        categories: [
          { id: "mcp_tools", name: "MCP tools", tokens: 9_000, kind: "used" },
          { id: "skills", name: "Skills", tokens: 5_000, kind: "used" },
        ],
        mcpTools: [
          { name: "mcp__my_chrome__click", tokens: 3_000, isLoaded: false },
          { name: "mcp__my_chrome__open", tokens: 4_000, isLoaded: false },
          { name: "mcp__plug__a", tokens: 2_000, isLoaded: false },
        ],
        skills: { skillFrontmatter: [{ name: "rove", path: "/s/rove/SKILL.md", tokens: 5_000 }] },
      }),
    ].join("\n")
    const d = deps("probe-6", turn("claude-opus-5-5", 50_000, "/work/other"))
    await probeSessionContext("probe-6", d, async () => out, { mcp: true })
    const snapshot = await readUsageSnapshot("probe-6", d)
    vi.unstubAllEnvs()
    expect(snapshot?.context_costs).toEqual([
      { kind: "mcp", name: "my_chrome", tokens: 7_000, count: 2, path: "/cfg/.claude.json" },
      {
        kind: "skills",
        name: "skills",
        tokens: 5_000,
        count: 1,
        items: [{ name: "rove", path: "/s/rove/SKILL.md", tokens: 5_000 }],
      },
      { kind: "mcp", name: "plug", tokens: 2_000, count: 1 },
    ])
    expect(snapshot?.context_parts?.find((part) => part.key === "mcp_tools")?.items).toHaveLength(3)
  })

  it("reports one total when the conversation shrank under the probed fixed parts", async () => {
    const d = deps("probe-3", turn("claude-opus-5-5", 9_000))
    await probeSessionContext("probe-3", d, async () => reply("claude-opus-5-5"))
    const snapshot = await readUsageSnapshot("probe-3", d)
    expect(snapshot?.context_tokens).toBe(9_000)
    expect(snapshot?.context_parts).toBeUndefined()
  })
})

describe("Claude context probe pacing", () => {
  it("does not start a second process for a session whose probe just came back empty", async () => {
    const d = deps("probe-4", turn("claude-opus-5-5", 50_000))
    let runs = 0
    const empty = async () => {
      runs++
      return ""
    }
    await probeSessionContext("probe-4", d, empty)
    await probeSessionContext("probe-4", d, empty)
    expect(runs).toBe(1)
  })

  it("probes an hour-old session again only once its transcript has moved", async () => {
    const d = deps("probe-5", turn("claude-opus-5-5", 50_000))
    let runs = 0
    const probe = () =>
      probeSessionContext("probe-5", d, async () => {
        runs++
        return reply("claude-opus-5-5")
      })
    await probe()
    const later = Date.now() + 60 * 60_000
    vi.spyOn(Date, "now").mockReturnValue(later)
    try {
      await probe()
      expect(runs).toBe(1)
      const file = path.join(d.projectsDir(), "proj", "probe-5.jsonl")
      utimesSync(file, new Date(later), new Date(later))
      await probe()
      expect(runs).toBe(2)
    } finally {
      vi.restoreAllMocks()
    }
  })
})
