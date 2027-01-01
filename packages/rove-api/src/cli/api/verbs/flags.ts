import { readFileSync } from "node:fs"
import { isAbsolute, resolve } from "node:path"
import { withoutTags } from "@sma1lboy/rove-core/cards/react.ts"
import { knownRegisteredEngineIds } from "@sma1lboy/rove-core/engine/routing/mod-engine-ids.ts"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { parseBoolLiteral } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { isRemoteRepoKey } from "@sma1lboy/rove-core/state/repos/remote-repos.ts"
import { ALL_VENDORS, type VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import {
  type ApiCaller,
  ApiError,
  type FlagSpec,
  type Flags,
  type ParsedArgs,
  type VerbSpec,
  cliCaller,
  helpStep,
} from "./types.ts"

export const FANOUT_CAP = 10

function parsePositiveInt(raw: string): number | undefined {
  if (!/^\d+$/.test(raw.trim())) return undefined
  const n = Number.parseInt(raw, 10)
  return Number.isSafeInteger(n) && n > 0 ? n : undefined
}

function parseNonNegativeInt(raw: string): number | undefined {
  if (!/^\d+$/.test(raw.trim())) return undefined
  const n = Number.parseInt(raw, 10)
  return Number.isSafeInteger(n) && n >= 0 ? n : undefined
}

const FANOUT_STEP = helpStep("add")

export const F = {
  repo: (required = true): FlagSpec => ({
    name: "repo",
    type: "string",
    required,
    placeholder: "PATH",
    description: "Repo root (git toplevel). Relative paths resolve against $PWD.",
  }),
  taskId: (required = true): FlagSpec => ({
    name: "task-id",
    type: "string",
    required,
    placeholder: "ID",
    description: "Target task id (from `list` / `add`).",
  }),
  taskIds: (description = "Comma-separated task ids."): FlagSpec => ({
    name: "task-ids",
    type: "csv",
    placeholder: "a,b,c",
    description,
  }),
  vendor: (): FlagSpec => ({
    name: "vendor",
    type: "enum",
    values: ALL_VENDORS,
    placeholder: "V",
    description: "Engine vendor for the task.",
  }),
  command: (): FlagSpec => ({
    name: "command",
    type: "string",
    placeholder: "CMD",
    description:
      "Engine launch command, verbatim — an engine id from `engine-list` (e.g. claude) or a full command line (e.g. 'codex --search'). Unvalidated: probe an unfamiliar engine's flags with `<cmd> --help` first. Omitted = the repo's default engine.",
  }),
  title: (): FlagSpec => ({ name: "title", type: "string", placeholder: "T", description: "Human task title." }),
  prompt: (required: boolean, desc: string): FlagSpec => ({
    name: "prompt",
    type: "string",
    required,
    placeholder: "TEXT",
    description: required ? `${desc} Required unless --prompt-file is given.` : desc,
  }),
  promptFile: (): FlagSpec => ({
    name: "prompt-file",
    type: "string",
    file: "sent",
    placeholder: "PATH",
    description:
      "Read the prompt from this file instead of --prompt (`-` = stdin). Use it whenever the text has backticks, $vars, or quotes you don't want the shell to touch. Exactly one of --prompt / --prompt-file.",
  }),
}

export const REPEAT_SEP = "\u0000"

export const WEB_URL = /^https?:\/\//i

function setFlag(flags: Map<string, string>, key: string, value: string, repeatable: ReadonlySet<string>): void {
  const prev = flags.get(key)
  flags.set(key, repeatable.has(key) && prev !== undefined ? `${prev}${REPEAT_SEP}${value}` : value)
}

const GLOBAL_FLAG_NAMES = new Set(["pretty", "help", "envelope", "machine"])
const FLAG_TOKEN_RE = /^--[a-z][a-z0-9-]*(?:=.*)?$/i

function isMissingValueToken(next: string | undefined, knownFlags?: ReadonlySet<string>): boolean {
  if (next === undefined) return true
  if (!FLAG_TOKEN_RE.test(next)) return false
  if (!knownFlags) return true
  const eq = next.indexOf("=")
  const name = eq === -1 ? next.slice(2) : next.slice(2, eq)
  return knownFlags.has(name) || GLOBAL_FLAG_NAMES.has(name)
}

function parseGlobalBool(key: string, value: string): boolean {
  const parsed = parseBoolLiteral(value)
  if (parsed === undefined) {
    throw new ApiError(`--${key} must be a boolean (true/false)`, "BAD_FLAG")
  }
  return parsed
}

export function parseFlags(
  argv: readonly string[],
  booleanFlags: ReadonlySet<string> = new Set(),
  repeatableFlags: ReadonlySet<string> = new Set(),
  knownFlags?: ReadonlySet<string>,
): ParsedArgs {
  const flags = new Map<string, string>()
  let pretty = false
  let help = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith("--") && arg !== "-h") {
      throw new ApiError(`unexpected positional arg: ${arg}`, "BAD_FLAG")
    }
    if (arg === "-h") {
      help = true
      continue
    }
    const eq = arg.indexOf("=")
    if (eq !== -1) {
      const key = arg.slice(2, eq)
      const value = arg.slice(eq + 1)
      if (key === "envelope") {
        parseGlobalBool(key, value)
        continue
      }
      if (key === "pretty") pretty = parseGlobalBool(key, value)
      else if (key === "help") help = parseGlobalBool(key, value)
      else setFlag(flags, key, value, repeatableFlags)
      continue
    }
    const key = arg.slice(2)
    if (key === "envelope") {
      const next = argv[i + 1]
      if (next !== undefined && parseBoolLiteral(next) !== undefined) i += 1
      continue
    }
    if (key === "pretty") {
      pretty = true
      continue
    }
    if (key === "help") {
      help = true
      continue
    }
    if (booleanFlags.has(key)) {
      const next = argv[i + 1]
      if (next !== undefined && parseBoolLiteral(next) !== undefined) {
        flags.set(key, next)
        i += 1
      } else {
        flags.set(key, "true")
      }
      continue
    }
    const next = argv[i + 1]
    if (isMissingValueToken(next, knownFlags)) {
      throw new ApiError(`flag --${key} requires a value`, "BAD_FLAG")
    }
    setFlag(flags, key, next as string, repeatableFlags)
    i += 1
  }
  return { flags, pretty, help }
}

