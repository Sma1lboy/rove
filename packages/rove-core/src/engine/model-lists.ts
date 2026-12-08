import { execFile } from "node:child_process"
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { delimiter, dirname, isAbsolute, join } from "node:path"
import { promisify } from "node:util"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import type { EngineModel } from "./registry.ts"

const run = promisify(execFile)

const LIST_TIMEOUT_MS = 15_000

async function stdoutOf(bin: string, args: readonly string[]): Promise<string> {
  const { stdout } = await run(bin, [...args], { encoding: "utf8", timeout: LIST_TIMEOUT_MS, maxBuffer: 4 << 20 })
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

function readCache(key: string): readonly EngineModel[] | null {
  try {
    const parsed = JSON.parse(readFileSync(join(roveStateDir(), "model-lists.json"), "utf8")) as Record<
      string,
      { at?: unknown; models?: unknown } | undefined
    >
    const hit = parsed[key]
    if (!hit || typeof hit.at !== "number" || Date.now() - hit.at > CACHE_TTL_MS) return null
    return Array.isArray(hit.models) ? (hit.models as readonly EngineModel[]) : null
  } catch {
    return null
  }
}

function writeCache(key: string, models: readonly EngineModel[]): void {
  const path = join(roveStateDir(), "model-lists.json")
  try {
    mkdirSync(dirname(path), { recursive: true })
    let all: Record<string, unknown> = {}
    try {
      const parsed: unknown = JSON.parse(readFileSync(path, "utf8"))
      if (parsed && typeof parsed === "object") all = parsed as Record<string, unknown>
    } catch {}
    all[key] = { at: Date.now(), models }
    const tmp = `${path}.tmp-${process.pid}`
    writeFileSync(tmp, JSON.stringify(all))
    renameSync(tmp, path)
  } catch {}
}

async function cachedModelList(
  bin: string,
  args: readonly string[],
  parse: (stdout: string) => readonly EngineModel[],
): Promise<readonly EngineModel[]> {
  const key = `${bin} ${args.join(" ")} ${binaryKey(bin)}`
  const hit = readCache(key)
  if (hit) return hit
  const models = parse(await stdoutOf(bin, args))
  writeCache(key, models)
  return models
}

export const CLAUDE_MODELS: readonly EngineModel[] = [{ id: "fable" }, { id: "opus" }, { id: "sonnet" }]

export const CODEX_MODELS: readonly EngineModel[] = [
  { id: "gpt-6-astra" },
  { id: "gpt-5.6-luna" },
  { id: "gpt-5.6-sol" },
  { id: "gpt-5.5" },
]

export function isClaudeAliasModel(model: string): boolean {
  return /^anthropic\/|^(fable|opus|sonnet|haiku)(\[|$)/i.test(model.trim())
}

export function isClaudeFamilyModel(model: string): boolean {
  return /^claude-/i.test(model.trim()) || isClaudeAliasModel(model)
}

export function isOpenAiFamilyModel(model: string): boolean {
  return /^(gpt-|o\d|codex-|openai\/)/i.test(model.trim())
}

export function isGeminiFamilyModel(model: string): boolean {
  return /^(gemini-|google\/gemini-)/i.test(model.trim())
}

export const FOREIGN_MODELS = {
  claude: (model: string) => isOpenAiFamilyModel(model) || isGeminiFamilyModel(model),
  codex: (model: string) => isClaudeFamilyModel(model) || isGeminiFamilyModel(model),
  kimi: (model: string) => isClaudeFamilyModel(model) || isOpenAiFamilyModel(model) || isGeminiFamilyModel(model),
  gemini: (model: string) => isClaudeFamilyModel(model) || isOpenAiFamilyModel(model),
  antigravity: (model: string) => isOpenAiFamilyModel(model) || isClaudeAliasModel(model),
} as const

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

export async function listPiModels(): Promise<readonly EngineModel[]> {
  return cachedModelList("pi", ["--list-models"], parsePiModelTable)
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

export async function listOmpModels(): Promise<readonly EngineModel[]> {
  return cachedModelList("omp", ["models", "--json"], parseOmpModelJson)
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

export function listModelLines(bin: string, args: readonly string[]): () => Promise<readonly EngineModel[]> {
  return () => cachedModelList(bin, args, parseModelLines)
}
