import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { delimiter, dirname, isAbsolute, join } from "node:path"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { probe } from "@sma1lboy/rove-core/lib/node/process/probe.ts"
import type { EngineModel, ModelAsk } from "../core/registry.ts"

const LIST_TIMEOUT_MS = 15_000

class ListTimedOut extends Error {}

async function stdoutOf(bin: string, args: readonly string[]): Promise<string> {
  const { code, stdout } = await probe(bin, args, LIST_TIMEOUT_MS)
  const command = [bin, ...args].join(" ")
  if (code === null) throw new ListTimedOut(`${command}: timed out`)
  if (code !== 0) throw new Error(`${command}: exit ${code}`)
  return stdout
}

const CACHE_TTL_MS = 15 * 60_000

function binaryKey(bin: string): string {
  const dirs = isAbsolute(bin) ? [""] : (process.env.PATH ?? "").split(delimiter)
  for (const dir of dirs) {
    const candidate = dir ? join(dir, bin) : bin
    try {
      const s = statSync(candidate)
      if (s.isFile()) return `${candidate}:${s.mtimeMs}:${s.size}`
    } catch {}
  }
  return `${bin}:unknown`
}

interface Listed {
  readonly models?: readonly EngineModel[]
  readonly timedOut?: true
}
type Entry = { at?: unknown; models?: unknown; timedOut?: unknown } | undefined

function cacheEntries(): Record<string, Entry> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(roveStateDir(), "model-lists.json"), "utf8"))
    return parsed && typeof parsed === "object" ? (parsed as Record<string, Entry>) : {}
  } catch {
    return {}
  }
}

const modelsIn = (entry: Entry): readonly EngineModel[] | undefined =>
  Array.isArray(entry?.models) ? (entry.models as readonly EngineModel[]) : undefined

function readCache(key: string): Listed | null {
  const hit = cacheEntries()[key]
  if (!hit || typeof hit.at !== "number" || Date.now() - hit.at > CACHE_TTL_MS) return null
  const models = modelsIn(hit)
  if (hit.timedOut === true) return { timedOut: true, models }
  return models ? { models } : null
}

function lastListed(command: string, key: string): readonly EngineModel[] | undefined {
  const all = cacheEntries()
  const older = Object.keys(all).filter((k) => k !== key && k.startsWith(`${command} `))
  const newest = older.sort((a, b) => Number(all[b]?.at) - Number(all[a]?.at))
  return [key, ...newest].map((k) => modelsIn(all[k])).find((models) => models !== undefined && models.length > 0)
}

function writeCache(key: string, listed: Listed): void {
  const path = join(roveStateDir(), "model-lists.json")
  try {
    mkdirSync(dirname(path), { recursive: true })
    const all: Record<string, unknown> = cacheEntries()
    all[key] = { at: Date.now(), ...listed }
    const tmp = `${path}.tmp-${process.pid}`
    writeFileSync(tmp, JSON.stringify(all))
    renameSync(tmp, path)
  } catch {}
}

const asking = new Map<string, Promise<readonly EngineModel[]>>()

async function cachedModelList(
  bin: string,
  args: readonly string[],
  parse: (stdout: string) => readonly EngineModel[],
  ask?: ModelAsk,
): Promise<readonly EngineModel[]> {
  const command = `${bin} ${args.join(" ")}`
  const key = `${command} ${binaryKey(bin)}`
  const kept = lastListed(command, key)
  if (ask === "kept") {
    if (!kept) throw new Error(`${command}: never listed`)
    return kept
  }
  const cached = readCache(key)
  const hit = ask === "again" && (cached?.timedOut || cached?.models?.length === 0) ? null : cached
  if (hit?.models) return hit.models
  if (hit) throw new ListTimedOut(`${command}: timed out earlier`)
  const pending =
    asking.get(key) ??
    stdoutOf(bin, args)
      .then((stdout) => {
        const models = parse(stdout)
        writeCache(key, { models })
        return models
      })
      .catch((err: unknown) => {
        if (!(err instanceof ListTimedOut)) throw err
        writeCache(key, { timedOut: true, models: kept })
        if (!kept) throw err
        return kept
      })
      .finally(() => asking.delete(key))
  asking.set(key, pending)
  return pending
}

export const CLAUDE_MODELS: readonly EngineModel[] = [{ id: "fable" }, { id: "opus" }, { id: "sonnet" }]

export const CODEX_MODELS: readonly EngineModel[] = [
  { id: "gpt-6.3-astra" },
  { id: "gpt-6.2-astra" },
  { id: "gpt-6.2-sol" },
  { id: "gpt-6.1-terra" },
  { id: "gpt-6.1-sol" },
  { id: "gpt-6-astra" },
  { id: "gpt-6-sol" },
  { id: "gpt-6-luna" },
  { id: "gpt-5.6-luna" },
]

