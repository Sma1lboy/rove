import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { promptHidden } from "@sma1lboy/rove-core/lib/node/process/prompt-hidden.ts"
import {
  argvHasFlag,
  hasHelpFlag,
  matchFlagValue,
  parseStrictInt,
  switchFlag,
} from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import {
  loadProviderGatewayConfig,
  removeGatewayProvider,
  setProviderGatewayEnabled,
  upsertGatewayProvider,
} from "@sma1lboy/rove-core/state/integrations/provider-gateway.ts"
import { validateBindHost, validateProviderId, validateProviderInput } from "@sma1lboy/rove-daemon/gateway/config.ts"
import {
  type GatewayCredentialDeps,
  deleteGatewayProviderKey,
  describeProviderKeySource,
  effectiveProviderKeyEnv,
  isGatewayKeychainSupported,
  setGatewayProviderKey,
  unsupportedKeychainMessage,
} from "@sma1lboy/rove-daemon/gateway/keychain.ts"
import type { GatewayInjectMode, ProviderGatewayStatus } from "@sma1lboy/rove-daemon/gateway/types.ts"
import { defaultDaemonRequest } from "../daemon/daemon-request.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

export interface GatewayCliDeps {
  readonly stdout?: Pick<typeof process.stdout, "write">
  readonly stderr?: Pick<typeof process.stderr, "write">
  readonly exit?: (code: number) => never
  readonly credentialDeps?: GatewayCredentialDeps
  readonly readSecret?: (prompt: string, fromStdin: boolean) => Promise<string>
  readonly daemonRequest?: <T = unknown>(name: string, payload?: unknown) => Promise<T>
}

export function usage(): string {
  return [
    `Usage: ${CLI_NAME} gateway <${SUBCOMMAND_VERBS.gateway.join("|")}> [options]`,
    "",
    "Manage the optional local 127.0.0.1 provider gateway (disabled by default).",
    "",
    "Commands:",
    "  status [--json]                  Show gateway runtime status and provider health",
    "  enable [--port N] [--host IP] [--inject headless|off]",
    "                                   Enable the local loopback gateway and reload daemon",
    "  disable                          Disable the gateway and reload daemon",
    "  list                             List configured providers (sorted by priority)",
    "  add <id> --protocol anthropic|openai --base-url <url> --models <csv>",
    "      [--priority N] [--api-key-env VAR] [--model-map from=to,...]",
    "                                   Add or update a provider entry (no secrets in config)",
    "  remove <id> [--purge-key]        Remove a provider (optionally delete Keychain key)",
    "  set-key <id> [--stdin]           Store an upstream API key in OS Keychain (macOS)",
    "  delete-key <id>                  Delete a stored API key from OS Keychain (macOS)",
    "  reset-cooldown [id]              Clear provider cooldown on the running daemon",
    "",
  ].join("\n")
}

async function defaultReadSecret(promptText: string, fromStdin: boolean): Promise<string> {
  if (fromStdin || !process.stdin.isTTY) {
    const chunks: Buffer[] = []
    for await (const chunk of process.stdin) {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk)
    }
    return Buffer.concat(chunks).toString("utf8").trim()
  }
  return (await promptHidden(promptText)).trim()
}

async function reloadDaemonBestEffort(
  request: <T = unknown>(name: string, payload?: unknown) => Promise<T>,
): Promise<ProviderGatewayStatus | null> {
  try {
    return await request<ProviderGatewayStatus>("gateway.reload", {})
  } catch {
    return null
  }
}

function parseModelMap(raw: string): Record<string, string> | null {
  const map: Record<string, string> = {}
  for (const part of raw.split(",")) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const eq = trimmed.indexOf("=")
    if (eq <= 0 || eq === trimmed.length - 1) return null
    map[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim()
  }
  return map
}

function formatStatusText(status: ProviderGatewayStatus, daemonReachable: boolean): string {
  const lines: string[] = [
    `Provider gateway: ${status.enabled ? "enabled" : "disabled"} (${status.running ? `listening on ${status.baseUrl}` : daemonReachable ? "stopped" : "daemon not running"})`,
    `  injectMode: ${status.injectMode} | keychain: ${status.keychainSupported ? "macOS security CLI" : "env-only fallback"}`,
  ]
  if (status.providers.length === 0) {
    lines.push("  providers: (none configured)")
  } else {
    lines.push("  providers:")
    for (const p of status.providers) {
      const state = !p.enabled ? "disabled" : p.inCooldown ? `cooldown until ${p.cooldownUntil}` : "ready"
      const keyLabel = p.keySource === "none" ? `none (set Keychain or ${p.apiKeyEnv})` : p.keySource
      lines.push(
        `    - ${p.id} [priority=${p.priority}, ${p.protocol}, ${state}] ${p.baseUrl} | models=${p.models.join(",")} | key=${keyLabel} | req=${p.requests} failovers=${p.failovers}`,
      )
    }
  }
  return `${lines.join("\n")}\n`
}

