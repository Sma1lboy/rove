import type { McpMode } from "@sma1lboy/rove-daemon/mcp/types.ts"
import { type VerbSpec, verbInstalled } from "../api/verbs/types.ts"
import { VERBS, findVerb } from "../api/verbs/verbs.ts"

export type McpVerbTier = "excluded" | "readonly" | "write" | "destructive"

export const MCP_EXCLUDED_VERBS: ReadonlySet<string> = new Set([
  "watch",
  "pane-graphics",
  "report",
  "engine-report",
  "prompt",
  "pane-open",
  "pane-close",
  "theme-import",
  "github-sync",
  "github-apply",
  "github-login",
])

export const MCP_PRIVILEGED_WEB_ACTIONS: ReadonlySet<string> = new Set(["eval", "fetch"])

export const MCP_DESTRUCTIVE_VERBS: ReadonlySet<string> = new Set([
  "delete",
  "land",
  "publish",
  "remove-worktree",
  "worktree-reclaim",
  "rewind",
  "tab-close",
  "batch",
  "session-move",
  "issue-delete",
  "routine-delete",
  "note-delete",
  "github-logout",
  "machine-update",
  "space-share",
])

const EXTRA_READONLY_VERBS: ReadonlySet<string> = new Set([
  "interrupted-list",
  "note-list",
  "issue-list",
  "routine-list",
  "routine-runs",
  "workitem-list",
  "checkpoint-list",
  "rewind-preview",
  "worktree-usage",
])

export const MCP_DIRECT_VERB_NAMES: readonly string[] = [
  "list",
  "get-task",
  "context",
  "read-output",
  "collect",
  "search",
  "worktree-diff",
  "worktree-diff-file",
  "worktree-files",
  "worktree-search",
  "repo-list",
  "engine-list",
  "gates",
  "add",
  "send",
  "update",
  "interrupt",
  "gate-answer",
  "panel-show",
  "todo",
  "land",
  "delete",
]

export const MCP_OPEN_WORLD_VERBS: ReadonlySet<string> = new Set([
  "add",
  "send",
  "dispatch",
  "publish",
  "sync",
  "feedback",
  "github-status",
  "github-logout",
  "review-comments",
  "workitem-list",
  "workitem-start",
  "machine-update",
  "session-move",
  "space-share",
  "web",
])

export const MCP_META_SCHEMA_TOOL = "rove_schema"
export const MCP_META_INVOKE_TOOL = "rove_invoke"

export function classifyMcpVerb(verb: VerbSpec): McpVerbTier {
  if (verb.cliOnly || MCP_EXCLUDED_VERBS.has(verb.name)) return "excluded"
  if (MCP_DESTRUCTIVE_VERBS.has(verb.name)) return "destructive"
  if (verb.group === "discover" || verb.group === "read" || EXTRA_READONLY_VERBS.has(verb.name)) return "readonly"
  return "write"
}

export function isMcpVerbAllowed(verb: VerbSpec, mode: McpMode): boolean {
  if (!verbInstalled(verb)) return false
  const tier = classifyMcpVerb(verb)
  if (tier === "excluded") return false
  if (mode === "readonly") return tier === "readonly"
  if (mode === "standard") return tier === "readonly" || tier === "write"
  return true
}

export function mcpPolicyDenialReason(verb: VerbSpec, mode: McpMode): string | null {
  if (!verbInstalled(verb)) return `verb "${verb.name}" requires its builtin mod to be installed`
  const tier = classifyMcpVerb(verb)
  if (tier === "excluded") {
    return `verb "${verb.name}" is unavailable over MCP (CLI-only, TUI/desktop UI, or internal session verb)`
  }
  if (mode === "readonly" && tier !== "readonly") {
    return `verb "${verb.name}" is blocked in readonly MCP mode (enable standard or full mode to allow writes)`
  }
  if (mode === "standard" && tier === "destructive") {
    return `destructive verb "${verb.name}" is blocked in standard MCP mode (switch to full mode to allow destructive verbs)`
  }
  return null
}

export function allowedMcpVerbs(mode: McpMode): readonly VerbSpec[] {
  return VERBS.filter((verb) => isMcpVerbAllowed(verb, mode))
}

export function directMcpVerbs(mode: McpMode): readonly VerbSpec[] {
  const out: VerbSpec[] = []
  for (const name of MCP_DIRECT_VERB_NAMES) {
    const verb = findVerb(name)
    if (verb && isMcpVerbAllowed(verb, mode)) out.push(verb)
  }
  return out
}

export function mcpToolNameForVerb(verbName: string): string {
  return `rove_${verbName.replaceAll("-", "_")}`
}

const DIRECT_TOOL_TO_VERB: ReadonlyMap<string, string> = new Map(
  MCP_DIRECT_VERB_NAMES.map((name) => [mcpToolNameForVerb(name), name]),
)

function batchContainsEval(stepsRaw: unknown): boolean {
  if (typeof stepsRaw !== "string") return false
  try {
    const parsed: unknown = JSON.parse(stepsRaw)
    return (
      Array.isArray(parsed) &&
      parsed.some(
        (step) => Boolean(step) && typeof step === "object" && (step as { action?: unknown }).action === "eval",
      )
    )
  } catch {
    return false
  }
}

export function isPrivilegedMcpWebCall(verbName: string, params: Readonly<Record<string, unknown>>): boolean {
  if (verbName !== "web") return false
  const action = typeof params.action === "string" ? params.action : ""
  if (MCP_PRIVILEGED_WEB_ACTIONS.has(action)) return true
  if (action === "batch" && (typeof params["steps-file"] === "string" || batchContainsEval(params.steps))) return true
  return false
}

export function mcpParamPolicyDenialReason(
  verbName: string,
  params: Readonly<Record<string, unknown>>,
  mode: McpMode,
): string | null {
  const command = mode === "readonly" ? findVerb(verbName)?.flags.find((f) => f.runs && f.name in params) : undefined
  if (command) {
    return `${verbName} --${command.name} runs a command, which readonly MCP mode does not allow (leave out ${command.name}, or enable standard or full mode)`
  }
  if (mode === "full" || !isPrivilegedMcpWebCall(verbName, params)) return null
  const action = typeof params.action === "string" ? params.action : "web"
  return `web action "${action}" requires full MCP mode (authenticated page eval/fetch is blocked in ${mode} mode)`
}

export function verbNameFromDirectTool(toolName: string): string | null {
  return DIRECT_TOOL_TO_VERB.get(toolName) ?? null
}
