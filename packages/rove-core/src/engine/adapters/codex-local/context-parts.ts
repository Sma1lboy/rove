import { createReadStream } from "node:fs"
import { stat } from "node:fs/promises"
import path from "node:path"
import { createInterface } from "node:readline"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type {
  ContextCost,
  ContextCostItem,
  ContextPart,
  EngineContextSnapshot,
} from "@sma1lboy/rove-core/types/engine.ts"
import { vendorConfigHome } from "../../core/vendor-home.ts"
import { groupCost, heaviest, rankCosts, shortPath } from "../../history/context-costs.ts"
import { parseJsonLine, readTextFileBounded } from "../../history/file-bounds.ts"
import { estimateTokens } from "../../history/token-estimate.ts"
import { codexContextFromRecord } from "./history-parse.ts"

const MAX_HEAD_BYTES = 8 * 1024 * 1024
const MAX_CACHED = 256
const TOLERANCE = 0.15
const MAX_ITEMS = 12
const RULE_FILES = ["AGENTS.override.md", "AGENTS.md"] as const

interface Head {
  readonly tools: readonly Record<string, unknown>[]
  readonly late: readonly Record<string, unknown>[]
  readonly developer: readonly string[]
  readonly user: readonly string[]
  readonly hasImage: boolean
  readonly reported: number
  readonly settled: boolean
}

interface Fixed {
  readonly parts: readonly ContextPart[]
  readonly costs: readonly ContextCost[]
  readonly tokens: number
}

interface Reading {
  readonly fixed: Fixed | null
  readonly settled: boolean
}

const known = new Map<string, { readonly size: number; readonly reading: Promise<Reading> }>()

async function readHead(file: string): Promise<Head | null> {
  const stream = createReadStream(file, { end: MAX_HEAD_BYTES })
  const lines = createInterface({ input: stream, crlfDelay: Number.POSITIVE_INFINITY })
  const tools: Record<string, unknown>[] = []
  const late: Record<string, unknown>[] = []
  let reported = 0
  const head = (settled: boolean): Head => ({ tools, late, developer, user, hasImage, reported, settled })
  const developer: string[] = []
  const user: string[] = []
  let hasImage = false
  let answered = false
  try {
    for await (const line of lines) {
      const record = parseJsonLine(line)
      if (!record || !isObject(record.payload)) continue
      const count = codexContextFromRecord(record)?.context_tokens
      if (count && reported) return head(true)
      if (count) reported = count
      const item = record.payload
      if (record.type !== "response_item") continue
      if (item.type === "additional_tools") {
        const seen = new Set([...tools, ...late].map((tool) => tool.name))
        const added = Array.isArray(item.tools) ? item.tools.filter(isObject).filter((t) => !seen.has(t.name)) : []
        const into = answered || reported ? late : tools
        into.push(...added)
      } else if (answered || reported) continue
      else if (item.type === "message" && (item.role === "developer" || item.role === "user")) {
        for (const block of Array.isArray(item.content) ? item.content : []) {
          if (!isObject(block)) continue
          if (block.type === "input_image") hasImage = true
          if (typeof block.text === "string") (item.role === "user" ? user : developer).push(block.text)
        }
      } else answered = true
    }
    return reported ? head(stream.bytesRead > MAX_HEAD_BYTES) : null
  } finally {
    lines.close()
    stream.destroy()
  }
}

