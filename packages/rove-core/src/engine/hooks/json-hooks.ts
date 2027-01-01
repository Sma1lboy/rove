import type { EngineActivityKind } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { roveHookInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import {
  type QuoteShellArgvOptions,
  quoteShellArg,
  quoteShellArgv,
} from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import { LEGACY_PRE_RENAME_RUNTIME_NAME as OLD } from "@sma1lboy/rove-daemon/daemon/infra/pre-rename-runtime.ts"

export const ROVE_HOOK_VERSION = 1

export function roveHookArgs(vendor: string): readonly string[] {
  return ["--engine", vendor, "--hook-version", String(ROVE_HOOK_VERSION)]
}

export const GATED_TOOL_VERBS: ReadonlySet<string> = new Set(["tool-pre", "tool-post", "tool-failed"])

export interface HookEventSpec {
  readonly event: string
  readonly matcher?: string
  readonly verb: EngineActivityKind
}

export type HookEditOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly file: string; readonly reason: string }

export type HookSettingsParse =
  | { readonly ok: true; readonly doc: Record<string, unknown> }
  | { readonly ok: false; readonly reason: string }

export function parseHookSettings(raw: string | undefined): HookSettingsParse {
  if (raw === undefined) return { ok: true, doc: {} }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    return { ok: false, reason: `not valid JSON (${err instanceof Error ? err.message : String(err)})` }
  }
  if (!isObject(parsed)) return { ok: false, reason: "top level is not a JSON object" }
  if (parsed.hooks === undefined) return { ok: true, doc: parsed }
  if (!isObject(parsed.hooks)) return { ok: false, reason: '"hooks" is not an object' }
  for (const [event, groups] of Object.entries(parsed.hooks)) {
    if (!Array.isArray(groups)) return { ok: false, reason: `"hooks.${event}" is not an array` }
    const bad = groups.findIndex((group) => !isObject(group) || !Array.isArray(group.hooks))
    if (bad >= 0) return { ok: false, reason: `"hooks.${event}[${bad}]" is not an object with a "hooks" array` }
  }
  return { ok: true, doc: parsed }
}

const HOOK_WORD = String.raw`(?:'(?:[^']|'\\'')*'|"[^"$\x60\\]*"|[A-Za-z0-9_./:=+-]+)`
const HOOK_ARGV = new RegExp(`^${HOOK_WORD}(?:[ \t]+${HOOK_WORD})*$`)

const ONLY_WITH_ROVE = new RegExp(`^command -v ${HOOK_WORD} >/dev/null 2>&1 \\|\\| exit 0; `)

const ROVE_HOOK_FLAGS: Readonly<Record<string, RegExp>> = {
  "--engine": /^[a-z][a-z0-9-]*$/,
  "--hook-version": /^\d+$/,
}

const CLI_ENTRY = new RegExp(`(?:^|/)(?:src|dist)/cli/(?:rove|${OLD})\\.(?:ts|js)$`)

export function isRoveHook(hook: unknown, verbs: readonly string[]): boolean {
  if (!isObject(hook) || typeof hook.command !== "string") return false
  if (hook.type !== undefined && hook.type !== "command") return false
  const command = hook.command.replace(/^[ \t]+|[ \t]+$/g, "").replace(ONLY_WITH_ROVE, "")
  if (HOOK_ARGV.exec(command)?.[0] !== command) return false
  const words = command.match(new RegExp(HOOK_WORD, "g")) ?? []
  const argv = words.map((word) => {
    if (word.startsWith("'")) return word.slice(1, -1).replaceAll("'\\''", "'")
    if (word.startsWith('"')) return word.slice(1, -1)
    return word
  })
  const executable = argv[0]?.split("/").at(-1)
  let offset = 1
  if (executable === "bun" || executable === "node") {
    if (argv[offset] === "--conditions=browser") offset++
    const entry = argv[offset] ?? ""
    if (!CLI_ENTRY.test(entry)) return false
    offset++
  } else if (executable !== "rove" && executable !== OLD) {
    return false
  }
  if (argv[offset] !== "hook" || !verbs.includes(argv[offset + 1])) return false
  const rest = argv.slice(offset + 2)
  for (let i = 0; i < rest.length; i += 2) {
    const value = rest[i + 1]
    const pattern = ROVE_HOOK_FLAGS[rest[i] ?? ""]
    if (!pattern || value === undefined || !pattern.test(value)) return false
  }
  return true
}

