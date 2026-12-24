import { spawn } from "node:child_process"
import path from "node:path"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { ContextCost, ContextCostItem, ContextPart } from "@sma1lboy/rove-core/types/engine.ts"
import { findClaudeBinary } from "./binary.ts"
import { claudeGlobalConfigPath, userHome } from "../../core/vendor-home.ts"
import { groupCost, rankCosts, shortPath } from "../../history/context-costs.ts"

export interface ProbedContext {
  readonly parts: readonly ContextPart[]
  readonly costs: readonly ContextCost[]
  readonly windowTokens?: number
  readonly at: number
}

const PROBE_TIMEOUT_MS = 30_000
const FRESH_MS = 5 * 60_000
const RETRY_MS = 60_000
const MAX_ITEMS = 12
const MCP_WAIT_MS = 6_000
const MCP_POLL_MS = 500
const request = (subtype: string): string =>
  `${JSON.stringify({ type: "control_request", request_id: subtype, request: { subtype } })}\n`

const probed = new Map<string, ProbedContext>()
const inFlight = new Map<string, Promise<void>>()
const triedAt = new Map<string, number>()

export function probedContext(sessionId: string): ProbedContext | undefined {
  return probed.get(sessionId)
}

type Item = { readonly name: string; readonly tokens: number }

type Items = { readonly items?: readonly Item[]; readonly itemCount?: number }

function items(list: unknown, name: (row: Record<string, unknown>) => unknown): Items {
  if (!Array.isArray(list)) return {}
  const out: Item[] = []
  for (const row of list) {
    if (!isObject(row) || typeof row.tokens !== "number" || row.tokens <= 0) continue
    const text = name(row)
    if (typeof text !== "string" || !text) continue
    out.push({ name: shortPath(text), tokens: row.tokens })
  }
  if (out.length === 0) return {}
  out.sort((a, b) => b.tokens - a.tokens)
  return { items: out.slice(0, MAX_ITEMS), ...(out.length > MAX_ITEMS ? { itemCount: out.length } : {}) }
}

const rowsOf = (list: unknown): Record<string, unknown>[] => (Array.isArray(list) ? list.filter(isObject) : [])

function loadedMcpTools(reply: Record<string, unknown>): Record<string, unknown>[] {
  const someDeferred = rowsOf(reply.categories).some((category) => category.id === "mcp_tools_deferred")
  return rowsOf(reply.mcpTools).filter((tool) => !someDeferred || tool.isLoaded !== false)
}

function itemsFor(id: string, reply: Record<string, unknown>): Items {
  if (id === "memory_files") return items(reply.memoryFiles, (row) => row.path)
  if (id === "mcp_tools") return items(loadedMcpTools(reply), (row) => row.name)
  if (id === "mcp_tools_deferred")
    return items(reply.mcpTools, (row) => (row.isLoaded === false ? row.name : undefined))
  if (id === "system_tools_deferred")
    return items(reply.deferredBuiltinTools, (row) => (row.isLoaded === false ? row.name : undefined))
  if (id === "custom_agents") return items(reply.agents, (row) => row.agentType)
  if (id === "skills")
    return items(isObject(reply.skills) ? reply.skills.skillFrontmatter : undefined, (row) => row.name)
  return {}
}

function costItems(list: unknown, nameKey: string): ContextCostItem[] {
  return rowsOf(list).flatMap((row) => {
    const name = row[nameKey]
    if (typeof name !== "string" || typeof row.tokens !== "number") return []
    const file = typeof row.path === "string" && path.isAbsolute(row.path) ? { path: row.path } : {}
    return [{ name, tokens: row.tokens, ...file }]
  })
}

const serverSlug = (name: string): string => name.replace(/[^A-Za-z0-9_-]/g, "_")

function mcpConfigs(stdout: string, cwd: string | undefined): Map<string, string> {
  const global = claudeGlobalConfigPath((key) => process.env[key], userHome())
  const out = new Map<string, string>()
  for (const line of stdout.split("\n")) {
    if (!line.includes('"request_id":"mcp_status"')) continue
    const reply = parseReply(line)
    for (const server of rowsOf(reply?.mcpServers)) {
      if (typeof server.name !== "string") continue
      if (server.scope === "user" || server.scope === "local") out.set(serverSlug(server.name), global)
      if (server.scope === "project" && cwd) out.set(serverSlug(server.name), path.join(cwd, ".mcp.json"))
    }
  }
  return out
}

function costsOf(reply: Record<string, unknown>, configs: ReadonlyMap<string, string>): ContextCost[] {
  const files = costItems(reply.memoryFiles, "path").map((item) => ({
    kind: "file" as const,
    ...item,
    name: shortPath(item.name),
  }))
  const servers = new Map<string, { tokens: number; count: number }>()
  for (const tool of loadedMcpTools(reply)) {
    if (typeof tool.name !== "string" || typeof tool.tokens !== "number") continue
    const name = tool.name.split("__")[1] ?? tool.name
    const sum = servers.get(name) ?? { tokens: 0, count: 0 }
    servers.set(name, { tokens: sum.tokens + tool.tokens, count: sum.count + 1 })
  }
  const skills = isObject(reply.skills) ? costItems(reply.skills.skillFrontmatter, "name") : []
  const agents = costItems(reply.agents, "agentType")
  return rankCosts([
    ...files,
    ...[...servers].map(([name, sum]) => {
      const file = configs.get(name)
      return { kind: "mcp" as const, name, ...sum, ...(file ? { path: file } : {}) }
    }),
    groupCost("skills", skills),
    groupCost("agents", agents),
  ])
}