export function parseCodexModelCatalog(stdout: string): readonly EngineModel[] {
  const models = (JSON.parse(stdout) as { models?: unknown }).models
  if (!Array.isArray(models)) throw new Error("codex debug models: no `models` array")
  const groups = new Map<string, EngineModel[]>([["", []]])
  for (const m of models as readonly { slug?: unknown; display_name?: unknown; visibility?: unknown }[]) {
    if (typeof m.slug !== "string" || !m.slug || (m.visibility !== undefined && m.visibility !== "list")) continue
    const slash = m.slug.indexOf("/")
    const prefix = slash < 0 ? "" : m.slug.slice(0, slash)
    const label = typeof m.display_name === "string" && m.display_name ? { label: m.display_name } : {}
    groups.set(prefix, [...(groups.get(prefix) ?? []), { id: m.slug, ...label }])
  }
  const out = [...groups.values()].flat()
  if (out.length === 0) throw new Error("codex debug models: empty catalog")
  return out
}

export async function listCodexModels(ask?: ModelAsk): Promise<readonly EngineModel[]> {
  try {
    return await cachedModelList("codex", ["debug", "models"], parseCodexModelCatalog, ask)
  } catch {
    return CODEX_MODELS
  }
}

export function isClaudeFamilyModel(model: string): boolean {
  return /^(claude-|anthropic\/)|^(fable|opus|sonnet|haiku)(\[|$)/i.test(model.trim())
}

export function isOpenAiFamilyModel(model: string): boolean {
  return /^(gpt-|o\d|codex-|openai\/)/i.test(model.trim())
}

export function parsePiModelTable(stdout: string): readonly EngineModel[] {
  const out: EngineModel[] = []
  for (const line of stdout.split("\n")) {
    const cols = line.trim().split(/\s+/)
    if (cols.length < 2) continue
    const [provider, model] = cols as [string, string]
    if (provider === "provider" && model === "model") continue
    out.push({ id: `${provider}/${model}`, label: model })
  }
  return out
}

export async function listPiModels(ask?: ModelAsk): Promise<readonly EngineModel[]> {
  return cachedModelList("pi", ["--list-models"], parsePiModelTable, ask)
}

export function parseOmpModelJson(stdout: string): readonly EngineModel[] {
  const parsed: unknown = JSON.parse(stdout)
  const models = (parsed as { models?: unknown }).models
  if (!Array.isArray(models)) throw new Error("omp models --json: no `models` array")
  const out: EngineModel[] = []
  for (const m of models as readonly { selector?: unknown; name?: unknown }[]) {
    if (typeof m.selector !== "string" || !m.selector) continue
    out.push({ id: m.selector, ...(typeof m.name === "string" && m.name ? { label: m.name } : {}) })
  }
  return out
}

export async function listOmpModels(ask?: ModelAsk): Promise<readonly EngineModel[]> {
  return cachedModelList("omp", ["models", "--json"], parseOmpModelJson, ask)
}

export function parseModelLines(stdout: string): readonly EngineModel[] {
  const out: EngineModel[] = []
  for (const line of stdout.split("\n")) {
    const [id = "", label = ""] = line.split("\t").map((c) => c.trim())
    if (!id || /\s/.test(id)) continue
    out.push({ id, ...(label ? { label } : {}) })
  }
  return out
}

export function listModelLines(
  bin: string,
  args: readonly string[],
): (ask?: ModelAsk) => Promise<readonly EngineModel[]> {
  return (ask) => cachedModelList(bin, args, parseModelLines, ask)
}

export const DEVIN_MODELS: readonly EngineModel[] = [
  { id: "opus" },
  { id: "sonnet" },
  { id: "swe" },
  { id: "codex" },
  { id: "gemini" },
]

export function parseDevinModelJson(stdout: string): readonly EngineModel[] {
  const parsed: unknown = JSON.parse(stdout)
  const list = Array.isArray(parsed) ? parsed : (parsed as { models?: unknown } | null)?.models
  if (!Array.isArray(list)) throw new Error("devin models list: no model array")
  const out: EngineModel[] = []
  for (const m of list as unknown[]) {
    if (typeof m === "string" && m) {
      out.push({ id: m })
      continue
    }
    const o = (m ?? {}) as Record<string, unknown>
    const id = [o.id, o.slug, o.name].find((v): v is string => typeof v === "string" && v.length > 0)
    if (!id) continue
    const label = [o.display_name, o.displayName, o.label, o.name].find(
      (v): v is string => typeof v === "string" && v.length > 0 && v !== id,
    )
    out.push({ id, ...(label ? { label } : {}) })
  }
  if (out.length === 0) throw new Error("devin models list: empty")
  return out
}

export async function listDevinModels(ask?: ModelAsk): Promise<readonly EngineModel[]> {
  try {
    return await cachedModelList("devin", ["models", "list", "--format", "json"], parseDevinModelJson, ask)
  } catch {
    return DEVIN_MODELS
  }
}
