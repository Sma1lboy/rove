import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import {
  getCustomEngineIds,
  getDisabledEngineIds,
  getEngineOrder,
  inEngineOrder,
} from "@sma1lboy/rove-core/state/repos/repos.ts"
import { BUILTIN_VENDORS, type BuiltinVendorId, type VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { findBobBinary } from "../adapters/bob-local/binary"
import { findClaudeBinary } from "../adapters/claude-code-local/binary"
import { findCodexBinary } from "../adapters/codex-local/binary"
import { findCopilotBinary } from "../adapters/copilot-local/binary"
import { findKimiBinary } from "../adapters/kimi-local/binary"
import { findOmpBinary, findPiBinary } from "../adapters/pi-local/binary"
import { CONTRIB_ENGINES, CONTRIB_ENGINE_IDS, modEngineIds } from "../core/contrib-engines"
import {
  bobAuthSecretsPath,
  claudeGlobalConfigPath,
  codexAuthPath,
  copilotConfigPath,
  kimiCredentialsPath,
} from "../core/vendor-home"
import { userHome } from "../core/vendor-home.ts"
import { readTextFileSyncBounded } from "../history/file-bounds"
import { BinaryNotFoundError } from "./binary-discovery"

export type ClaudeAccount =
  | {
      kind: "oauth"
      email: string
      organization?: string
      displayName?: string
      billingType?: string
      plan?: string
    }
  | { kind: "none" }

export type CodexAccount = { kind: "chatgpt"; email: string; plan?: string } | { kind: "apikey" } | { kind: "none" }

export type CopilotAccount =
  | { kind: "token"; source: "COPILOT_GITHUB_TOKEN" | "GH_TOKEN" | "GITHUB_TOKEN" }
  | { kind: "oauth" }
  | { kind: "none" }

export type KimiAccount = { kind: "oauth" } | { kind: "none" }

export type BobAccount = { kind: "oauth" } | { kind: "none" }

export type BinaryStatus = { found: true; path: string } | { found: false; error: string }

export interface EngineAccountStatus<A> {
  binary: BinaryStatus
  account: A
  accountError?: string
}

export interface DetectDeps {
  readFile(path: string): string | null
  env(name: string): string | undefined
  home(): string
  findClaudeBinary(): Promise<string>
  findCodexBinary(): Promise<string>
  findBobBinary(): Promise<string>
  findCopilotBinary(): Promise<string>
  findKimiBinary(): Promise<string>
  findPiBinary(): Promise<string>
  findOmpBinary(): Promise<string>
}

const defaultDeps: DetectDeps = {
  readFile(p: string): string | null {
    return readTextFileSyncBounded(p)
  },
  env(name) {
    return process.env[name]
  },
  home() {
    return userHome()
  },
  findClaudeBinary() {
    return findClaudeBinary()
  },
  findCodexBinary() {
    return findCodexBinary()
  },
  findBobBinary() {
    return findBobBinary()
  },
  findCopilotBinary() {
    return findCopilotBinary()
  },
  findKimiBinary() {
    return findKimiBinary()
  },
  findPiBinary() {
    return findPiBinary()
  },
  findOmpBinary() {
    return findOmpBinary()
  },
}

function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  const parts = jwt.split(".")
  if (parts.length !== 3) return null
  const payload = parts[1]
  if (!payload) return null
  const b64 = payload.replace(/-/g, "+").replace(/_/g, "/")
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4)
  try {
    const json = Buffer.from(padded, "base64").toString("utf8")
    const obj = JSON.parse(json)
    return typeof obj === "object" && obj !== null ? (obj as Record<string, unknown>) : null
  } catch {
    return null
  }
}

async function probeBinary(probe: () => Promise<string>): Promise<BinaryStatus> {
  try {
    const p = await probe()
    return { found: true, path: p }
  } catch (err) {
    if (err instanceof BinaryNotFoundError) return { found: false, error: "not found on PATH" }
    return { found: false, error: errorMessage(err) }
  }
}

const VENDOR_CACHE_TTL_MS = 5_000

let cachedDefaultVendors: { at: number; promise: Promise<readonly VendorId[]> } | null = null
let cachedContribVendors: { at: number; ids: readonly VendorId[] } | null = null

const BUILTIN_BINARY_PROBES: Readonly<Record<BuiltinVendorId, (deps: DetectDeps) => Promise<string>>> = {
  claude: (deps) => deps.findClaudeBinary(),
  codex: (deps) => deps.findCodexBinary(),
  copilot: (deps) => deps.findCopilotBinary(),
  kimi: (deps) => deps.findKimiBinary(),
  pi: (deps) => deps.findPiBinary(),
  omp: (deps) => deps.findOmpBinary(),
  bob: (deps) => deps.findBobBinary(),
}

