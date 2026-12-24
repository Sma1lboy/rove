import {
  MCP_CLIENT_KINDS,
  type McpClientKind,
  type McpTransportKind,
  renderMcpClientConfig,
} from "@sma1lboy/rove-api/cli/mcp/config-snippets.ts"
import { buildMcpTools } from "@sma1lboy/rove-api/cli/mcp/schema.ts"
import { type McpStdioOptions, runMcpStdio } from "@sma1lboy/rove-api/cli/mcp/stdio.ts"
import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import {
  argvHasFlag,
  hasHelpFlag,
  matchFlagValue,
  parseStrictInt,
  switchFlag,
} from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { loadMcpConfig, patchMcpConfig } from "@sma1lboy/rove-core/state/integrations/mcp.ts"
import {
  DEFAULT_MCP_MODE,
  mcpEndpointUrl,
  validateMcpBindHost,
  validateMcpMode,
} from "@sma1lboy/rove-daemon/mcp/config.ts"
import { loadOrCreateMcpToken, readMcpToken } from "@sma1lboy/rove-daemon/mcp/token.ts"
import type { McpBindHost, McpMode, McpServerStatus, McpTokenInfo } from "@sma1lboy/rove-daemon/mcp/types.ts"
import { defaultDaemonRequest } from "../daemon/daemon-request.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

export interface McpCliDeps {
  readonly stdout?: Pick<typeof process.stdout, "write">
  readonly stderr?: Pick<typeof process.stderr, "write">
  readonly stdin?: NodeJS.ReadableStream
  readonly exit?: (code: number) => never
  readonly daemonRequest?: <T = unknown>(name: string, payload?: unknown) => Promise<T>
  readonly runStdio?: (opts: McpStdioOptions) => Promise<void>
}

export function usage(): string {
  return [
    `Usage: ${CLI_NAME} mcp [${SUBCOMMAND_VERBS.mcp.join("|")}] [options]`,
    "",
    "Opt-in MCP server that exposes `rove api` to external clients (disabled by default).",
    "Terminal coding agents inside Rove should use `rove api` / the Rove skill directly.",
    "Distinct from `rove machine mcp`, which forwards remote machines' MCP servers locally.",
    "",
    "Commands:",
    "  (no verb) / serve [--mode readonly|standard|full] [--readonly] [--allow-destructive]",
    "                                   Run the stdio MCP server (no port, no token needed)",
    "  status [--json]                  Show opt-in loopback HTTP MCP server status",
    "  enable [--port N] [--host 127.0.0.1|::1] [--mode readonly|standard|full]",
    "         [--readonly] [--allow-destructive]",
    "                                   Enable loopback HTTP MCP server and reload daemon",
    "  disable                          Disable loopback HTTP MCP server and reload daemon",
    "  token [--rotate] [--json]        Print or rotate the HTTP MCP Bearer token",
    `  config [--client ${MCP_CLIENT_KINDS.join("|")}] [--transport stdio|http]`,
    "         [--mode readonly|standard|full] [--show-token]",
    "                                   Print a ready-to-paste client configuration snippet",
    "  tools [--mode readonly|standard|full] [--json]",
    "                                   List MCP tools exposed for a permission mode",
    "",
    "Modes:",
    "  full       All MCP-eligible verbs including destructive ones (delete, land, publish, …; default)",
    "  standard   Read + normal task/session writes; blocks destructive verbs",
    "  readonly   Discovery and read verbs only (no mutations)",
    "",
  ].join("\n")
}

async function reloadDaemonBestEffort(
  request: <T = unknown>(name: string, payload?: unknown) => Promise<T>,
): Promise<McpServerStatus | null> {
  try {
    return await request<McpServerStatus>("mcp.reload", {})
  } catch {
    return null
  }
}

function formatStatusText(status: McpServerStatus, daemonReachable: boolean): string {
  const state = status.running
    ? `listening on ${status.endpointUrl}`
    : !status.enabled
      ? "stopped"
      : daemonReachable
        ? `stopped${status.lastError ? ` (${status.lastError})` : ""}`
        : "daemon not running"
  const lines = [
    `MCP HTTP server: ${status.enabled ? "enabled" : "disabled"} (${state})`,
    `  mode: ${status.mode} | bind: ${status.host}:${status.port ?? status.configuredPort} | token: ${status.tokenConfigured ? "configured" : "not created yet"}`,
    `  stdio: always available on demand via \`${CLI_NAME} mcp\` (no port opened)`,
  ]
  if (status.lastError) lines.push(`  lastError: ${status.lastError}`)
  return `${lines.join("\n")}\n`
}

