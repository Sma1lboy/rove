import { createHash } from "node:crypto"
import { readFile, realpath, stat } from "node:fs/promises"
import path from "node:path"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { ContextCost, ContextPart } from "@sma1lboy/rove-core/types/engine.ts"
import { claudeGlobalConfigPath, userHome, vendorConfigHome } from "../../core/vendor-home.ts"
import { findClaudeBinary } from "./binary.ts"

const UNSETTLED_MS = 5 * 60_000
const MAX_KEPT = 64

export interface McpReading {
  readonly parts: readonly ContextPart[]
  readonly costs: readonly ContextCost[]
  readonly settled: boolean
}

export interface McpPlace {
  readonly cwd: string
  readonly model?: string
}

type Kept = McpReading & { readonly config: string; readonly at: number }

const kept = new Map<string, Kept>()
const digests = new Map<string, { readonly stamp: string; readonly digest: string }>()
const placeOf = ({ cwd, model }: McpPlace): string => `${cwd}\0${model ?? ""}`

const filled = (value: unknown): boolean =>
  Array.isArray(value) ? value.length > 0 : isObject(value) ? Object.keys(value).length > 0 : value !== undefined

const mcpKeys = (config: Record<string, unknown>): [string, unknown][] =>
  Object.entries(config)
    .filter(([key, value]) => /mcp|enabledPlugins|^env$|claudeAiConnectors/i.test(key) && filled(value))
    .sort(([a], [b]) => a.localeCompare(b))

function mcpPartOf(raw: string): string {
  const config: unknown = JSON.parse(raw)
  if (!isObject(config)) return raw
  const projects = isObject(config.projects) ? Object.entries(config.projects) : []
  const local = projects
    .map(([dir, project]) => [dir, isObject(project) ? mcpKeys(project) : []] as const)
    .filter(([, keys]) => keys.length > 0)
    .sort(([a], [b]) => a.localeCompare(b))
  return JSON.stringify([mcpKeys(config), local])
}

async function digestOf(file: string, pick: (raw: string) => string): Promise<string> {
  const at = await stat(file).catch(() => null)
  if (!at?.isFile()) return ""
  const stamp = `${at.ino} ${at.size} ${at.mtimeMs} ${at.ctimeMs}`
  const known = digests.get(file)
  if (known?.stamp === stamp) return known.digest
  const raw = await readFile(file, "utf8").catch(() => "")
  let text = raw
  try {
    text = pick(raw)
  } catch {}
  const digest = createHash("sha256").update(text).digest("hex")
  digests.set(file, { stamp, digest })
  return digest
}

async function binaryStamp(): Promise<string> {
  const file = await findClaudeBinary()
    .then((found) => realpath(found))
    .catch(() => "")
  const at = file ? await stat(file).catch(() => null) : null
  return `${file} ${at?.size} ${at?.mtimeMs}`
}

async function mcpConfig(cwd: string): Promise<string> {
  const home = vendorConfigHome("claude")
  const same = (raw: string): string => raw
  const above: string[] = []
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    above.push(path.join(dir, ".mcp.json"))
    if (path.dirname(dir) === dir) break
  }
  const parts = await Promise.all([
    binaryStamp(),
    digestOf(
      claudeGlobalConfigPath((key) => process.env[key], userHome()),
      mcpPartOf,
    ),
    digestOf(path.join(home, "plugins", "installed_plugins.json"), same),
    ...[
      path.join(home, "settings.json"),
      ...["settings.json", "settings.local.json"].map((f) => path.join(cwd, ".claude", f)),
    ].map((file) => digestOf(file, mcpPartOf)),
    ...above.map((file) => digestOf(file, same)),
  ])
  return parts.join("\n")
}

export async function readMcp(place: McpPlace): Promise<McpReading | undefined> {
  const found = kept.get(placeOf(place))
  if (!found) return undefined
  if (!found.settled && Date.now() - found.at >= UNSETTLED_MS) return undefined
  return found.config === (await mcpConfig(place.cwd)) ? found : undefined
}

export async function measureMcp<T>(place: McpPlace, measure: () => Promise<T>, read: (value: T) => McpReading | null) {
  const config = await mcpConfig(place.cwd)
  const value = await measure()
  const reading = read(value)
  if (!reading) return value
  kept.delete(placeOf(place))
  kept.set(placeOf(place), { ...reading, config, at: Date.now() })
  const oldest = kept.keys().next().value
  if (kept.size > MAX_KEPT && oldest !== undefined) kept.delete(oldest)
  return value
}