function parseReply(line: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(line)
    const reply = isObject(parsed) && isObject(parsed.response) ? parsed.response.response : undefined
    return isObject(reply) ? reply : undefined
  } catch {
    return undefined
  }
}

export function parseContextProbe(
  stdout: string,
  sessionModel: string | undefined,
  at: number,
  cwd?: string,
): ProbedContext | null {
  for (const line of stdout.split("\n")) {
    if (!line.includes('"control_response"')) continue
    const reply = parseReply(line)
    if (!reply || !Array.isArray(reply.categories)) continue
    const parts: ContextPart[] = []
    for (const category of reply.categories) {
      if (!isObject(category) || category.id === "messages") continue
      if (category.kind !== "used" && category.kind !== "deferred") continue
      if (typeof category.id !== "string" || typeof category.tokens !== "number" || category.tokens <= 0) continue
      parts.push({
        key: category.id,
        tokens: category.tokens,
        ...(typeof category.name === "string" ? { label: category.name } : {}),
        ...itemsFor(category.id, reply),
        ...(category.kind === "deferred" ? { deferred: true as const } : {}),
      })
    }
    if (!parts.some((part) => !part.deferred)) return null
    const window = reply.rawMaxTokens
    const sameModel = typeof reply.model === "string" && bareModel(reply.model) === bareModel(sessionModel ?? "")
    return {
      parts,
      costs: costsOf(reply, mcpConfigs(stdout, cwd)),
      ...(sameModel && typeof window === "number" && window > 0 ? { windowTokens: window } : {}),
      at,
    }
  }
  return null
}

const bareModel = (model: string): string => model.replace(/\[.*\]$/, "")

export function cwdAndModelCollector() {
  const found: { cwd?: string; model?: string } = {}
  const pick = (record: Record<string, unknown>) => {
    if (!found.cwd && typeof record.cwd === "string" && record.cwd) found.cwd = record.cwd
    const name = isObject(record.message) ? record.message.model : undefined
    if (!found.model && typeof name === "string" && name && !name.startsWith("<")) found.model = name
    return found.cwd && found.model ? found : undefined
  }
  return { found, pick }
}

async function runClaude(sessionId: string, cwd: string, model?: string): Promise<string> {
  const binary = await findClaudeBinary()
  return new Promise((resolve, reject) => {
    const child = spawn(
      binary,
      [
        "-p",
        "--resume",
        sessionId,
        "--fork-session",
        "--no-session-persistence",
        "--settings",
        JSON.stringify({ disableAllHooks: true }),
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        ...(model ? ["--model", model] : []),
      ],
      { cwd, stdio: ["pipe", "pipe", "ignore"], timeout: PROBE_TIMEOUT_MS, killSignal: "SIGKILL" },
    )
    const startedAt = Date.now()
    let out = ""
    let seen = 0
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8")
      for (let end = out.indexOf("\n", seen); end >= 0; end = out.indexOf("\n", seen)) {
        const line = out.slice(seen, end)
        seen = end + 1
        if (!line.includes('"control_response"')) continue
        if (!line.includes('"request_id":"mcp_status"')) child.stdin.end()
        else if (line.includes('"status":"pending"') && Date.now() - startedAt < MCP_WAIT_MS)
          setTimeout(() => child.stdin.write(request("mcp_status")), MCP_POLL_MS)
        else child.stdin.write(request("get_context_usage"))
      }
    })
    child.on("error", reject)
    child.on("close", () => resolve(out))
    child.stdin.on("error", () => {})
    child.stdin.write(request("mcp_status"))
  })
}

export function probeContext(
  sessionId: string,
  readCwdAndModel: () => Promise<{ cwd?: string; model?: string }>,
  run: (sessionId: string, cwd: string, model?: string) => Promise<string> = runClaude,
  transcriptChangedAt?: () => Promise<number | undefined>,
): Promise<void> {
  const held = probed.get(sessionId)
  if (held && Date.now() - held.at < FRESH_MS) return Promise.resolve()
  let pending = inFlight.get(sessionId)
  if (!pending) {
    if (held && transcriptChangedAt)
      return transcriptChangedAt().then((at) =>
        at !== undefined && at <= held.at ? undefined : probeContext(sessionId, readCwdAndModel, run),
      )
    if (Date.now() - (triedAt.get(sessionId) ?? 0) < RETRY_MS) return Promise.resolve()
    triedAt.set(sessionId, Date.now())
    pending = (async () => {
      const { cwd, model } = await readCwdAndModel()
      if (!cwd) return
      const startedAt = Date.now()
      const reading = parseContextProbe(await run(sessionId, cwd, model), model, startedAt, cwd)
      if (reading) probed.set(sessionId, reading)
    })()
      .catch(() => {})
      .finally(() => inFlight.delete(sessionId))
    inFlight.set(sessionId, pending)
  }
  return pending
}