function parseModeOption(
  args: readonly string[],
  fail: (msg: string, code?: number) => never,
): { mode: McpMode | undefined; rest: string[] } {
  let explicit: McpMode | undefined
  let readonlyFlag = false
  let allowDestructive = false
  const rest: string[] = []

  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string
    const modeMatch = matchFlagValue(args, i, ["--mode"])
    if (modeMatch.matched) {
      const valid = validateMcpMode(modeMatch.value)
      if (!valid) return fail(`--mode must be "readonly", "standard", or "full", got "${modeMatch.value ?? ""}"`)
      explicit = valid
      i = modeMatch.nextIndex
      continue
    }
    if (argvHasFlag([arg], "--readonly")) {
      const parsed = switchFlag([arg], "--readonly")
      if (parsed === undefined) return fail("--readonly takes true or false")
      readonlyFlag = parsed
      continue
    }
    if (argvHasFlag([arg], "--allow-destructive")) {
      const parsed = switchFlag([arg], "--allow-destructive")
      if (parsed === undefined) return fail("--allow-destructive takes true or false")
      allowDestructive = parsed
      continue
    }
    rest.push(arg)
  }

  if (readonlyFlag && allowDestructive) {
    return fail("cannot combine --readonly and --allow-destructive")
  }
  if (explicit && (readonlyFlag || allowDestructive)) {
    return fail("pass either --mode or --readonly/--allow-destructive, not both")
  }
  const mode: McpMode | undefined = explicit ?? (readonlyFlag ? "readonly" : allowDestructive ? "full" : undefined)
  return { mode, rest }
}

function offlineStatus(): McpServerStatus {
  const cfg = loadMcpConfig()
  return {
    enabled: cfg.enabled,
    running: false,
    host: cfg.host,
    configuredPort: cfg.port,
    port: null,
    endpointUrl: null,
    mode: cfg.mode,
    tokenConfigured: readMcpToken() !== null,
    lastError: null,
  }
}

interface McpRuntime {
  readonly out: Pick<typeof process.stdout, "write">
  readonly err: Pick<typeof process.stderr, "write">
  readonly stdin?: NodeJS.ReadableStream
  readonly daemonRequest: <T = unknown>(name: string, payload?: unknown) => Promise<T>
  readonly startStdio: (opts: McpStdioOptions) => Promise<void>
  readonly fail: (message: string, code?: number) => never
}

async function handleMcpStatus(rt: McpRuntime, rest: readonly string[]): Promise<void> {
  const asJson = switchFlag(rest, "--json")
  if (asJson === undefined) return rt.fail("--json takes true or false")
  const bad = rest.find((a) => !argvHasFlag([a], "--json"))
  if (bad) return rt.fail(`unknown flag "${bad}"`)

  let live: McpServerStatus | null = null
  try {
    live = await rt.daemonRequest<McpServerStatus>("mcp.status", {})
  } catch {
    live = null
  }
  const status = live ?? offlineStatus()
  if (asJson) rt.out.write(`${JSON.stringify(status, null, 2)}\n`)
  else rt.out.write(formatStatusText(status, live !== null))
}