async function probeAvailableVendors(deps: DetectDeps): Promise<readonly VendorId[]> {
  const detected = await Promise.all(
    BUILTIN_VENDORS.map(async (vendor) =>
      (await probeBinary(() => BUILTIN_BINARY_PROBES[vendor](deps))).found ? vendor : null,
    ),
  )
  return detected.filter((v): v is BuiltinVendorId => v !== null)
}

export function detectAvailableVendors(deps: DetectDeps = defaultDeps): Promise<readonly VendorId[]> {
  if (deps !== defaultDeps) return probeAvailableVendors(deps)
  if (cachedDefaultVendors && Date.now() - cachedDefaultVendors.at < VENDOR_CACHE_TTL_MS) {
    return cachedDefaultVendors.promise
  }
  const entry: { at: number; promise: Promise<readonly VendorId[]> } = {
    at: Date.now(),
    promise: probeAvailableVendors(deps).catch((err) => {
      if (cachedDefaultVendors === entry) cachedDefaultVendors = null
      throw err
    }),
  }
  cachedDefaultVendors = entry
  return entry.promise
}

export function resetAvailableVendorsCache(): void {
  cachedDefaultVendors = null
  cachedContribVendors = null
}

export async function installedEngineIds(deps: DetectDeps = defaultDeps): Promise<readonly VendorId[]> {
  const builtins = await detectAvailableVendors(deps)
  const contrib = detectContribEngines(deps === defaultDeps)
  return inEngineOrder([...new Set([...builtins, ...getCustomEngineIds(), ...contrib])], getEngineOrder(), (id) => id)
}

export async function availableEngineIds(deps: DetectDeps = defaultDeps): Promise<readonly VendorId[]> {
  const disabled = new Set(getDisabledEngineIds())
  return (await installedEngineIds(deps)).filter((id) => !disabled.has(id))
}

function detectContribEngines(useCache: boolean): readonly VendorId[] {
  const now = Date.now()
  let bins: readonly VendorId[]
  if (useCache && cachedContribVendors && now - cachedContribVendors.at < VENDOR_CACHE_TTL_MS) {
    bins = cachedContribVendors.ids
  } else {
    const which: ((bin: string) => string | null) | undefined = globalThis.Bun?.which
    bins = which
      ? CONTRIB_ENGINE_IDS.filter((id) => {
          const bin = CONTRIB_ENGINES[id]?.defaultCommand[0]
          return bin ? which(bin) !== null : false
        })
      : []
    if (useCache) cachedContribVendors = { at: now, ids: bins }
  }
  return [...bins, ...modEngineIds()]
}

function claudePlan(o: Record<string, unknown>): string | undefined {
  const display = typeof o.planDisplayName === "string" ? o.planDisplayName.trim() : ""
  if (display) return display.toLowerCase()
  const orgType = typeof o.organizationType === "string" ? o.organizationType.trim().toLowerCase() : ""
  if (!orgType) return undefined
  const stripped = orgType.replace(/^claude_/, "")
  return stripped || undefined
}

export async function detectClaudeAccount(deps: DetectDeps = defaultDeps): Promise<EngineAccountStatus<ClaudeAccount>> {
  const binary = await probeBinary(() => deps.findClaudeBinary())
  const configPath = claudeGlobalConfigPath(deps.env, deps.home())
  let raw: string | null
  try {
    raw = deps.readFile(configPath)
  } catch (err) {
    return {
      binary,
      account: { kind: "none" },
      accountError: `read ${configPath}: ${errorMessage(err)}`,
    }
  }
  if (raw === null) return { binary, account: { kind: "none" } }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    return {
      binary,
      account: { kind: "none" },
      accountError: `parse ${configPath}: ${errorMessage(err)}`,
    }
  }
  const oauth = (parsed as { oauthAccount?: unknown } | null)?.oauthAccount
  if (!oauth || typeof oauth !== "object") return { binary, account: { kind: "none" } }
  const o = oauth as Record<string, unknown>
  const email = typeof o.emailAddress === "string" ? o.emailAddress : undefined
  if (!email) return { binary, account: { kind: "none" } }
  const plan = claudePlan(o)
  return {
    binary,
    account: {
      kind: "oauth",
      email,
      organization: typeof o.organizationName === "string" ? o.organizationName : undefined,
      displayName: typeof o.displayName === "string" ? o.displayName : undefined,
      billingType: typeof o.billingType === "string" ? o.billingType : undefined,
      ...(plan ? { plan } : {}),
    },
  }
}

