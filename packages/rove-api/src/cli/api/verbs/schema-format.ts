import { registeredEngineIds } from "@sma1lboy/rove-core/engine/routing/mod-engines.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { ROVE_API_VERSION } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { isBuiltinModInstalled } from "@sma1lboy/rove-daemon/mods/builtin-mods.ts"
import {
  ApiError,
  type FlagSpec,
  GROUP_MOD,
  VERB_ALIASES,
  type VerbGroup,
  type VerbSpec,
  requireVerbInstalled,
  verbBrief,
  verbInstalled,
} from "./types.ts"

export const API_SCHEMA_VERSION = ROVE_API_VERSION

const GLOBAL_FLAGS = [
  { name: "pretty", type: "bool", description: "Pretty-print stdout JSON." },
  { name: "help", type: "bool", description: "Show usage for the verb and exit." },
  {
    name: "envelope",
    type: "bool",
    description:
      "Print every outcome as one { apiVersion, ok, result | error } on stdout — what the daemon's and the bridge's api.invoke return.",
  },
  {
    name: "machine",
    type: "string",
    placeholder: "ALIAS",
    description:
      "Run the verb in that registered machine's daemon (`rove machine list`); paths are paths there. A --task-id on another machine goes there without it.",
  },
]

function displayValues(f: FlagSpec): readonly string[] | undefined {
  if (!f.values) return undefined
  if (f.name !== "vendor") return f.values
  const registered = registeredEngineIds().filter((id) => !f.values!.includes(id))
  return registered.length > 0 ? [...f.values, ...registered] : f.values
}

function flagJson(f: FlagSpec): unknown {
  const values = displayValues(f)
  return {
    name: f.name,
    type: f.type,
    required: f.required ?? false,
    ...(values ? { values } : {}),
    ...(f.default !== undefined ? { default: f.default } : {}),
    ...(f.placeholder ? { placeholder: f.placeholder } : {}),
    ...(f.repeatable ? { repeatable: true } : {}),
    description: f.description,
  }
}

function installedVerbs(verbs: readonly VerbSpec[]): readonly VerbSpec[] {
  return verbs.filter(verbInstalled)
}

function installedGroups(
  verbGroups: Readonly<Record<VerbGroup, readonly string[]>>,
): Partial<Record<string, readonly string[]>> {
  return Object.fromEntries(
    Object.entries(verbGroups).filter(([group]) => {
      const mod = GROUP_MOD[group as VerbGroup]
      return mod === undefined || isBuiltinModInstalled(mod)
    }),
  )
}

export function verbSchema(v: VerbSpec): unknown {
  return {
    name: v.name,
    group: v.group,
    summary: v.summary,
    offline: v.offline ?? false,
    cliOnly: v.cliOnly ?? false,
    flags: v.flags.map(flagJson),
  }
}

export function formatSchemaIndex(
  verbs: readonly VerbSpec[],
  verbGroups: Readonly<Record<VerbGroup, readonly string[]>>,
): unknown {
  const cliName = ROVE_PRODUCT_NAME
  return {
    apiVersion: API_SCHEMA_VERSION,
    roveVersion: CURRENT_VERSION,
    hint: `Compact index. Drill into ONE verb: \`${cliName} api schema --verb <name>\` (or \`${cliName} api <verb> --help\`). One group's lines: \`--group <g>\`. Whole spec: \`--all\`.`,
    groups: installedGroups(verbGroups),
    verbs: installedVerbs(verbs).map((v) => ({ name: v.name, group: v.group, summary: verbBrief(v) })),
    globalFlags: GLOBAL_FLAGS,
    aliases: VERB_ALIASES,
  }
}

export function formatGroupSchema(
  group: string,
  verbs: readonly VerbSpec[],
  verbGroups: Readonly<Record<VerbGroup, readonly string[]>>,
): unknown {
  const matched = verbs.filter((v) => v.group === group)
  if (matched[0]) requireVerbInstalled(matched[0])
  if (matched.length === 0) {
    throw new ApiError(
      `unknown group: ${group}. Groups: ${Object.keys(installedGroups(verbGroups)).join(", ")}`,
      "BAD_VERB",
      {
        hint: "that group does not exist — the compact index lists every group and the verbs in it",
        nextCommandArgs: ["api", "schema"],
      },
    )
  }
  return {
    group,
    verbs: matched.map((v) => ({ name: v.name, summary: verbBrief(v) })),
  }
}

export function formatFullSchema(
  verbs: readonly VerbSpec[],
  verbGroups: Readonly<Record<VerbGroup, readonly string[]>>,
): unknown {
  return {
    apiVersion: API_SCHEMA_VERSION,
    roveVersion: CURRENT_VERSION,
    output: {
      success: "one JSON object on stdout, newline-terminated, exit 0",
      error: '{"error":{"message","code"}} on stderr, exit != 0',
      pretty: "--pretty indents stdout JSON",
      envelope:
        '--envelope prints {"apiVersion","ok","result"} or {"apiVersion","ok","error"} on stdout instead, exit codes unchanged',
    },
    transports: {
      cli: "rove api <verb> --flag value",
      daemon: 'socket request "api.invoke" {verb, params, machine?} → the envelope; params are keyed by flag name',
      bridge: 'WebSocket op "api.invoke" {verb, params, machine?} → result, or the full error object',
    },
    globalFlags: GLOBAL_FLAGS,
    aliases: VERB_ALIASES,
    groups: installedGroups(verbGroups),
    verbs: installedVerbs(verbs).map(verbSchema),
  }
}

function flagSignature(verb: VerbSpec): string {
  return verb.flags
    .map((f) => {
      const meta =
        f.type === "enum" && f.values ? displayValues(f)!.join("|") : (f.placeholder ?? (f.type === "bool" ? "" : "X"))
      const core = meta ? `--${f.name} ${meta}` : `--${f.name}`
      return f.required ? core : `[${core}]`
    })
    .join(" ")
}

export function verbHelp(verb: VerbSpec): string {
  const lines = [`${ROVE_PRODUCT_NAME} api ${verb.name} ${flagSignature(verb)}`.trimEnd(), "", verb.summary, ""]
  const alias = Object.entries(VERB_ALIASES).find(([, canon]) => canon === verb.name)?.[0]
  if (alias) lines.push(`Alias: ${alias}`, "")
  if (verb.flags.length > 0) {
    lines.push("Flags:")
    for (const f of verb.flags) {
      const req = f.required ? " (required)" : f.repeatable ? " (repeatable)" : ""
      const def = f.default !== undefined ? ` [default: ${f.default}]` : ""
      const vals = f.type === "enum" && f.values ? ` {${displayValues(f)!.join("|")}}` : ""
      lines.push(`  --${f.name}${vals}${req}${def}  ${f.description}`)
    }
    lines.push("")
  }
  lines.push("Global: [--pretty] [--help] [--envelope] [--machine ALIAS]")
  return lines.join("\n")
}

export function formatApiUsage(verbs: readonly VerbSpec[]): string {
  const cliName = ROVE_PRODUCT_NAME
  const rows = installedVerbs(verbs).map((v) => `  ${v.name.padEnd(18)} ${verbBrief(v)}`)
  return [
    `usage: ${cliName} api <verb> [flags] [--pretty] [--help]`,
    "",
    `Explore the full surface (names, flags, types) with:  ${cliName} api schema`,
    "",
    "verbs:",
    ...rows,
    "",
    "Output is one JSON object on stdout (exit 0); errors are JSON on stderr (exit != 0).",
  ].join("\n")
}
