import { registeredEngineIds } from "@sma1lboy/rove-core/engine/routing/mod-engines.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { type ApiParams, ROVE_API_VERSION } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { McpMode } from "@sma1lboy/rove-daemon/mcp/types.ts"
import { ApiError, type FlagSpec, type VerbSpec, verbBrief } from "../api/verbs/types.ts"
import { findVerb, unknownVerbError } from "../api/verbs/verbs.ts"
import {
  MCP_META_INVOKE_TOOL,
  MCP_META_SCHEMA_TOOL,
  MCP_OPEN_WORLD_VERBS,
  allowedMcpVerbs,
  classifyMcpVerb,
  directMcpVerbs,
  isMcpVerbAllowed,
  mcpPolicyDenialReason,
  mcpToolNameForVerb,
} from "./policy.ts"

export interface McpToolAnnotations {
  readonly title?: string
  readonly readOnlyHint?: boolean
  readonly destructiveHint?: boolean
  readonly idempotentHint?: boolean
  readonly openWorldHint?: boolean
}

export interface McpToolDefinition {
  readonly name: string
  readonly description: string
  readonly inputSchema: Record<string, unknown>
  readonly annotations: McpToolAnnotations
}

function flagEnumValues(flag: FlagSpec): readonly string[] | undefined {
  if (!flag.values) return undefined
  if (flag.name !== "vendor") return flag.values
  const extra = registeredEngineIds().filter((id) => !flag.values!.includes(id))
  return extra.length > 0 ? [...flag.values, ...extra] : flag.values
}

function flagToJsonSchema(flag: FlagSpec): Record<string, unknown> {
  const description = flag.default !== undefined ? `${flag.description} (default: ${flag.default})` : flag.description
  if (flag.repeatable) {
    return {
      type: "array",
      items: { type: "string" },
      description: `${description} (repeatable; pass an array of strings)`,
    }
  }
  switch (flag.type) {
    case "bool":
      return { type: "boolean", description }
    case "int":
      return { type: "integer", description }
    case "uint":
      return { type: "integer", minimum: 0, description }
    case "enum": {
      const values = flagEnumValues(flag)
      return { type: "string", ...(values ? { enum: [...values] } : {}), description }
    }
    case "csv":
      return {
        type: "array",
        items: { type: "string" },
        description: `${description} (array of strings)`,
      }
    default:
      return { type: "string", description }
  }
}

export function verbToMcpTool(verb: VerbSpec): McpToolDefinition {
  const properties: Record<string, unknown> = {}
  const required: string[] = []
  for (const flag of verb.flags) {
    properties[flag.name] = flagToJsonSchema(flag)
    if (flag.required) required.push(flag.name)
  }
  properties.machine = {
    type: "string",
    description:
      'Optional registered machine alias (`rove machine list`), "local", or "auto". Remote task-ids route automatically.',
  }
  const tier = classifyMcpVerb(verb)
  const suffix = tier === "destructive" ? " [destructive]" : ""
  return {
    name: mcpToolNameForVerb(verb.name),
    description: `[${verb.group}]${suffix} ${verb.summary}`,
    inputSchema: {
      type: "object",
      properties,
      ...(required.length > 0 ? { required } : {}),
      additionalProperties: false,
    },
    annotations: {
      title: `Rove: ${verb.name}`,
      readOnlyHint: tier === "readonly",
      destructiveHint: tier === "destructive",
      idempotentHint: tier === "readonly",
      openWorldHint: MCP_OPEN_WORLD_VERBS.has(verb.name),
    },
  }
}