const RETIRED_FLAGS: Readonly<Record<string, string>> = {
  "add --tier":
    "--tier was removed: name the engine yourself with --command, --model and --effort (`rove api engine-list` shows what each engine takes)",
}

const TARGET_FLAGS: Readonly<Record<string, string>> = {
  "task-id": "a session's id (`list` shows them)",
  "task-ids": "session ids separated by commas (`list` shows them)",
  group: "the groupId that `add --count` returned",
  tab: "a tab id like tab-2 (`get-task` shows them)",
}

export function validateAgainstSpec(verb: VerbSpec, flags: Flags): void {
  const known = new Set(verb.flags.map((f) => f.name))
  for (const key of flags.keys()) {
    if (!known.has(key)) {
      throw new ApiError(
        RETIRED_FLAGS[`${verb.name} --${key}`] ?? `unknown flag --${key} for "${verb.name}"`,
        "BAD_FLAG",
        helpStep(verb.name),
      )
    }
  }
  for (const [name, want] of Object.entries(TARGET_FLAGS)) {
    if (flags.get(name) === "")
      throw new ApiError(
        `--${name} is empty (an unset variable?), so nothing was done: pass ${want}`,
        "MISSING_FLAG",
        name === "tab" ? helpStep(verb.name) : { nextCommandArgs: ["api", "list"] },
      )
  }
  for (const f of verb.flags) {
    const satisfied =
      flags.get(f.name) ||
      (f.emptyOk && flags.has(f.name)) ||
      (f.name === "prompt" && flags.get("prompt-file")) ||
      (verb.name === "add" &&
        f.name === "repo" &&
        (flags.get("fork") || flags.get("no-worktree") || flags.get("isolate-in") || flags.get("handoff-from")))
    if (f.required && !satisfied)
      throw new ApiError(`--${f.name} is required for "${verb.name}"`, "MISSING_FLAG", helpStep(verb.name))
    if (f.type === "bool") {
      const raw = flags.get(f.name)
      if (raw !== undefined && parseBoolLiteral(raw) === undefined) {
        throw new ApiError(`--${f.name} must be a boolean (true/false)`, "BAD_FLAG", helpStep(verb.name))
      }
    }
    if (f.type === "enum" && f.values) {
      const raw = flags.get(f.name)
      if (raw !== undefined && !f.values.includes(raw)) {
        if (f.name === "vendor" && knownRegisteredEngineIds().includes(raw)) continue
        throw new ApiError(`--${f.name} must be one of ${f.values.join(", ")}`, "BAD_FLAG", helpStep(verb.name))
      }
    }
    if (f.type === "int") {
      const raw = flags.get(f.name)
      if (raw !== undefined && parsePositiveInt(raw) === undefined)
        throw new ApiError(`--${f.name} must be a positive integer`, "BAD_FLAG")
    }
    if (f.type === "uint") {
      const raw = flags.get(f.name)
      if (raw !== undefined && parseNonNegativeInt(raw) === undefined)
        throw new ApiError(`--${f.name} must be a non-negative integer`, "BAD_FLAG")
    }
  }
}

