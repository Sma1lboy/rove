import { roveHookInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import { quoteShellArgv } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import {
  type HookEventSpec,
  type HookSettingsParse,
  hookCommandQuoting,
  isRoveHook,
  roveHookArgs,
} from "./json-hooks.ts"

export interface FlatHookFormat {
  readonly vendor: string
  readonly eventMap: readonly HookEventSpec[]
  readonly withType?: boolean
  readonly unversioned?: boolean
}

export function parseFlatHooks(raw: string | undefined): HookSettingsParse {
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
  for (const [event, entries] of Object.entries(parsed.hooks)) {
    if (!Array.isArray(entries)) return { ok: false, reason: `"hooks.${event}" is not an array` }
  }
  return { ok: true, doc: parsed }
}

export function mergeFlatHooks(
  format: FlatHookFormat,
  current: Record<string, unknown>,
  install: boolean,
  inv: readonly string[] = roveHookInvocation(),
): Record<string, unknown> {
  const verbs = format.eventMap.map((spec) => spec.verb)
  const { hooks: rawHooks, ...rest } = current
  const hooks: Record<string, unknown> = isObject(rawHooks) ? { ...rawHooks } : {}
  const quoting = hookCommandQuoting()
  for (const { event, verb } of format.eventMap) {
    const prior = Array.isArray(hooks[event]) ? (hooks[event] as unknown[]) : []
    const kept = prior.filter((entry) => !isRoveHook(entry, verbs))
    if (install) {
      const command = quoteShellArgv([...inv, "hook", verb, ...roveHookArgs(format.vendor)], quoting)
      kept.push(format.withType ? { type: "command", command } : { command })
    }
    if (kept.length > 0) hooks[event] = kept
    else delete hooks[event]
  }
  return format.unversioned ? { ...rest, hooks } : { version: 1, ...rest, hooks }
}