async function handleMcpEnable(rt: McpRuntime, rest: readonly string[]): Promise<void> {
  const { mode, rest: afterMode } = parseModeOption(rest, rt.fail)
  let port: number | undefined
  let host: McpBindHost | undefined
  for (let i = 0; i < afterMode.length; i++) {
    const arg = afterMode[i] as string
    const portMatch = matchFlagValue(afterMode, i, ["--port"])
    if (portMatch.matched) {
      const parsed = parseStrictInt(portMatch.value, { min: 0, max: 65535 })
      if (parsed === undefined) return rt.fail(`invalid --port "${portMatch.value ?? ""}"`)
      port = parsed
      i = portMatch.nextIndex
      continue
    }
    const hostMatch = matchFlagValue(afterMode, i, ["--host"])
    if (hostMatch.matched) {
      const valid = validateMcpBindHost(hostMatch.value)
      if (!valid) {
        return rt.fail(`--host must be a literal loopback IP ("127.0.0.1" or "::1"), got "${hostMatch.value ?? ""}"`)
      }
      host = valid
      i = hostMatch.nextIndex
      continue
    }
    return rt.fail(`unknown flag "${arg}"`)
  }
  const saved = patchMcpConfig({
    enabled: true,
    ...(host !== undefined ? { host } : {}),
    ...(port !== undefined ? { port } : {}),
    ...(mode !== undefined ? { mode } : {}),
  })
  loadOrCreateMcpToken()
  const live = await reloadDaemonBestEffort(rt.daemonRequest)
  if (live?.running && live.endpointUrl) {
    rt.out.write(`MCP HTTP server enabled and listening on ${live.endpointUrl} (mode=${live.mode})\n`)
  } else if (live?.lastError) {
    return rt.fail(`failed to bind MCP HTTP server: ${live.lastError}`, 1)
  } else {
    rt.out.write(
      `MCP HTTP server enabled in config (${mcpEndpointUrl(saved.host, saved.port)}, mode=${saved.mode}); start or restart the daemon to bind\n`,
    )
  }
  rt.out.write(
    `Run \`${CLI_NAME} mcp config --transport http --show-token\` or \`${CLI_NAME} mcp token\` for credentials.\n`,
  )
}

async function handleMcpToken(rt: McpRuntime, rest: readonly string[]): Promise<void> {
  const rotate = switchFlag(rest, "--rotate")
  if (rotate === undefined) return rt.fail("--rotate takes true or false")
  const asJson = switchFlag(rest, "--json")
  if (asJson === undefined) return rt.fail("--json takes true or false")
  const bad = rest.find((a) => !argvHasFlag([a], "--rotate") && !argvHasFlag([a], "--json"))
  if (bad) return rt.fail(`unknown flag "${bad}"`)

  let info: McpTokenInfo | null = null
  try {
    info = await rt.daemonRequest<McpTokenInfo>(rotate ? "mcp.rotateToken" : "mcp.token", {})
  } catch {
    info = null
  }
  if (!info) {
    const cfg = loadMcpConfig()
    const token = loadOrCreateMcpToken(undefined, rotate)
    info = {
      token,
      endpointUrl: mcpEndpointUrl(cfg.host, cfg.port),
      host: cfg.host,
      port: cfg.port,
      mode: cfg.mode,
      enabled: cfg.enabled,
      running: false,
    }
  }
  if (asJson) rt.out.write(`${JSON.stringify(info, null, 2)}\n`)
  else rt.out.write(`${info.token}\n`)
}

async function handleMcpConfig(rt: McpRuntime, rest: readonly string[]): Promise<void> {
  const { mode, rest: afterMode } = parseModeOption(rest, rt.fail)
  let client: McpClientKind = "claude-desktop"
  let transport: McpTransportKind = "stdio"
  let showToken = false

  for (let i = 0; i < afterMode.length; i++) {
    const arg = afterMode[i] as string
    const clientMatch = matchFlagValue(afterMode, i, ["--client"])
    if (clientMatch.matched) {
      if (!MCP_CLIENT_KINDS.includes(clientMatch.value as McpClientKind)) {
        return rt.fail(`--client must be one of ${MCP_CLIENT_KINDS.join(", ")}, got "${clientMatch.value ?? ""}"`)
      }
      client = clientMatch.value as McpClientKind
      i = clientMatch.nextIndex
      continue
    }
    const transportMatch = matchFlagValue(afterMode, i, ["--transport"])
    if (transportMatch.matched) {
      if (transportMatch.value !== "stdio" && transportMatch.value !== "http") {
        return rt.fail(`--transport must be "stdio" or "http", got "${transportMatch.value ?? ""}"`)
      }
      transport = transportMatch.value
      i = transportMatch.nextIndex
      continue
    }
    if (argvHasFlag([arg], "--show-token")) {
      const parsed = switchFlag([arg], "--show-token")
      if (parsed === undefined) return rt.fail("--show-token takes true or false")
      showToken = parsed
      continue
    }
    return rt.fail(`unknown flag "${arg}"`)
  }

  const cfg = loadMcpConfig()
  let endpointUrl = mcpEndpointUrl(cfg.host, cfg.port)
  let token: string | null = null
  if (transport === "http") {
    try {
      const live = await rt.daemonRequest<McpServerStatus>("mcp.status", {})
      if (live.endpointUrl) endpointUrl = live.endpointUrl
    } catch {}
    if (showToken) {
      try {
        token = (await rt.daemonRequest<McpTokenInfo>("mcp.token", {})).token
      } catch {
        token = loadOrCreateMcpToken()
      }
    }
  }

  rt.out.write(
    renderMcpClientConfig({
      client,
      transport,
      mode: mode ?? (transport === "http" ? cfg.mode : DEFAULT_MCP_MODE),
      endpointUrl,
      token,
      cliName: CLI_NAME,
    }),
  )
}

