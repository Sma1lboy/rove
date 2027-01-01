import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { whichNow } from "@sma1lboy/rove-core/lib/node/process/which.ts"
import { ROVE_STATE_DIR_BASENAME } from "@sma1lboy/rove-daemon/compat-env.ts"
import {
  AUTOMATION_EVENT_KINDS,
  type AutomationEventTrigger,
  PRECHECK_FIRE_ON,
  type PrecheckFireOn,
  isAutomationEventKind,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { resolveDaemonHomeDir } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { BUILTIN_MODS, isBuiltinModId, isBuiltinModInstalled } from "@sma1lboy/rove-daemon/mods/builtin-mods.ts"
import { loadModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"

export const PACKAGE_ROUTINES_MAX = 5
const TEXT_MAX = 8000

export interface PackageRoutine {
  readonly name: string
  readonly schedule?: string
  readonly events?: readonly AutomationEventTrigger[]
  readonly prompt: string
  readonly precheck?: string
  readonly fireOn?: Exclude<PrecheckFireOn, "pass">
}

export interface PackageRequires {
  readonly connectors: readonly Connector[]
  readonly mods: readonly string[]
  readonly cli: readonly string[]
}

const CONNECTORS = {
  github: { label: "GitHub", fix: "gh auth login" },
  lark: { label: "Lark", fix: "rove lark connect" },
  weixin: { label: "WeChat", fix: "rove weixin login" },
} as const
type Connector = keyof typeof CONNECTORS

const MOD_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/
const CLI_NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/
const CRON = /^\S+( \S+){4}$/

const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.trim() !== "" && v.length <= max

export function packageRoutines(raw: unknown): PackageRoutine[] | string {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > PACKAGE_ROUTINES_MAX)
    return `\`routines\` must be a list of at most ${PACKAGE_ROUTINES_MAX}`
  const out: PackageRoutine[] = []
  for (const [i, r] of raw.entries()) {
    const at = `\`routines[${i}]\``
    if (!r || typeof r !== "object") return `${at} must be an object`
    const { name, schedule, events, eventFilter, prompt, precheck, fireOn } = r as Record<string, unknown>
    if (!isText(name, 80)) return `${at}.name must be text of at most 80 characters`
    if (schedule !== undefined && (typeof schedule !== "string" || !CRON.test(schedule.trim())))
      return `${at}.schedule must be a five-field cron line`
    const triggers = packageEvents(events, eventFilter)
    if (typeof triggers === "string") return `${at}.${triggers}`
    if (schedule === undefined && !triggers.length) return `${at} needs a \`schedule\`, \`events\`, or both`
    if (!isText(prompt, TEXT_MAX)) return `${at}.prompt must be text of at most ${TEXT_MAX} characters`
    if (precheck !== undefined && !isText(precheck, 2000)) return `${at}.precheck must be a shell command`
    if (fireOn !== undefined && !(PRECHECK_FIRE_ON as readonly unknown[]).includes(fireOn))
      return `${at}.fireOn must be one of ${PRECHECK_FIRE_ON.join(", ")}`
    if (fireOn !== undefined && precheck === undefined) return `${at}.fireOn needs a \`precheck\``
    out.push({
      name: name.trim(),
      ...(typeof schedule === "string" ? { schedule: schedule.trim() } : {}),
      ...(triggers.length ? { events: triggers } : {}),
      prompt,
      ...(precheck ? { precheck } : {}),
      ...(fireOn && fireOn !== "pass" ? { fireOn: fireOn as Exclude<PrecheckFireOn, "pass"> } : {}),
    })
  }
  return out
}

function packageEvents(events: unknown, filter: unknown): AutomationEventTrigger[] | string {
  if (events === undefined) return filter === undefined ? [] : "eventFilter needs `events`"
  const kinds = AUTOMATION_EVENT_KINDS.join(", ")
  if (!Array.isArray(events) || !events.length || !events.every(isAutomationEventKind))
    return `events must list event kinds (${kinds})`
  if (filter === undefined) return [...new Set(events)].map((kind) => ({ kind }))
  if (!filter || typeof filter !== "object" || Array.isArray(filter))
    return "eventFilter must be { branch?, name?, action? }"
  const { branch, name, action } = filter as Record<string, unknown>
  if (![branch, name, action].every((v) => v === undefined || isText(v, 200)))
    return "eventFilter values must be text of at most 200 characters"
  const f = {
    ...(branch ? { branch: (branch as string).trim() } : {}),
    ...(name ? { event: (name as string).trim() } : {}),
    ...(action ? { action: (action as string).trim() } : {}),
  }
  return [...new Set(events)].map((kind) => (Object.keys(f).length ? { kind, filter: f } : { kind }))
}

export function packageRequires(raw: unknown): PackageRequires | string {
  if (raw === undefined) return { connectors: [], mods: [], cli: [] }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "`requires` must be an object"
  const { connectors = [], mods = [], cli = [] } = raw as Record<string, unknown>
  const list = (v: unknown, ok: (s: string) => boolean): v is string[] =>
    Array.isArray(v) && v.length <= 20 && v.every((s) => typeof s === "string" && ok(s))
  if (!list(connectors, (s) => s in CONNECTORS))
    return `\`requires.connectors\` takes ${Object.keys(CONNECTORS).join(", ")}`
  if (!list(mods, (s) => MOD_ID.test(s))) return "`requires.mods` must list mod ids"
  if (!list(cli, (s) => CLI_NAME.test(s))) return "`requires.cli` must list command names"
  return { connectors: connectors as Connector[], mods, cli }
}

export const requirementChecks = {
  connector(id: Connector): boolean {
    if (id === "github") return spawnSync("gh", ["auth", "status"], { stdio: "ignore" }).status === 0
    const state = join(resolveDaemonHomeDir(), ROVE_STATE_DIR_BASENAME, id)
    return existsSync(join(state, id === "lark" ? "config.json" : "account.json"))
  },
  mod(id: string): boolean {
    if (isBuiltinModId(id)) return isBuiltinModInstalled(id)
    return loadModRegistry().mods.some((m) => m.id === id && m.enabled)
  },
  cli: (name: string): boolean => Boolean(whichNow(name)),
}

export function missingRequirements(req: PackageRequires, has = requirementChecks): string[] {
  return [
    ...req.connectors
      .filter((id) => !has.connector(id))
      .map((id) => `${CONNECTORS[id].label} is not connected (\`${CONNECTORS[id].fix}\`)`),
    ...req.mods
      .filter((id) => !has.mod(id))
      .map((id) => {
        const builtin = BUILTIN_MODS.find((m) => m.id === id)
        return builtin
          ? `the ${builtin.name} mod is not installed (\`rove mod install ${id}\`)`
          : `the mod \`${id}\` is not installed or is turned off`
      }),
    ...req.cli.filter((name) => !has.cli(name)).map((name) => `\`${name}\` is not on PATH`),
  ]
}