interface GatewayRuntime {
  readonly out: Pick<typeof process.stdout, "write">
  readonly credDeps?: GatewayCredentialDeps
  readonly readSecret: (prompt: string, fromStdin: boolean) => Promise<string>
  readonly daemonRequest: <T = unknown>(name: string, payload?: unknown) => Promise<T>
  readonly fail: (message: string, code?: number) => never
}

async function handleGatewayStatus(rt: GatewayRuntime, rest: readonly string[]): Promise<void> {
  const asJson = switchFlag(rest, "--json")
  if (asJson === undefined) return rt.fail("--json takes true or false")
  const bad = rest.find((a) => !argvHasFlag([a], "--json"))
  if (bad) return rt.fail(`unknown flag "${bad}"`)

  let live: ProviderGatewayStatus | null = null
  try {
    live = await rt.daemonRequest<ProviderGatewayStatus>("gateway.status", {})
  } catch {
    live = null
  }
  if (live) {
    if (asJson) rt.out.write(`${JSON.stringify(live, null, 2)}\n`)
    else rt.out.write(formatStatusText(live, true))
    return
  }
  const cfg = loadProviderGatewayConfig()
  const offline: ProviderGatewayStatus = {
    enabled: cfg.enabled,
    running: false,
    host: cfg.host,
    port: null,
    baseUrl: null,
    injectMode: cfg.injectMode,
    keychainSupported: isGatewayKeychainSupported(rt.credDeps),
    providers: [...cfg.providers]
      .sort((a, b) => a.priority - b.priority)
      .map((p) => ({
        id: p.id,
        protocol: p.protocol,
        baseUrl: p.baseUrl,
        priority: p.priority,
        models: p.models,
        enabled: p.enabled,
        keySource: describeProviderKeySource(p, rt.credDeps),
        apiKeyEnv: effectiveProviderKeyEnv(p),
        inCooldown: false,
        cooldownUntil: null,
        consecutiveFailures: 0,
        lastStatus: null,
        lastError: null,
        lastSuccessAt: null,
        requests: 0,
        failovers: 0,
      })),
  }
  if (asJson) rt.out.write(`${JSON.stringify(offline, null, 2)}\n`)
  else rt.out.write(formatStatusText(offline, false))
}

async function handleGatewayEnable(rt: GatewayRuntime, rest: readonly string[]): Promise<void> {
  let port: number | undefined
  let host: "127.0.0.1" | "::1" | undefined
  let injectMode: GatewayInjectMode | undefined
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]
    const portMatch = matchFlagValue(rest, i, ["--port"])
    if (portMatch.matched) {
      const parsed = parseStrictInt(portMatch.value, { min: 0, max: 65535 })
      if (parsed === undefined) return rt.fail(`invalid --port "${portMatch.value ?? ""}"`)
      port = parsed
      i = portMatch.nextIndex
      continue
    }
    const hostMatch = matchFlagValue(rest, i, ["--host"])
    if (hostMatch.matched) {
      const valid = validateBindHost(hostMatch.value)
      if (!valid)
        return rt.fail(`--host must be a literal loopback IP ("127.0.0.1" or "::1"), got "${hostMatch.value ?? ""}"`)
      host = valid
      i = hostMatch.nextIndex
      continue
    }
    const injectMatch = matchFlagValue(rest, i, ["--inject"])
    if (injectMatch.matched) {
      if (injectMatch.value !== "headless" && injectMatch.value !== "off") {
        return rt.fail(`--inject must be "headless" or "off", got "${injectMatch.value ?? ""}"`)
      }
      injectMode = injectMatch.value
      i = injectMatch.nextIndex
      continue
    }
    return rt.fail(`unknown flag "${arg}"`)
  }
  const saved = setProviderGatewayEnabled(true, { host, port, injectMode })
  const live = await reloadDaemonBestEffort(rt.daemonRequest)
  if (live?.running && live.baseUrl) {
    rt.out.write(`provider gateway enabled and listening on ${live.baseUrl} (injectMode=${saved.injectMode})\n`)
  } else {
    rt.out.write(
      `provider gateway enabled in config (host=${saved.host}, port=${saved.port}, injectMode=${saved.injectMode}); start or restart the daemon to bind\n`,
    )
  }
}