function handleMcpTools(rt: McpRuntime, rest: readonly string[]): void {
  const { mode, rest: afterMode } = parseModeOption(rest, rt.fail)
  const asJson = switchFlag(afterMode, "--json")
  if (asJson === undefined) rt.fail("--json takes true or false")
  const bad = afterMode.find((a) => !argvHasFlag([a], "--json"))
  if (bad) rt.fail(`unknown flag "${bad}"`)

  const resolvedMode = mode ?? DEFAULT_MCP_MODE
  const tools = buildMcpTools(resolvedMode)
  if (asJson) {
    rt.out.write(`${JSON.stringify({ mode: resolvedMode, count: tools.length, tools }, null, 2)}\n`)
    return
  }
  rt.out.write(`MCP tools in "${resolvedMode}" mode (${tools.length}):\n`)
  for (const tool of tools) {
    const tags = [
      tool.annotations.readOnlyHint ? "read" : null,
      tool.annotations.destructiveHint ? "destructive" : null,
    ].filter(Boolean)
    const tagText = tags.length > 0 ? ` [${tags.join(",")}]` : ""
    rt.out.write(`  ${tool.name}${tagText}\t${tool.description}\n`)
  }
}

export async function runMcpSubcommand(argv: readonly string[], deps: McpCliDeps = {}): Promise<void> {
  const out = deps.stdout ?? process.stdout
  const err = deps.stderr ?? process.stderr
  const exit = deps.exit ?? ((code: number) => process.exit(code))
  const fail = (message: string, code = 2): never => {
    err.write(`${CLI_NAME} mcp: ${message}\n`)
    if (code === 2) err.write(`\n${usage()}`)
    return exit(code)
  }
  const rt: McpRuntime = {
    out,
    err,
    stdin: deps.stdin,
    daemonRequest: deps.daemonRequest ?? defaultDaemonRequest,
    startStdio: deps.runStdio ?? runMcpStdio,
    fail,
  }

  const first = argv[0]
  if (first === "-h" || first === "--help" || first === "help") {
    out.write(usage())
    return
  }

  const isBareServe = first === undefined || first.startsWith("-")
  const verb = isBareServe ? "serve" : first
  const rest = isBareServe ? argv : argv.slice(1)

  if (!SUBCOMMAND_VERBS.mcp.includes(verb)) return fail(`unknown command "${verb}"`)
  if (hasHelpFlag(rest)) {
    out.write(usage())
    return
  }

  if (verb === "serve") {
    const { mode, rest: leftovers } = parseModeOption(rest, fail)
    if (leftovers.length > 0) return fail(`unknown flag or argument "${leftovers[0]}"`)
    await rt.startStdio({
      mode: mode ?? DEFAULT_MCP_MODE,
      input: rt.stdin,
      output: out,
      errorOutput: err,
    })
    return
  }
  if (verb === "status") return handleMcpStatus(rt, rest)
  if (verb === "enable") return handleMcpEnable(rt, rest)
  if (verb === "disable") {
    if (rest.length > 0) return fail(`unexpected argument "${rest[0]}"`)
    patchMcpConfig({ enabled: false })
    await reloadDaemonBestEffort(rt.daemonRequest)
    out.write("MCP HTTP server disabled\n")
    return
  }
  if (verb === "token") return handleMcpToken(rt, rest)
  if (verb === "config") return handleMcpConfig(rt, rest)
  if (verb === "tools") return handleMcpTools(rt, rest)
}