export function buildMcpTools(mode: McpMode): readonly McpToolDefinition[] {
  const direct = directMcpVerbs(mode).map(verbToMcpTool)
  const schemaTool: McpToolDefinition = {
    name: MCP_META_SCHEMA_TOOL,
    description:
      "Inspect Rove API verbs allowed by the current MCP permission mode. Call with no arguments for a compact index, or pass `verb` / `group` for exact flag definitions before calling `rove_invoke`.",
    inputSchema: {
      type: "object",
      properties: {
        verb: { type: "string", description: "Return the full flag schema for one allowed verb." },
        group: { type: "string", description: "List allowed verbs in one group." },
      },
      additionalProperties: false,
    },
    annotations: {
      title: "Rove: inspect API schema",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }
  const invokeTool: McpToolDefinition = {
    name: MCP_META_INVOKE_TOOL,
    description: `Invoke any Rove API verb allowed in "${mode}" mode (useful for verbs beyond the curated direct tools). Discover exact flag names with \`rove_schema\` first. Params use CLI flag names (e.g. "task-id").`,
    inputSchema: {
      type: "object",
      properties: {
        verb: {
          type: "string",
          description: 'Canonical Rove API verb name (e.g. "archive", "routine-list", "ports").',
        },
        params: {
          type: "object",
          description: 'Flag map keyed by flag name without leading "--" (string, number, boolean, or string array).',
          additionalProperties: true,
        },
        machine: {
          type: "string",
          description: 'Optional target machine alias, "local", or "auto".',
        },
      },
      required: ["verb"],
      additionalProperties: false,
    },
    annotations: {
      title: "Rove: invoke API verb",
      readOnlyHint: mode === "readonly",
      destructiveHint: mode === "full",
      idempotentHint: mode === "readonly",
      openWorldHint: mode !== "readonly",
    },
  }
  return [...direct, schemaTool, invokeTool]
}

export function buildMcpSchemaPayload(mode: McpMode, args: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const verbArg = typeof args.verb === "string" && args.verb.trim() ? args.verb.trim() : undefined
  const groupArg = typeof args.group === "string" && args.group.trim() ? args.group.trim() : undefined
  const allowed = allowedMcpVerbs(mode)

  if (verbArg) {
    const verb = findVerb(verbArg)
    if (!verb) throw unknownVerbError(verbArg)
    const denied = mcpPolicyDenialReason(verb, mode)
    if (denied) throw new ApiError(denied, "MCP_FORBIDDEN")
    return {
      apiVersion: ROVE_API_VERSION,
      mode,
      verb: {
        name: verb.name,
        group: verb.group,
        tier: classifyMcpVerb(verb),
        summary: verb.summary,
        flags: verb.flags.map((f) => ({
          name: f.name,
          type: f.type,
          required: f.required ?? false,
          ...(f.repeatable ? { repeatable: true } : {}),
          ...(flagEnumValues(f) ? { values: flagEnumValues(f) } : {}),
          ...(f.default !== undefined ? { default: f.default } : {}),
          description: f.description,
        })),
      },
    }
  }

  if (groupArg) {
    const inGroup = allowed.filter((v) => v.group === groupArg)
    if (inGroup.length === 0) {
      const groups = [...new Set(allowed.map((v) => v.group))]
      throw new ApiError(`unknown or unavailable group "${groupArg}". Available: ${groups.join(", ")}`, "BAD_VERB")
    }
    return {
      apiVersion: ROVE_API_VERSION,
      mode,
      group: groupArg,
      verbs: inGroup.map((v) => ({ name: v.name, tier: classifyMcpVerb(v), summary: verbBrief(v) })),
    }
  }

  const groups: Record<string, string[]> = {}
  for (const v of allowed) {
    const list = groups[v.group] ?? []
    list.push(v.name)
    groups[v.group] = list
  }
  return {
    apiVersion: ROVE_API_VERSION,
    roveVersion: CURRENT_VERSION,
    mode,
    directTools: directMcpVerbs(mode).map((v) => ({ tool: mcpToolNameForVerb(v.name), verb: v.name })),
    groups,
    verbs: allowed.map((v) => ({ name: v.name, group: v.group, tier: classifyMcpVerb(v), summary: verbBrief(v) })),
  }
}

export function extractApiCallParams(raw: unknown): { readonly params: ApiParams; readonly machine?: string } {
  if (raw === undefined || raw === null) return { params: {} }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new ApiError("tool arguments must be a JSON object", "BAD_FLAG")
  }
  const params: Record<string, ApiParams[string]> = {}
  let machine: string | undefined
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === undefined || value === null) continue
    if (key === "machine") {
      if (typeof value !== "string") throw new ApiError("machine must be a string", "BAD_FLAG")
      if (value.trim()) machine = value.trim()
      continue
    }
    if (typeof value === "string" || typeof value === "boolean") {
      params[key] = value
    } else if (typeof value === "number" && Number.isFinite(value)) {
      params[key] = value
    } else if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
      params[key] = value
    } else {
      throw new ApiError(`param "${key}" must be a string, finite number, boolean, or string array`, "BAD_FLAG")
    }
  }
  return { params, ...(machine ? { machine } : {}) }
}

export function resolveAllowedVerb(verbName: string, mode: McpMode): VerbSpec {
  const verb = findVerb(verbName)
  if (!verb) throw unknownVerbError(verbName)
  if (!isMcpVerbAllowed(verb, mode)) {
    throw new ApiError(mcpPolicyDenialReason(verb, mode) ?? `verb "${verb.name}" is forbidden`, "MCP_FORBIDDEN")
  }
  return verb
}