export async function detectCodexAccount(deps: DetectDeps = defaultDeps): Promise<EngineAccountStatus<CodexAccount>> {
  const binary = await probeBinary(() => deps.findCodexBinary())
  const authPath = codexAuthPath(deps.env, deps.home())
  let raw: string | null
  try {
    raw = deps.readFile(authPath)
  } catch (err) {
    return {
      binary,
      account: { kind: "none" },
      accountError: `read ${authPath}: ${errorMessage(err)}`,
    }
  }
  if (raw === null) return { binary, account: { kind: "none" } }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    return {
      binary,
      account: { kind: "none" },
      accountError: `parse ${authPath}: ${errorMessage(err)}`,
    }
  }
  const obj = (parsed ?? {}) as Record<string, unknown>
  const tokens = obj.tokens as { id_token?: unknown } | undefined
  const idToken = typeof tokens?.id_token === "string" ? tokens.id_token : undefined
  if (idToken) {
    const payload = decodeJwtPayload(idToken)
    if (!payload) {
      return {
        binary,
        account: { kind: "none" },
        accountError: "codex id_token: malformed JWT",
      }
    }
    const email = typeof payload.email === "string" ? payload.email : undefined
    const authClaimRaw = payload["https://api.openai.com/auth"]
    const authClaim = isObject(authClaimRaw) ? authClaimRaw : undefined
    const plan = typeof authClaim?.chatgpt_plan_type === "string" ? authClaim.chatgpt_plan_type : undefined
    if (email) return { binary, account: { kind: "chatgpt", email, plan } }
    return { binary, account: { kind: "none" }, accountError: "codex id_token: no email claim" }
  }
  const apiKey = obj.OPENAI_API_KEY
  if (typeof apiKey === "string" && apiKey.length > 0) {
    return { binary, account: { kind: "apikey" } }
  }
  return { binary, account: { kind: "none" } }
}

export async function detectCopilotAccount(
  deps: DetectDeps = defaultDeps,
): Promise<EngineAccountStatus<CopilotAccount>> {
  const binary = await probeBinary(() => deps.findCopilotBinary())
  for (const source of ["COPILOT_GITHUB_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"] as const) {
    if (deps.env(source)?.trim()) return { binary, account: { kind: "token", source } }
  }

  const configPath = copilotConfigPath(deps.env, deps.home())
  let raw: string | null
  try {
    raw = deps.readFile(configPath)
  } catch (err) {
    return {
      binary,
      account: { kind: "none" },
      accountError: `read ${configPath}: ${errorMessage(err)}`,
    }
  }
  if (raw === null) return { binary, account: { kind: "none" } }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    return {
      binary,
      account: { kind: "none" },
      accountError: `parse ${configPath}: ${errorMessage(err)}`,
    }
  }

  if (!isObject(parsed)) return { binary, account: { kind: "none" } }
  if (
    hasStringDeep(parsed, [
      "github_token",
      "oauth_token",
      "access_token",
      "token",
      "selectedUser",
      "currentUser",
      "user",
    ])
  ) {
    return { binary, account: { kind: "oauth" } }
  }
  return { binary, account: { kind: "none" } }
}

export async function detectBobAccount(deps: DetectDeps = defaultDeps): Promise<EngineAccountStatus<BobAccount>> {
  const binary = await probeBinary(() => deps.findBobBinary())
  const secretsPath = bobAuthSecretsPath(deps.home())
  let raw: string | null
  try {
    raw = deps.readFile(secretsPath)
  } catch (err) {
    return { binary, account: { kind: "none" }, accountError: `read ${secretsPath}: ${errorMessage(err)}` }
  }
  if (raw === null) return { binary, account: { kind: "none" } }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    return { binary, account: { kind: "none" }, accountError: `parse ${secretsPath}: ${errorMessage(err)}` }
  }
  if (!isObject(parsed)) return { binary, account: { kind: "none" } }
  const signedIn = Object.entries(parsed).some(
    ([key, value]) => key.startsWith("bob.auth.tokens-") && typeof value === "string" && value.length > 0,
  )
  return { binary, account: signedIn ? { kind: "oauth" } : { kind: "none" } }
}

export async function detectKimiAccount(deps: DetectDeps = defaultDeps): Promise<EngineAccountStatus<KimiAccount>> {
  const binary = await probeBinary(() => deps.findKimiBinary())
  const credPath = kimiCredentialsPath(deps.env, deps.home())
  let raw: string | null
  try {
    raw = deps.readFile(credPath)
  } catch (err) {
    return { binary, account: { kind: "none" }, accountError: `read ${credPath}: ${errorMessage(err)}` }
  }
  if (raw === null) return { binary, account: { kind: "none" } }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    return { binary, account: { kind: "none" }, accountError: `parse ${credPath}: ${errorMessage(err)}` }
  }
  if (!isObject(parsed)) return { binary, account: { kind: "none" } }
  const token = parsed.access_token
  if (typeof token === "string" && token.length > 0) return { binary, account: { kind: "oauth" } }
  return { binary, account: { kind: "none" } }
}

function hasStringDeep(value: unknown, interestingKeys: readonly string[], depth = 0): boolean {
  if (depth > 4 || !isObject(value)) return false
  for (const [key, entry] of Object.entries(value)) {
    if (interestingKeys.includes(key) && typeof entry === "string" && entry.length > 0) return true
    if (isObject(entry) && hasStringDeep(entry, interestingKeys, depth + 1)) return true
  }
  return false
}