async function handleGatewayAdd(rt: GatewayRuntime, rest: readonly string[]): Promise<void> {
  let id = ""
  let protocol = ""
  let baseUrl = ""
  let models: string[] = []
  let priority: number | undefined
  let apiKeyEnv: string | undefined
  let modelMap: Record<string, string> | undefined
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i]
    const protoMatch = matchFlagValue(rest, i, ["--protocol"])
    if (protoMatch.matched) {
      protocol = protoMatch.value ?? ""
      i = protoMatch.nextIndex
      continue
    }
    const urlMatch = matchFlagValue(rest, i, ["--base-url"])
    if (urlMatch.matched) {
      baseUrl = urlMatch.value ?? ""
      i = urlMatch.nextIndex
      continue
    }
    const modelsMatch = matchFlagValue(rest, i, ["--models"])
    if (modelsMatch.matched) {
      models = (modelsMatch.value ?? "")
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean)
      i = modelsMatch.nextIndex
      continue
    }
    const prioMatch = matchFlagValue(rest, i, ["--priority"])
    if (prioMatch.matched) {
      const n = parseStrictInt(prioMatch.value)
      if (n === undefined) return rt.fail(`invalid --priority "${prioMatch.value ?? ""}"`)
      priority = n
      i = prioMatch.nextIndex
      continue
    }
    const envMatch = matchFlagValue(rest, i, ["--api-key-env"])
    if (envMatch.matched) {
      apiKeyEnv = envMatch.value ?? ""
      i = envMatch.nextIndex
      continue
    }
    const mapMatch = matchFlagValue(rest, i, ["--model-map"])
    if (mapMatch.matched) {
      const parsed = parseModelMap(mapMatch.value ?? "")
      if (!parsed) return rt.fail("--model-map must be comma-separated from=to pairs")
      modelMap = parsed
      i = mapMatch.nextIndex
      continue
    }
    if (flag === "--api-key" || flag === "--key" || flag.startsWith("--api-key=") || flag.startsWith("--key=")) {
      return rt.fail("never pass API keys on the command line — use `rove gateway set-key <id>` or `--api-key-env VAR`")
    }
    if (flag.startsWith("-")) {
      return rt.fail(`unknown flag "${flag}"`)
    }
    if (!id) {
      id = flag
      continue
    }
    return rt.fail(`unexpected argument "${flag}"`)
  }
  if (!id) return rt.fail("provider id is required")
  const validated = validateProviderInput({ id, protocol, baseUrl, models, priority, apiKeyEnv, modelMap })
  if (!validated.ok) return rt.fail(validated.error)
  upsertGatewayProvider(validated.provider)
  await reloadDaemonBestEffort(rt.daemonRequest)
  rt.out.write(
    `saved provider "${validated.provider.id}" (${validated.provider.protocol}, priority=${validated.provider.priority}, models=${validated.provider.models.join(",")})\n`,
  )
}

async function handleGatewayRemove(rt: GatewayRuntime, rest: readonly string[]): Promise<void> {
  const purgeKey = switchFlag(rest, "--purge-key")
  if (purgeKey === undefined) return rt.fail("--purge-key takes true or false")
  const nonPurge = rest.filter((a) => !argvHasFlag([a], "--purge-key"))
  const bad = nonPurge.find((a) => a.startsWith("-"))
  if (bad) return rt.fail(`unknown flag "${bad}"`)
  if (nonPurge.length !== 1)
    return rt.fail(nonPurge.length === 0 ? "provider id is required" : `unexpected argument "${nonPurge[1]}"`)
  const id = nonPurge[0] as string
  const existing = loadProviderGatewayConfig().providers.find((p) => p.id === id)
  const { removed } = removeGatewayProvider(id)
  if (!removed) return rt.fail(`provider "${id}" not found`, 1)
  const purged = purgeKey
    ? deleteGatewayProviderKey(id, { account: existing?.keychainAccount, deps: rt.credDeps })
    : false
  await reloadDaemonBestEffort(rt.daemonRequest)
  const note = purgeKey ? (purged ? " (purged keychain entry)" : " (no keychain entry purged)") : ""
  rt.out.write(`removed provider "${id}"${note}\n`)
}

