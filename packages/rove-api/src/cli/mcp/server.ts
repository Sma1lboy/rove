import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { type ApiEnvelope, type ApiParams, ROVE_API_VERSION } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { McpMode } from "@sma1lboy/rove-daemon/mcp/types.ts"
import { limitFiles } from "../api/runtime/file-limit.ts"
import { errorBody, toApiError } from "../api/runtime/invoke-core.ts"
import { ApiError, type VerbSpec } from "../api/verbs/types.ts"
import {
  MCP_DESTRUCTIVE_VERBS,
  MCP_META_INVOKE_TOOL,
  MCP_META_SCHEMA_TOOL,
  isPrivilegedMcpWebCall,
  mcpParamPolicyDenialReason,
  verbNameFromDirectTool,
} from "./policy.ts"
import { buildMcpSchemaPayload, buildMcpTools, extractApiCallParams, resolveAllowedVerb } from "./schema.ts"

export const MCP_SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const
export const MCP_DEFAULT_PROTOCOL_VERSION = MCP_SUPPORTED_PROTOCOL_VERSIONS[0]

export type McpVerbInvoker = (verb: string, params: ApiParams, machine?: string) => Promise<ApiEnvelope>

export interface McpServerOptions {
  readonly mode: McpMode
  readonly invoke: McpVerbInvoker
  readonly onAudit?: (line: string) => void
  readonly transportLabel?: string
}

interface JsonRpcRequest {
  readonly jsonrpc: "2.0"
  readonly id?: string | number | null
  readonly method: string
  readonly params?: unknown
}

export interface JsonRpcResponse {
  readonly jsonrpc: "2.0"
  readonly id: string | number | null
  readonly result?: unknown
  readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown }
}

const ERR_INVALID_REQUEST = -32600
const ERR_METHOD_NOT_FOUND = -32601
const ERR_INVALID_PARAMS = -32602
const ERR_INTERNAL = -32603

function rpcResult(id: string | number | null, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result }
}

function rpcError(id: string | number | null, code: number, message: string, data?: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message, ...(data !== undefined ? { data } : {}) } }
}

function toolOk(payload: unknown): { content: [{ type: "text"; text: string }] } {
  return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] }
}

function toolError(err: unknown): { isError: true; content: [{ type: "text"; text: string }] } {
  const apiErr = toApiError(err)
  return {
    isError: true,
    content: [
      { type: "text", text: JSON.stringify({ apiVersion: ROVE_API_VERSION, error: errorBody(apiErr) }, null, 2) },
    ],
  }
}

