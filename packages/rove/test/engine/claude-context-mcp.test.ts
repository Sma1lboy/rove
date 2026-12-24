import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type { RunProbe } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/context-probe-run.ts"
import { runClaude } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/context-probe-run.ts"
import type { HistoryDeps } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import {
  probeSessionContext,
  readUsageSnapshot,
} from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const fake = vi.hoisted(() => ({ binary: "" }))
vi.mock("@sma1lboy/rove-core/engine/adapters/claude-code-local/binary.ts", () => ({
  findClaudeBinary: async () => fake.binary,
}))

let root = ""
let cwd = ""
let deps: HistoryDeps

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "rove-mcp-"))
  cwd = path.join(root, "repo")
  mkdirSync(cwd)
  mkdirSync(path.join(root, "proj"))
  fake.binary = path.join(root, "claude-1")
  writeFileSync(fake.binary, "one")
  vi.stubEnv("CLAUDE_CONFIG_DIR", root)
  deps = {
    projectsDir: () => root,
    readdir: async () => ["proj"],
    readFile: (p) => readFile(p, "utf8"),
    pathExists: async () => true,
  }
})
afterEach(() => vi.unstubAllEnvs())

const session = (id: string) => {
  const message = {
    role: "assistant",
    model: "claude-opus-5-5",
    content: "hi",
    usage: { input_tokens: 50_000, output_tokens: 5 },
  }
  const line = JSON.stringify({ type: "assistant", cwd, timestamp: "2026-01-01T00:00:01.000Z", message })
  writeFileSync(path.join(root, "proj", `${id}.jsonl`), `${line}\n`)
  return id
}
const answer = (request_id: string, body: object) =>
  JSON.stringify({ type: "control_response", response: { subtype: "success", request_id, response: body } })

function engine(status = "connected") {
  const asked: boolean[] = []
  const run: RunProbe = async (_id, _cwd, _model, ask) => {
    asked.push(ask?.mcp === true)
    const categories = [
      { id: "system_prompt", tokens: 6_000, kind: "used" },
      ...(ask?.mcp ? [{ id: "mcp_tools", tokens: 9_000, kind: "used" }] : []),
    ]
    const mcpTools = ask?.mcp ? [{ name: "mcp__web__open", tokens: 9_000 }] : []
    return [
      answer("mcp_status", { mcpServers: ask?.mcp ? [{ name: "web", status }] : [] }),
      answer("get_context_usage", { model: "claude-opus-5-5", rawMaxTokens: 200_000, categories, mcpTools }),
    ].join("\n")
  }
  const probe = (id: string, mcp: boolean) => probeSessionContext(id, deps, run, { mcp })
  return { asked, probe }
}

const read = async (id: string) => {
  const got = await readUsageSnapshot(id, deps)
  const sizes = Object.fromEntries((got?.context_parts ?? []).map((part) => [part.key, part.tokens]))
  return { total: got?.context_tokens, window: got?.context_window_tokens, missing: got?.context_mcp_missing, ...sizes }
}
const always = { total: 50_000, window: 200_000, system_prompt: 6_000 }
const without = { ...always, missing: true, messages: 44_000 }
const included = { ...always, missing: undefined, mcp_tools: 9_000, messages: 35_000 }