function skillItems(text: string): ContextCostItem[] {
  const roots = new Map([...text.matchAll(/^- `(r\d+)` = `([^`]+)`$/gm)].map((m) => [m[1], m[2]]))
  return [...text.matchAll(/^- (.+?): .*\(file: ([^)]+)\)$/gm)].map(([line, name = "", file = ""]) => {
    const [root = "", ...rest] = file.split("/")
    const base = roots.get(root)
    const full = base ? path.join(base, ...rest) : file
    return { name, tokens: estimateTokens(line), ...(path.isAbsolute(full) ? { path: full } : {}) }
  })
}

const readRule = (file: string) => readTextFileBounded(file, 1024 * 1024).catch(() => "")

async function rulesIn(dir: string, text: string) {
  for (const name of RULE_FILES) {
    const file = path.join(dir, name)
    const body = (await readRule(file)).trim()
    if (body) return [{ name: shortPath(file), path: file, tokens: text.includes(body) ? estimateTokens(body) : null }]
  }
  return []
}

async function ruleItems(text: string): Promise<ContextCostItem[]> {
  const found = await rulesIn(vendorConfigHome("codex"), text)
  const cwd = /^# AGENTS\.md instructions for (.+)$/m.exec(text.slice(0, 4096))?.[1]
  for (let dir = cwd; dir && path.isAbsolute(dir); dir = path.dirname(dir)) {
    found.push(...(await rulesIn(dir, text)))
    if (dir === path.dirname(dir)) break
  }
  const out: ContextCostItem[] = found.flatMap(({ tokens, ...file }) => (tokens === null ? [] : [{ ...file, tokens }]))
  const edited = found.filter((file) => file.tokens === null)
  const total = estimateTokens(text)
  const rest = total - out.reduce((sum, item) => sum + item.tokens, 0)
  if (rest > total * TOLERANCE)
    out.push({ ...(edited.length === 1 && edited[0] ? edited[0] : { name: "AGENTS.md" }), tokens: rest })
  return out
}

async function mcpCosts(tools: readonly Record<string, unknown>[]): Promise<ContextCost[]> {
  const config = path.join(vendorConfigHome("codex"), "config.toml")
  const declared = tools.length ? await readRule(config) : ""
  const names = new Set(
    [...declared.matchAll(/^\s*\[mcp_servers\.(?:"([^"]+)"|([\w-]+))/gm)].map((m) =>
      (m[1] ?? m[2] ?? "").replaceAll("-", "_"),
    ),
  )
  return tools.map((tool) => {
    const name = String(tool.name).slice("mcp__".length)
    return {
      kind: "mcp",
      name,
      tokens: estimateTokens(JSON.stringify(tool)),
      ...(Array.isArray(tool.tools) ? { count: tool.tools.length } : {}),
      ...(names.has(name) ? { path: config } : {}),
    }
  })
}

async function measure(file: string): Promise<Reading> {
  const head = await readHead(file)
  return { fixed: head && (await fixedOf(head)), settled: head?.settled ?? false }
}

async function fixedOf(head: Head): Promise<Fixed | null> {
  if (!head.tools.length || !head.developer.length) return null
  const tools = [...head.tools, ...head.late]
  const isMcp = (tool: Record<string, unknown>) => typeof tool.name === "string" && tool.name.startsWith("mcp__")
  const isSkills = (text: string) => text.trimStart().startsWith("<skills_instructions>")
  const isMemory = (text: string) => text.includes("MEMORY_SUMMARY BEGINS")
  const isRules = (text: string) => text.startsWith("# AGENTS.md instructions")
  const isEnvironment = (text: string) => text.startsWith("<environment_context>")
  const sum = (texts: readonly string[]) => texts.reduce((total, text) => total + estimateTokens(text), 0)

  const skillTexts = head.developer.filter(isSkills)
  const memoryTexts = head.developer.filter(isMemory)
  const ruleTexts = head.user.filter(isRules)
  const systemTexts = [
    ...head.developer.filter((text) => !isSkills(text) && !isMemory(text)),
    ...head.user.filter(isEnvironment),
  ]
  const prompt = sum(head.user.filter((text) => !isRules(text) && !isEnvironment(text)))

  const mcp = await mcpCosts(tools.filter(isMcp))
  const skills = skillTexts.flatMap(skillItems)
  const files = (await Promise.all(ruleTexts.map(ruleItems))).flat()
  if (memoryTexts.length) {
    const summary = path.join(vendorConfigHome("codex"), "memories", "memory_summary.md")
    files.push({ name: shortPath(summary), tokens: sum(memoryTexts), path: summary })
  }
  const systemTools = tools.filter((tool) => !isMcp(tool))
  const listed = (key: string, tokens: number, rows: readonly ContextCostItem[]): ContextPart => ({
    key,
    tokens,
    ...(rows.length
      ? {
          items: heaviest(rows)
            .slice(0, MAX_ITEMS)
            .map(({ name, tokens }) => ({ name, tokens })),
        }
      : {}),
    ...(rows.length > MAX_ITEMS ? { itemCount: rows.length } : {}),
  })
  const parts = [
    { key: "system_prompt", tokens: sum(systemTexts) },
    { key: "system_tools", tokens: sum(systemTools.map((tool) => JSON.stringify(tool))) },
    listed(
      "mcp_tools",
      mcp.reduce((total, server) => total + server.tokens, 0),
      mcp,
    ),
    listed("skills", sum(skillTexts), skills),
    listed("memory_files", sum([...ruleTexts, ...memoryTexts]), files),
  ].filter((part) => part.tokens > 0)
  const tokens = parts.reduce((total, part) => total + part.tokens, 0)
  const counted = tokens + prompt - sum(head.late.map((tool) => JSON.stringify(tool)))
  if (counted > head.reported * (1 + TOLERANCE)) return null
  if (!head.hasImage && counted < head.reported * (1 - TOLERANCE)) return null
  const costs = rankCosts([
    ...files.map((item) => ({ kind: "file" as const, ...item })),
    ...mcp,
    ...(skills.length ? [groupCost("skills", skills, sum(skillTexts))] : []),
  ])
  return { parts, costs, tokens }
}

export async function codexContextParts(
  file: string,
  context: number,
): Promise<Pick<EngineContextSnapshot, "context_parts" | "context_parts_estimated" | "context_costs">> {
  let held = known.get(file)
  const size = async () => (await stat(file)).size
  if (!held || (!(await held.reading).settled && held.size !== (await size()))) {
    held = { size: await size(), reading: measure(file).catch(() => ({ fixed: null, settled: true })) }
    known.set(file, held)
    const oldest = known.keys().next().value
    if (known.size > MAX_CACHED && oldest !== undefined) known.delete(oldest)
  }
  const { fixed } = await held.reading
  if (!fixed || fixed.tokens >= context) return {}
  return {
    context_parts: [...fixed.parts, { key: "messages", tokens: context - fixed.tokens }],
    context_parts_estimated: true,
    context_costs: fixed.costs,
  }
}