export class VerbArgs {
  constructor(
    private readonly verb: VerbSpec,
    private readonly flags: Flags,
    private readonly caller: ApiCaller = cliCaller(),
  ) {}

  readonly sent = new Map<string, string>()

  readSent(path: string): string {
    const text = this.sent.get(path)
    if (text !== undefined) return text
    if (this.caller.insideWorktree !== undefined) throw new Error("this caller may not read it")
    return readFileSync(path, "utf8")
  }

  private resolvePath(name: string, raw: string): string {
    const expanded = expandTilde(raw)
    if (isAbsolute(expanded)) return expanded
    if (this.caller.cwd === undefined) {
      throw new ApiError(`--${name} must be an absolute path: this caller has no working directory`, "BAD_FLAG")
    }
    return resolve(this.caller.cwd, expanded)
  }

  private spec(name: string): FlagSpec {
    const f = this.verb.flags.find((s) => s.name === name)
    if (!f) throw new Error(`internal: --${name} is not declared on verb "${this.verb.name}"`)
    return f
  }

  str(name: string): string | undefined {
    this.spec(name)
    const v = this.flags.get(name)
    return v && v.length > 0 ? v : undefined
  }

  files(from: true | "folder" | "sent"): string[] {
    return this.verb.flags.flatMap((f) => {
      if (f.file !== from && !(from === "sent" && f.file === "sent-or-url")) return []
      const value = this.str(f.name)
      const values = f.repeatable ? this.list(f.name) : value === undefined ? [] : [value]
      return f.file === "sent-or-url" ? values.filter((v) => !WEB_URL.test(v)) : values
    })
  }

  targetTask(): string | undefined {
    return this.verb.flags.some((f) => f.name === "task-id") ? this.str("task-id") : undefined
  }

  raw(name: string): string | undefined {
    this.spec(name)
    return this.flags.get(name)
  }

  present(name: string): boolean {
    this.spec(name)
    return this.flags.get(name) !== undefined
  }

  list(name: string): string[] {
    const f = this.spec(name)
    if (!f.repeatable) throw new Error(`internal: --${name} is not repeatable on verb "${this.verb.name}"`)
    const raw = this.flags.get(name)
    return raw === undefined ? [] : raw.split(REPEAT_SEP).filter((v) => v.length > 0)
  }

  promptText(): string | undefined {
    if (this.promptMemo !== undefined) return this.promptMemo.value
    const said = this.readPromptText()
    const value = said && withoutTags(said)
    this.promptMemo = { value }
    return value
  }

  private promptMemo: { value: string | undefined } | undefined

  private readPromptText(): string | undefined {
    const inline = this.verb.flags.some((f) => f.name === "prompt") ? this.str("prompt") : undefined
    const file = this.str("prompt-file")
    if (inline !== undefined && file !== undefined) {
      throw new ApiError("pass --prompt or --prompt-file, not both", "BAD_FLAG", helpStep(this.verb.name))
    }
    if (file === undefined) return inline
    if (file === "-" && !this.caller.cli) {
      throw new ApiError("--prompt-file - reads stdin, which this caller cannot send; pass --prompt", "BAD_FLAG")
    }
    let text: string
    try {
      text = file === "-" ? readFileSync(0, "utf8") : this.readSent(this.resolvePath("prompt-file", file))
    } catch (err) {
      throw new ApiError(`cannot read --prompt-file ${file}: ${errorMessage(err)}`, "BAD_FLAG")
    }
    if (text.trim().length === 0) throw new ApiError(`--prompt-file ${file} is empty`, "BAD_FLAG")
    return text
  }

  retryWith(name: string, value: string): string[] {
    const stdin = this.flags.get("prompt-file") === "-" ? this.promptText() : undefined
    const kept = [...this.flags].filter(([key]) => key !== name && !(key === "prompt-file" && stdin !== undefined))
    return [
      "api",
      this.verb.name,
      ...kept.flatMap(([key, raw]) => raw.split(REPEAT_SEP).map((part) => `--${key}=${part}`)),
      ...(stdin === undefined ? [] : [`--prompt=${stdin}`]),
      `--${name}=${value}`,
    ]
  }

