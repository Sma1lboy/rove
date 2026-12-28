import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { delimiter, dirname, isAbsolute, join } from "node:path"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { probe } from "@sma1lboy/rove-core/lib/node/process/probe.ts"
import type { EngineModel } from "../core/registry.ts"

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

type Listed = { readonly models: readonly EngineModel[] } | { readonly timedOut: true }

function readCache(key: string): Listed | null {
  try {
    const parsed = JSON.parse(readFileSync(join(roveStateDir(), "model-lists.json"), "utf8")) as Record<
      string,
      { at?: unknown; models?: unknown; timedOut?: unknown } | undefined
    >
    const hit = parsed[key]
    if (!hit || typeof hit.at !== "number" || Date.now() - hit.at > CACHE_TTL_MS) return null
    if (hit.timedOut === true) return { timedOut: true }
    return Array.isArray(hit.models) ? { models: hit.models as readonly EngineModel[] } : null
  } catch {
    return null
  }
}

function writeCache(key: string, listed: Listed): void {
  const path = join(roveStateDir(), "model-lists.json")
  try {
    mkdirSync(dirname(path), { recursive: true })
    let all: Record<string, unknown> = {}
    try {
      const parsed: unknown = JSON.parse(readFileSync(path, "utf8"))
      if (parsed && typeof parsed === "object") all = parsed as Record<string, unknown>
    } catch {}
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
  again = false,
): Promise<readonly EngineModel[]> {
  const command = `${bin} ${args.join(" ")}`
  const key = `${command} ${binaryKey(bin)}`
  const kept = readCache(key)
  const hit = again && kept && ("timedOut" in kept || kept.models.length === 0) ? null : kept
  if (hit && "timedOut" in hit) throw new ListTimedOut(`${command}: timed out earlier`)
  if (hit) return hit.models
  const pending =
    asking.get(key) ??
    stdoutOf(bin, args)
      .then((stdout) => {
        const models = parse(stdout)
        writeCache(key, { models })
        return models
      })
      .catch((err: unknown) => {
        if (err instanceof ListTimedOut) writeCache(key, { timedOut: true })
        throw err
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

export async function listCodexModels(again?: boolean): Promise<readonly EngineModel[]> {
  try {
    return await cachedModelList("codex", ["debug", "models"], parseCodexModelCatalog, again)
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

export async function listPiModels(again?: boolean): Promise<readonly EngineModel[]> {
  return cachedModelList("pi", ["--list-models"], parsePiModelTable, again)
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

export async function listOmpModels(again?: boolean): Promise<readonly EngineModel[]> {
  return cachedModelList("omp", ["models", "--json"], parseOmpModelJson, again)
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
): (again?: boolean) => Promise<readonly EngineModel[]> {
  return (again) => cachedModelList(bin, args, parseModelLines, again)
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

export async function listDevinModels(again?: boolean): Promise<readonly EngineModel[]> {
  try {
    return await cachedModelList("devin", ["models", "list", "--format", "json"], parseDevinModelJson, again)
  } catch {
    return DEVIN_MODELS
  }
}