describe("MCP servers in the context breakdown", () => {
  it("are left out until the details are opened, then kept for every conversation in that folder", async () => {
    const { asked, probe } = engine()
    await probe(session("mcp-1"), false)
    expect(await read("mcp-1")).toEqual(without)
    await probe("mcp-1", true)
    expect(await read("mcp-1")).toEqual(included)
    await probe("mcp-1", true)
    await probe(session("mcp-2"), true)
    expect(await read("mcp-2")).toEqual(included)
    expect(asked).toEqual([false, true, false])
  })

  it.each([
    ["a server is added for the user", () => writeFileSync(path.join(root, ".claude.json"), '{"mcpServers":{"a":{}}}')],
    ["the project's own list changes", () => writeFileSync(path.join(cwd, ".mcp.json"), '{"mcpServers":{"b":{}}}')],
    ["Claude Code is updated", () => writeFileSync(fake.binary, "another build")],
  ])("are measured again once %s", async (name, change) => {
    const { asked, probe } = engine()
    const [first, second] = [session(`${name}-1`), session(`${name}-2`)]
    await probe(first, true)
    expect(await read(first)).toEqual(included)
    change()
    expect(await read(first)).toEqual(without)
    await probe(second, true)
    expect(await read(second)).toEqual(included)
    expect(asked).toEqual([true, true])
  })

  it("stay when Claude Code rewrites its config file without touching the servers", async () => {
    const file = path.join(root, ".claude.json")
    writeFileSync(file, '{"mcpServers":{"a":{}},"numStartups":1}')
    const { probe } = engine()
    await probe(session("mcp-3"), true)
    writeFileSync(file, '{"mcpServers":{"a":{}},"numStartups":22,"projects":{"/new":{"mcpServers":{}}}}')
    expect(await read("mcp-3")).toEqual(included)
  })

  it("are not kept for long when a server had not answered", async () => {
    const { probe } = engine("pending")
    await probe(session("mcp-4"), true)
    expect(await read("mcp-4")).toEqual(included)
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 6 * 60_000)
    expect(await read("mcp-4")).toEqual(without)
    vi.restoreAllMocks()
  })
})

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function fakeClaude(answers: boolean) {
  fake.binary = path.join(root, "claude")
  const usage = JSON.stringify(answer("get_context_usage", { categories: [] }))
  const status = JSON.stringify(answer("mcp_status", { mcpServers: [] }))
  writeFileSync(
    fake.binary,
    `#!${process.execPath}
const { spawn } = require("node:child_process")
const { appendFileSync } = require("node:fs")
const log = (line) => appendFileSync(${JSON.stringify(path.join(root, "log"))}, line + "\\n")
const server = spawn(process.execPath, ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { stdio: "ignore" })
server.unref()
log("start " + process.pid + " " + server.pid + " " + process.argv.includes("--strict-mcp-config"))
process.stdin.on("data", (chunk) => {
  if (!${answers}) return
  for (const line of String(chunk).split("\\n")) {
    if (line.includes("mcp_status")) console.log(${status})
    if (line.includes("get_context_usage")) console.log(${usage})
  }
})
process.stdin.on("end", () => { log("end " + process.pid); process.exit(0) })
`,
    { mode: 0o755 },
  )
  const lines = () => {
    try {
      return readFileSync(path.join(root, "log"), "utf8").trim().split("\n")
    } catch {
      return []
    }
  }
  return {
    lines,
    pids: () =>
      lines().flatMap((line) =>
        line
          .split(" ")
          .filter((word) => /^\d+$/.test(word))
          .map(Number),
      ),
  }
}

describe.skipIf(process.platform === "win32")("the process that reads the breakdown", () => {
  it("runs one at a time, and takes an MCP server that outlives it along", async () => {
    const { lines, pids } = fakeClaude(true)
    await Promise.all([runClaude("a", cwd, undefined, { mcp: true }), runClaude("b", cwd, undefined, { mcp: true })])
    expect(lines().map((line) => line.split(" ")[0])).toEqual(["start", "end", "start", "end"])
    await vi.waitFor(() => expect(pids().filter(alive)).toEqual([]))
  })

  it("ends with its MCP servers when the conversation closes, and is not started for a closed one", async () => {
    const { lines, pids } = fakeClaude(false)
    let open = true
    const run = runClaude("a", cwd, undefined, { mcp: true, wanted: () => open })
    await vi.waitFor(() => expect(lines()).toHaveLength(1), { timeout: 5_000 })
    open = false
    await run
    await vi.waitFor(() => expect(pids().filter(alive)).toEqual([]))
    await runClaude("a", cwd, undefined, { mcp: true, wanted: () => open })
    expect(lines()).toHaveLength(1)
  })
})
