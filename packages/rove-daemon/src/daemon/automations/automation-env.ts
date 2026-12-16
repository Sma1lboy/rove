import type { Automation } from "./automation-contracts.ts"

export interface AutomationEnvPolicy {
  readonly scrubEnv?: boolean
  readonly envAllow?: readonly string[]
  readonly blockedValues?: readonly string[]
}

export interface FilterAutomationEnvOptions extends AutomationEnvPolicy {
  readonly extraEnv?: Readonly<Record<string, string>>
}

export const ENV_VAR_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/

export const SAFE_BASE_ENV_KEYS: ReadonlySet<string> = new Set([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TERM",
  "COLORTERM",
  "TMPDIR",
  "TEMP",
  "TMP",
  "TZ",
  "PWD",
  "OLDPWD",
  "SHLVL",
  "HOSTNAME",
  "EDITOR",
  "VISUAL",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "XDG_STATE_HOME",
  "XDG_RUNTIME_DIR",
  "SYSTEMROOT",
  "COMSPEC",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "PATHEXT",
  "WINDIR",
])

const INTERNAL_ROVE_AUTH_KEYS: ReadonlySet<string> = new Set([
  "ROVE_WEB_TOKEN",
  "VITE_ROVE_WEB_TOKEN",
  "ROVE_BRIDGE_TOKEN",
  "ROVE_INBOX_TOKEN",
  "ROVE_WEBHOOK_SECRET",
  "ROVE_AUTH_TOKEN",
  "ROVE_DAEMON_TOKEN",
  "ROVE_GATEWAY_TOKEN",
])

const INTERNAL_ROVE_AUTH_PATTERNS: readonly RegExp[] = [
  /^ROVE_GATEWAY_KEY_/i,
  /^ROVE_(?:.*_)?(?:SECRET|TOKEN|API_KEY|APIKEY|PASSWORD|PASSWD|PRIVATE_KEY)(?:_|$)/i,
]

const SENSITIVE_ENV_PATTERNS: readonly RegExp[] = [
  /(?:^|_)SECRET/i,
  /(?:^|_)TOKEN/i,
  /(?:^|_)API_KEY/i,
  /(?:^|_)APIKEY/i,
  /(?:^|_)PASSWORD/i,
  /(?:^|_)PASSWD/i,
  /(?:^|_)PRIVATE_KEY/i,
  /(?:^|_)ACCESS_KEY/i,
  /(?:^|_)CREDENTIAL/i,
  /(?:^|_)(?:AUTH|SIGNING|ENCRYPTION|MASTER|CLIENT|SERVICE)_KEY(?:_|$)/i,
  /^AWS_/i,
  /^PGPASSWORD$/i,
  /^(?:DATABASE|DB|POSTGRES|POSTGRESQL|MYSQL|REDIS)_URL$/i,
  /^MONGO(?:DB)?_URI$/i,
  /(?:^|_)PAT$/i,
]

const SUBSTRING_SECRET_MIN_LEN = 16

export function isValidEnvVarName(value: string): boolean {
  return ENV_VAR_NAME_RE.test(value)
}

export function normalizeEnvAllow(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== "string") continue
    const trimmed = item.trim()
    if (trimmed && isValidEnvVarName(trimmed)) seen.add(trimmed)
  }
  return seen.size > 0 ? [...seen] : undefined
}

export function parseEnvAllow(value: unknown): string[] | null {
  if (value === null) return null
  if (!Array.isArray(value)) throw new Error("envAllow must be an array of env var names or null")
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== "string") throw new Error("envAllow entries must be strings")
    const trimmed = item.trim()
    if (!isValidEnvVarName(trimmed)) {
      throw new Error(`invalid envAllow variable name: ${item}`)
    }
    seen.add(trimmed)
  }
  return [...seen]
}

export function parseAutomationEnvPolicy(value: unknown): AutomationEnvPolicy | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  const scrubEnv = raw.scrubEnv === true ? true : undefined
  const envAllow = normalizeEnvAllow(raw.envAllow)
  const blockedValues = Array.isArray(raw.blockedValues)
    ? raw.blockedValues.filter((item): item is string => typeof item === "string" && item.length > 0)
    : []
  return {
    ...(scrubEnv ? { scrubEnv: true } : {}),
    ...(envAllow ? { envAllow } : {}),
    ...(blockedValues.length > 0 ? { blockedValues } : {}),
  }
}

export function isInternalRoveAuthEnvKey(key: string): boolean {
  const upper = key.toUpperCase()
  if (INTERNAL_ROVE_AUTH_KEYS.has(upper)) return true
  return INTERNAL_ROVE_AUTH_PATTERNS.some((pattern) => pattern.test(key))
}

export function isSafeBaseEnvKey(key: string): boolean {
  if (SAFE_BASE_ENV_KEYS.has(key.toUpperCase())) return true
  return key.startsWith("ROVE_") && !isInternalRoveAuthEnvKey(key)
}

export function isSensitiveEnvKey(key: string): boolean {
  if (isInternalRoveAuthEnvKey(key)) return true
  if (isSafeBaseEnvKey(key)) return false
  return SENSITIVE_ENV_PATTERNS.some((pattern) => pattern.test(key))
}

function leaksBlockedValue(value: string, blockedValues: readonly string[]): boolean {
  for (const secret of blockedValues) {
    if (value === secret) return true
    if (secret.length >= SUBSTRING_SECRET_MIN_LEN && value.includes(secret)) return true
  }
  return false
}

export function automationEnvPolicy(
  automation: Pick<Automation, "scrubEnv" | "envAllow" | "webhook">,
): AutomationEnvPolicy {
  return {
    ...(automation.scrubEnv === true ? { scrubEnv: true } : {}),
    ...(automation.envAllow?.length ? { envAllow: [...automation.envAllow] } : {}),
    ...(automation.webhook?.secret ? { blockedValues: [automation.webhook.secret] } : {}),
  }
}

export function automationSessionEnvPolicy(
  automation: Pick<Automation, "scrubEnv" | "envAllow" | "webhook">,
): AutomationEnvPolicy | undefined {
  if (automation.scrubEnv !== true && !automation.webhook?.secret) return undefined
  return automationEnvPolicy(automation)
}

export function filterAutomationEnv(
  baseEnv: Readonly<Record<string, string | undefined>>,
  options: FilterAutomationEnvOptions = {},
): Record<string, string> {
  const scrub = options.scrubEnv === true
  const allow = new Set(options.envAllow ?? [])
  const blockedValues = (options.blockedValues ?? []).filter((secret) => secret.length > 0)
  const merged: Record<string, string | undefined> = options.extraEnv
    ? { ...baseEnv, ...options.extraEnv }
    : { ...baseEnv }
  const out: Record<string, string> = {}

  for (const [key, value] of Object.entries(merged)) {
    if (value === undefined) continue
    if (isInternalRoveAuthEnvKey(key)) continue
    if (leaksBlockedValue(value, blockedValues)) continue
    if (scrub && !allow.has(key) && isSensitiveEnvKey(key)) continue
    out[key] = value
  }

  return out
}