async function handleGatewaySetKey(rt: GatewayRuntime, rest: readonly string[]): Promise<void> {
  const fromStdin = switchFlag(rest, "--stdin")
  if (fromStdin === undefined) return rt.fail("--stdin takes true or false")
  const nonStdin = rest.filter((a) => !argvHasFlag([a], "--stdin"))
  const bad = nonStdin.find((a) => a.startsWith("-"))
  if (bad) return rt.fail(`unknown flag "${bad}" (keys are read from stdin or a hidden prompt, never argv)`)
  if (nonStdin.length !== 1)
    return rt.fail(nonStdin.length === 0 ? "provider id is required" : `unexpected argument "${nonStdin[1]}"`)
  const id = nonStdin[0] as string
  if (!validateProviderId(id)) return rt.fail(`invalid provider id "${id}"`)
  const existing = loadProviderGatewayConfig().providers.find((p) => p.id === id)
  if (!isGatewayKeychainSupported(rt.credDeps)) {
    return rt.fail(unsupportedKeychainMessage(id, existing?.apiKeyEnv), 1)
  }
  const secret = await rt.readSecret(`API key for provider "${id}": `, fromStdin)
  if (!secret) return rt.fail("empty API key; nothing stored", 1)
  const ok = setGatewayProviderKey(id, secret, { account: existing?.keychainAccount, deps: rt.credDeps })
  if (!ok) return rt.fail(`failed to store API key for "${id}" in macOS Keychain`, 1)
  rt.out.write(`stored API key for "${id}" in macOS Keychain (never written to plain files)\n`)
}

function handleGatewayDeleteKey(rt: GatewayRuntime, rest: readonly string[]): void {
  const id = rest[0]
  if (!id || id.startsWith("-") || rest.length > 1) rt.fail("provider id is required")
  if (!validateProviderId(id)) rt.fail(`invalid provider id "${id}"`)
  const existing = loadProviderGatewayConfig().providers.find((p) => p.id === id)
  if (!isGatewayKeychainSupported(rt.credDeps)) {
    rt.fail(unsupportedKeychainMessage(id, existing?.apiKeyEnv), 1)
  }
  const deleted = deleteGatewayProviderKey(id, { account: existing?.keychainAccount, deps: rt.credDeps })
  rt.out.write(deleted ? `deleted Keychain API key for "${id}"\n` : `no Keychain API key found for "${id}"\n`)
}

export async function runGatewaySubcommand(argv: readonly string[], deps: GatewayCliDeps = {}): Promise<void> {
  const out = deps.stdout ?? process.stdout
  const err = deps.stderr ?? process.stderr
  const exit = deps.exit ?? ((code: number) => process.exit(code))
  const fail = (message: string, code = 2): never => {
    err.write(`${CLI_NAME} gateway: ${message}\n`)
    if (code === 2) err.write(`\n${usage()}`)
    return exit(code)
  }
  const rt: GatewayRuntime = {
    out,
    credDeps: deps.credentialDeps,
    readSecret: deps.readSecret ?? defaultReadSecret,
    daemonRequest: deps.daemonRequest ?? defaultDaemonRequest,
    fail,
  }

  const [verb = "status", ...rest] = argv
  if (verb === "-h" || verb === "--help" || verb === "help") {
    out.write(usage())
    return
  }
  if (!SUBCOMMAND_VERBS.gateway.includes(verb)) return fail(`unknown command "${verb}"`)
  if (hasHelpFlag(rest)) {
    out.write(usage())
    return
  }

  if (verb === "status") return handleGatewayStatus(rt, rest)
  if (verb === "enable") return handleGatewayEnable(rt, rest)
  if (verb === "disable") {
    if (rest.length > 0) return fail(`unexpected argument "${rest[0]}"`)
    setProviderGatewayEnabled(false)
    await reloadDaemonBestEffort(rt.daemonRequest)
    out.write("provider gateway disabled\n")
    return
  }
  if (verb === "list") {
    if (rest.length > 0) return fail(`unexpected argument "${rest[0]}"`)
    const sorted = [...loadProviderGatewayConfig().providers].sort((a, b) => a.priority - b.priority)
    if (sorted.length === 0) {
      out.write("no gateway providers configured\n")
      return
    }
    for (const p of sorted) {
      const source = describeProviderKeySource(p, rt.credDeps)
      out.write(
        `${p.id}\tpriority=${p.priority}\tprotocol=${p.protocol}\tkey=${source}\tmodels=${p.models.join(",")}\t${p.baseUrl}\n`,
      )
    }
    return
  }
  if (verb === "add") return handleGatewayAdd(rt, rest)
  if (verb === "remove") return handleGatewayRemove(rt, rest)
  if (verb === "set-key") return handleGatewaySetKey(rt, rest)
  if (verb === "delete-key") return handleGatewayDeleteKey(rt, rest)
  if (verb === "reset-cooldown") {
    if (rest.length > 1) return fail(`unexpected argument "${rest[1]}"`)
    const providerId = rest[0]
    try {
      const res = await rt.daemonRequest<{ reset: number }>("gateway.resetCooldown", providerId ? { providerId } : {})
      out.write(`cleared cooldown for ${res.reset} provider(s)\n`)
    } catch (e) {
      return fail(`daemon unavailable: ${e instanceof Error ? e.message : String(e)}`, 1)
    }
  }
}