  require(name: string): string {
    const v = this.str(name)
    if (v === undefined) throw new ApiError(`--${name} is required`, "MISSING_FLAG")
    return v
  }

  enumOf<T extends string>(name: string): T | undefined {
    const f = this.spec(name)
    const v = this.str(name)
    if (v === undefined) return undefined
    if (f.values && !f.values.includes(v)) {
      throw new ApiError(`--${name} must be one of ${f.values.join(", ")}`, "BAD_FLAG", helpStep(this.verb.name))
    }
    return v as T
  }

  requireEnum<T extends string>(name: string): T {
    this.require(name)
    return this.enumOf<T>(name) as T
  }

  vendor(): VendorId | undefined {
    const value = this.str("vendor")
    if (value === undefined) return undefined
    const builtins = this.spec("vendor").values ?? ALL_VENDORS
    if (builtins.includes(value)) return value as VendorId
    if (knownRegisteredEngineIds().includes(value)) return value as VendorId
    throw new ApiError(
      `--vendor must be a built-in (${builtins.join(", ")}) or a registered engine id — see \`engine-list\``,
      "BAD_FLAG",
      helpStep(this.verb.name),
    )
  }

  bool(name: string): boolean | undefined {
    this.spec(name)
    const raw = this.str(name)
    if (raw === undefined) return undefined
    const value = parseBoolLiteral(raw)
    if (value === undefined) throw new ApiError(`--${name} must be a boolean (true/false)`, "BAD_FLAG")
    return value
  }

  int(name: string): number | undefined {
    this.spec(name)
    const raw = this.str(name)
    if (raw === undefined) return undefined
    const n = parsePositiveInt(raw)
    if (n === undefined) throw new ApiError(`--${name} must be a positive integer`, "BAD_FLAG")
    return n
  }

  nonNegativeInt(name: string): number | undefined {
    this.spec(name)
    const raw = this.str(name)
    if (raw === undefined) return undefined
    const n = parseNonNegativeInt(raw)
    if (n === undefined) throw new ApiError(`--${name} must be a non-negative integer`, "BAD_FLAG")
    return n
  }

  path(name: string): string | undefined {
    const v = this.str(name)
    return v === undefined ? undefined : this.resolvePath(name, v)
  }

  requirePath(name: string): string {
    return this.resolvePath(name, this.require(name))
  }

  requireRepo(name: string): string {
    return this.repoPath(name, this.require(name))
  }

  repoPath(name: string, raw: string): string {
    return isRemoteRepoKey(raw) ? raw : this.resolvePath(name, raw)
  }
}

export function parseAgentsSpec(spec: string): VendorId[] {
  const out: VendorId[] = []
  for (const part of spec.split(",")) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const colon = trimmed.indexOf(":")
    if (colon === -1) throw new ApiError(`--agents entry "${trimmed}" must be engine:count`, "BAD_FLAG", FANOUT_STEP)
    const vendor = trimmed.slice(0, colon)
    if (!ALL_VENDORS.includes(vendor as VendorId) && !knownRegisteredEngineIds().includes(vendor)) {
      throw new ApiError(
        `--agents engine "${vendor}" must be a built-in (${ALL_VENDORS.join(", ")}) or a registered engine id — see \`engine-list\``,
        "BAD_FLAG",
        FANOUT_STEP,
      )
    }
    const count = parsePositiveInt(trimmed.slice(colon + 1))
    if (count === undefined) {
      throw new ApiError(`--agents count for "${vendor}" must be a positive integer`, "BAD_FLAG", FANOUT_STEP)
    }
    if (out.length + count > FANOUT_CAP) {
      throw new ApiError(
        `--agents requests ${out.length + count} agents, exceeds the cap of ${FANOUT_CAP}`,
        "BAD_FLAG",
        FANOUT_STEP,
      )
    }
    for (let i = 0; i < count; i++) out.push(vendor as VendorId)
  }
  if (out.length === 0)
    throw new ApiError('--agents specified no agents (e.g. "claude:2,codex:1")', "BAD_FLAG", FANOUT_STEP)
  return out
}

export function buildCountPlan(count: number, vendor: VendorId): VendorId[] {
  if (count > FANOUT_CAP) {
    throw new ApiError(
      `--count ${count} exceeds the parallel cap of ${FANOUT_CAP} — spawn in batches`,
      "BAD_FLAG",
      FANOUT_STEP,
    )
  }
  return new Array<VendorId>(count).fill(vendor)
}