function negotiateProtocolVersion(raw: unknown): string {
  if (typeof raw === "string" && (MCP_SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(raw)) {
    return raw
  }
  return MCP_DEFAULT_PROTOCOL_VERSION
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function auditIfDestructive(opts: McpServerOptions, verbName: string, params: ApiParams, machine?: string): void {
  if ((!MCP_DESTRUCTIVE_VERBS.has(verbName) && !isPrivilegedMcpWebCall(verbName, params)) || !opts.onAudit) return
  const keys = ["action", "task-id", "task-ids", "group", "tab", "id"]
    .filter((k) => params[k] !== undefined)
    .map((k) => `${k}=${Array.isArray(params[k]) ? params[k].join(",") : String(params[k])}`)
  const target = machine ? ` machine=${machine}` : ""
  const via = opts.transportLabel ?? "mcp"
  opts.onAudit(`[rove-mcp] ${new Date().toISOString()} ${via} verb=${verbName} ${keys.join(" ")}${target}`.trimEnd())
}

function invokeWithin(
  opts: McpServerOptions,
  verb: VerbSpec,
  params: ApiParams,
  machine?: string,
): Promise<ApiEnvelope> {
  const allowed = opts.mode === "full" ? params : limitFiles(verb, params, `mcp:${opts.mode}`)
  return opts.invoke(verb.name, allowed, machine)
}

async function handleToolCall(
  rawParams: unknown,
  opts: McpServerOptions,
): Promise<{ isError?: true; content: [{ type: "text"; text: string }] }> {
  if (!isObject(rawParams) || typeof rawParams.name !== "string" || !rawParams.name.trim()) {
    throw new ApiError("tools/call requires a string `name`", "BAD_FLAG")
  }
  const name = rawParams.name.trim()
  const args = rawParams.arguments

  try {
    if (name === MCP_META_SCHEMA_TOOL) {
      const obj = args === undefined || args === null ? {} : isObject(args) ? args : null
      if (!obj) throw new ApiError("rove_schema arguments must be an object", "BAD_FLAG")
      return toolOk(buildMcpSchemaPayload(opts.mode, obj))
    }

    if (name === MCP_META_INVOKE_TOOL) {
      if (!isObject(args) || typeof args.verb !== "string" || !args.verb.trim()) {
        throw new ApiError("rove_invoke requires a string `verb`", "BAD_FLAG")
      }
      const verb = resolveAllowedVerb(args.verb.trim(), opts.mode)
      const { params } = extractApiCallParams(args.params)
      const paramDenied = mcpParamPolicyDenialReason(verb.name, params, opts.mode)
      if (paramDenied) throw new ApiError(paramDenied, "MCP_FORBIDDEN")
      const machine = typeof args.machine === "string" && args.machine.trim() ? args.machine.trim() : undefined
      if (args.machine !== undefined && typeof args.machine !== "string") {
        throw new ApiError("rove_invoke `machine` must be a string", "BAD_FLAG")
      }
      auditIfDestructive(opts, verb.name, params, machine)
      const envelope = await invokeWithin(opts, verb, params, machine)
      return envelope.ok
        ? toolOk(envelope.result)
        : { isError: true, content: [{ type: "text", text: JSON.stringify(envelope, null, 2) }] }
    }

    const directVerb = verbNameFromDirectTool(name)
    if (!directVerb) {
      throw new ApiError(`unknown MCP tool "${name}"`, "BAD_VERB", {
        hint: `call tools/list or ${MCP_META_SCHEMA_TOOL} to inspect available tools`,
      })
    }
    const verb = resolveAllowedVerb(directVerb, opts.mode)
    const { params, machine } = extractApiCallParams(args)
    const paramDenied = mcpParamPolicyDenialReason(verb.name, params, opts.mode)
    if (paramDenied) throw new ApiError(paramDenied, "MCP_FORBIDDEN")
    auditIfDestructive(opts, verb.name, params, machine)
    const envelope = await invokeWithin(opts, verb, params, machine)
    return envelope.ok
      ? toolOk(envelope.result)
      : { isError: true, content: [{ type: "text", text: JSON.stringify(envelope, null, 2) }] }
  } catch (err) {
    return toolError(err)
  }
}

async function handleSingleMessage(raw: unknown, opts: McpServerOptions): Promise<JsonRpcResponse | null> {
  if (!isObject(raw) || raw.jsonrpc !== "2.0" || typeof raw.method !== "string") {
    const id = isObject(raw) && (typeof raw.id === "string" || typeof raw.id === "number") ? raw.id : null
    return rpcError(id, ERR_INVALID_REQUEST, "Invalid JSON-RPC 2.0 request")
  }
  const req = raw as unknown as JsonRpcRequest
  const isNotification = !Object.hasOwn(raw, "id") || req.id === undefined
  const id: string | number | null =
    typeof req.id === "string" || typeof req.id === "number" || req.id === null ? req.id : null

  if (req.method === "notifications/initialized" || req.method === "notifications/cancelled") {
    return null
  }
  if (isNotification && req.method.startsWith("notifications/")) {
    return null
  }

  try {
    switch (req.method) {
      case "initialize": {
        const clientVersion = isObject(req.params) ? req.params.protocolVersion : undefined
        const protocolVersion = negotiateProtocolVersion(clientVersion)
        return rpcResult(id, {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: {
            name: "rove",
            title: "Rove MCP Server",
            version: CURRENT_VERSION,
          },
          instructions: `Rove MCP server (API v${ROVE_API_VERSION}, mode=${opts.mode}). Use curated \`rove_*\` tools for common workflows, or \`${MCP_META_SCHEMA_TOOL}\` + \`${MCP_META_INVOKE_TOOL}\` for additional permitted verbs. Terminal coding agents inside Rove should prefer \`rove api\` directly instead of MCP.`,
        })
      }
      case "ping":
        return rpcResult(id, {})
      case "tools/list":
        return rpcResult(id, { tools: buildMcpTools(opts.mode) })
      case "tools/call": {
        if (!isObject(req.params) || typeof req.params.name !== "string") {
          return rpcError(id, ERR_INVALID_PARAMS, "tools/call requires params.name")
        }
        return rpcResult(id, await handleToolCall(req.params, opts))
      }
      default:
        return isNotification ? null : rpcError(id, ERR_METHOD_NOT_FOUND, `Method not found: ${req.method}`)
    }
  } catch (err) {
    if (isNotification) return null
    const message = err instanceof Error ? err.message : String(err)
    return rpcError(id, ERR_INTERNAL, message)
  }
}

export async function handleMcpPayload(
  payload: unknown,
  opts: McpServerOptions,
): Promise<JsonRpcResponse | readonly JsonRpcResponse[] | null> {
  if (Array.isArray(payload)) {
    if (payload.length === 0) return rpcError(null, ERR_INVALID_REQUEST, "Empty JSON-RPC batch")
    const replies: JsonRpcResponse[] = []
    for (const item of payload) {
      const reply = await handleSingleMessage(item, opts)
      if (reply !== null) replies.push(reply)
    }
    return replies.length > 0 ? replies : null
  }
  return handleSingleMessage(payload, opts)
}