export function removeRoveHooks(groups: unknown[], verbs: readonly string[]): unknown[] {
  return groups.flatMap((group) => {
    if (!isObject(group) || !Array.isArray(group.hooks)) return [group]
    const kept = group.hooks.filter((hook) => !isRoveHook(hook, verbs))
    if (kept.length === group.hooks.length) return [group]
    return kept.length > 0 ? [{ ...group, hooks: kept }] : []
  })
}

export function hasRoveActivityHooks(
  current: Record<string, unknown>,
  eventMap: readonly HookEventSpec[],
  is: (command: unknown) => boolean = () => true,
): boolean {
  const verbs = eventMap.map((spec) => spec.verb)
  const hooks = isObject(current.hooks) ? current.hooks : {}
  return Object.values(hooks).some(
    (groups) =>
      Array.isArray(groups) &&
      groups.some(
        (group) =>
          isObject(group) &&
          Array.isArray(group.hooks) &&
          group.hooks.some((hook) => isRoveHook(hook, verbs) && is(hook.command)),
      ),
  )
}

export const staysQuiet = (command: unknown): boolean => typeof command === "string" && ONLY_WITH_ROVE.test(command)

export interface ActivityHookOpts {
  readonly plain?: boolean
  readonly extraArgs?: readonly string[]
  readonly buildFilter?: (spec: HookEventSpec) => boolean
}

export function hookCommandQuoting(platform: NodeJS.Platform = process.platform): QuoteShellArgvOptions {
  return { bareSafe: true, windows: platform === "win32" }
}

export function hookCommand(
  argv: readonly string[],
  opts: { readonly plain?: boolean; readonly platform?: NodeJS.Platform } = {},
): string {
  const quoting = hookCommandQuoting(opts.platform)
  const line = quoteShellArgv(argv, quoting)
  if (opts.plain || quoting.windows) return line
  return `command -v ${quoteShellArg(argv[0] ?? "", quoting)} >/dev/null 2>&1 || exit 0; ${line}`
}

export function buildActivityHooks(
  eventMap: readonly HookEventSpec[],
  inv: readonly string[] = roveHookInvocation(),
  opts: ActivityHookOpts = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const spec of eventMap) {
    if (opts.buildFilter && !opts.buildFilter(spec)) continue
    const { event, matcher, verb } = spec
    const command = hookCommand([...inv, "hook", verb, ...(opts.extraArgs ?? [])], opts)
    const group: Record<string, unknown> = { hooks: [{ type: "command", command }] }
    if (matcher) group.matcher = matcher
    const previous = out[event]
    const groups = Array.isArray(previous) ? previous : []
    groups.push(group)
    out[event] = groups
  }
  return out
}

export function mergeActivityHooks(
  current: Record<string, unknown>,
  install: boolean,
  eventMap: readonly HookEventSpec[],
  inv: readonly string[] = roveHookInvocation(),
  opts: ActivityHookOpts = {},
): Record<string, unknown> {
  const verbs = eventMap.map((spec) => spec.verb)
  const { hooks: rawHooks, ...restSettings } = current
  const hooks: Record<string, unknown> = isObject(rawHooks) ? { ...rawHooks } : {}
  const built = install ? buildActivityHooks(eventMap, inv, opts) : {}
  for (const { event } of eventMap) {
    const groups = hooks[event]
    const prior = Array.isArray(groups) ? groups : []
    const kept = removeRoveHooks(prior, verbs)
    const additions = built[event]
    if (install && Array.isArray(additions)) kept.push(...additions)
    if (kept.length > 0) hooks[event] = kept
    else delete hooks[event]
  }
  return Object.keys(hooks).length > 0 ? { ...current, hooks } : { ...restSettings }
}

const RETIRED_WATCH_EVENT = "PostToolUse"

export function removeWorktreeWatchHook(current: Record<string, unknown>): Record<string, unknown> {
  const { hooks: rawHooks, ...restSettings } = current
  const hooks: Record<string, unknown> = isObject(rawHooks) ? { ...rawHooks } : {}
  const groups = hooks[RETIRED_WATCH_EVENT]
  const prior = Array.isArray(groups) ? groups : []
  const kept = removeRoveHooks(prior, ["worktree-created"])
  if (kept.length > 0) hooks[RETIRED_WATCH_EVENT] = kept
  else delete hooks[RETIRED_WATCH_EVENT]
  return Object.keys(hooks).length > 0 ? { ...current, hooks } : { ...restSettings }
}
