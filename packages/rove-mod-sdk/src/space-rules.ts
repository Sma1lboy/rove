/** The decisions every side of a space must make the same way. Pure: no clock, no files, no network. */
import {
  SPACE_EXTERNAL_PREFIX,
  SPACE_KEY,
  SPACE_LIMITS,
  type SpaceActor,
  type SpaceBy,
  type SpaceDeclaration,
  SpaceError,
  type SpaceJob,
  type SpaceJson,
  type SpaceLinkOps,
  type SpaceParam,
  type SpaceRequestName,
  type SpaceRole,
  type SpaceWrite,
} from "./space.ts"

const VIEW: ReadonlySet<string> = new Set(["space.open", "space.close", "space.file", "space.report"])
const OPERATE: ReadonlySet<string> = new Set([...VIEW, "space.write", "space.run"])

/** Whether a role may make a request at all. A name that is not listed is the owner's alone. */
export function spaceMay(role: SpaceRole, name: SpaceRequestName | keyof SpaceLinkOps): boolean {
  return role === "owner" || (role === "operate" ? OPERATE : VIEW).has(name)
}

const encoder = new TextEncoder()
export const spaceBytes = (value: unknown): number => encoder.encode(JSON.stringify(value)).length

function isJson(value: unknown, depth = 0): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true
  if (typeof value === "number") return Number.isFinite(value)
  if (typeof value !== "object" || depth >= 32) return false
  if (Array.isArray(value)) return value.every((item) => isJson(item, depth + 1))
  const proto = Object.getPrototypeOf(value)
  return (proto === Object.prototype || proto === null) && Object.values(value).every((v) => isJson(v, depth + 1))
}

/** Reads a batch as it came off the wire, refusing the whole of it for one bad write. */
export function checkSpaceWrites(raw: unknown, actor: SpaceActor): SpaceWrite[] {
  if (!spaceMay(actor.role, "space.write")) throw new SpaceError("SPACE_FORBIDDEN", "this link can only look")
  const bad = (why: string): never => {
    throw new SpaceError("SPACE_BAD_WRITE", why)
  }
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > SPACE_LIMITS.batch)
    return bad(`a write is a list of 1 to ${SPACE_LIMITS.batch}`)
  const seen = new Set<string>()
  return raw.map((item: unknown) => {
    if (typeof item !== "object" || item === null) return bad("a write is an object")
    const { key, value, remove, ifRev } = item as Record<string, unknown>
    if (typeof key !== "string" || !SPACE_KEY.test(key))
      return bad("a key is 1 to 128 letters, digits and . _ : / - and starts with a letter or digit")
    if (seen.has(key)) return bad(`${key} is written twice in one request`)
    seen.add(key)
    if (key.startsWith(SPACE_EXTERNAL_PREFIX) && actor.by.kind !== "mod" && actor.by.kind !== "agent")
      throw new SpaceError(
        "SPACE_FORBIDDEN",
        `${key} is not written: only an agent or the space's own process ([process] in rove-mod.toml) can write keys under ${SPACE_EXTERNAL_PREFIX}. Use a key that does not start with ${SPACE_EXTERNAL_PREFIX}, e.g. card/1`,
      )
    if (ifRev !== undefined && (!Number.isSafeInteger(ifRev) || (ifRev as number) < 0))
      return bad(`${key}: ifRev is a rev, or 0 for "not there yet"`)
    const guard = ifRev === undefined ? {} : { ifRev: ifRev as number }
    if (remove === true) return { key, remove, ...guard }
    if (!isJson(value)) return bad(`${key}: the value is not plain JSON`)
    if (spaceBytes(value) > SPACE_LIMITS.valueBytes)
      return bad(`${key}: a value is at most ${SPACE_LIMITS.valueBytes / 1024} KB`)
    return { key, value: value as SpaceJson, ...guard }
  })
}

/** How much current data an actor may leave behind. */
export const spaceRoom = (actor: SpaceActor): number =>
  actor.role === "owner" ? SPACE_LIMITS.dataBytes : SPACE_LIMITS.guestDataBytes

/** Whether a pattern leaves open which characters it takes: `.`, a negated class, \p{..}, \S, or a letter beyond ASCII. */
function isWide(pattern: string): boolean {
  if (/[^\x20-\x7e]/.test(pattern) || /\\[pPWSDux]/.test(pattern)) return true
  const plain = pattern.replace(/\\./g, "_")
  return plain.includes("[^") || plain.replace(/\[[^\]]*\]/g, "_").includes(".")
}

export const isFreeText = (param: SpaceParam): boolean =>
  param.type === "text" && (param.pattern === undefined || isWide(param.pattern))

const TOKEN = /^[A-Za-z0-9._/+@#:-]+$/
const isToken = (value: string): boolean =>
  TOKEN.test(value) && (value.match(/[A-Za-z]{2,}/g) ?? []).length <= SPACE_LIMITS.fixedWords

const longest = (param: SpaceParam & { type: "text" }): number => {
  if (param.pattern === undefined) return SPACE_LIMITS.freeText
  return isFreeText(param) ? SPACE_LIMITS.patternText : SPACE_LIMITS.fixedText
}

export const hasFreeText = (job: Pick<SpaceJob, "params">): boolean => Object.values(job.params).some(isFreeText)

/**
 * What a press does. `allowed` is the owner's standing permission, which `spaceJobTerms` ties to what the job
 * said when it was given; `shared` is the space's mark.
 */
export function spacePress(o: {
  readonly role: SpaceRole
  readonly job: Pick<SpaceJob, "params">
  readonly allowed: boolean
  readonly shared: boolean
}): "refuse" | "run" | "ask-owner" | "confirm" {
  if (o.role === "view") return "refuse"
  if (o.allowed && !hasFreeText(o.job)) return "run"
  if (o.role === "operate") return "ask-owner"
  return o.shared ? "confirm" : "run"
}

/** The link a guest came in through, from its `by`. */
export const spaceLinkOf = (by: Pick<SpaceBy, "id">): string => by.id.split("#", 1)[0] as string

/** What a standing permission was given for. When this text differs from the one kept with it, it is void. */
export function spaceJobTerms(space: Pick<SpaceDeclaration, "sessions">, job: SpaceJob): string {
  const params = Object.keys(job.params)
    .sort()
    .map((name) => {
      const param = job.params[name] as SpaceParam
      return [name, ...Object.entries(param).sort(([a], [b]) => (a < b ? -1 : 1))]
    })
  return JSON.stringify([space.sessions, job.repo, job.session, job.prompt, params])
}

const PARAM_NAME = /^[A-Za-z][A-Za-z0-9_]{0,31}$/
const HOLE = /\{([A-Za-z][A-Za-z0-9_]*)\}/g

/** Why a declared job cannot be used, or null. The manifest reader refuses the mod with this text. */
export function spaceJobProblem(job: SpaceJob): string | null {
  const names = Object.keys(job.params)
  if (names.length > SPACE_LIMITS.params) return `more than ${SPACE_LIMITS.params} params`
  for (const name of names) {
    const param = job.params[name] as SpaceParam
    if (!PARAM_NAME.test(name)) return `param name ${name} may use letters, digits and underscores`
    if (param.type === "choice" && (param.options.length === 0 || param.options.some((o) => o.length === 0)))
      return `${name}: a choice needs options`
    if (param.type !== "text") continue
    const most = longest(param)
    if (param.max !== undefined && (!Number.isInteger(param.max) || param.max < 1 || param.max > most))
      return `${name}: max is 1 to ${most}`
    if (param.pattern === undefined) continue
    // A guest chooses the value, so a pattern that can backtrack without end would stop the daemon.
    if (param.pattern.length > 200 || /[()]|\\[0-9k]/.test(param.pattern))
      return `${name}: a pattern has no groups or back references`
    if ((param.pattern.match(/[*+?{]/g) ?? []).length > 4) return `${name}: a pattern has at most 4 of * + ? {}`
    try {
      new RegExp(param.pattern, "u")
    } catch {
      return `${name}: the pattern is not a regular expression`
    }
  }
  for (const [, name] of job.prompt.matchAll(HOLE))
    if (!Object.hasOwn(job.params, name as string)) return `the prompt uses {${name}}, which is not a param`
  return null
}

/** Every control character except tab and line feed. */
const CONTROL = /(?![\t\n])[\p{Cc}\p{Zl}\p{Zp}]/u

function paramProblem(param: SpaceParam, value: unknown, sees: (session: string) => boolean): string | null {
  switch (param.type) {
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) return "is not a number"
      if (param.min !== undefined && value < param.min) return `is below ${param.min}`
      return param.max !== undefined && value > param.max ? `is above ${param.max}` : null
    case "choice":
      return typeof value === "string" && param.options.includes(value) ? null : "is not one of the choices"
    case "session":
      return typeof value === "string" && sees(value) ? null : "is not a session this space can see"
    case "text": {
      if (typeof value !== "string" || value.trim() === "") return "is empty"
      if (CONTROL.test(value)) return "has control characters"
      const most = param.max ?? longest(param)
      if (value.length > most) return `is longer than ${most}`
      if (param.pattern === undefined) return null
      if (!isFreeText(param) && !isToken(value)) return "is not a short name or number"
      return new RegExp(`^(?:${param.pattern})$`, "u").test(value) ? null : "does not fit"
    }
  }
}

/** Checks every parameter against its declaration: none missing, none extra, none coerced. */
export function checkSpaceParams(
  job: Pick<SpaceJob, "params">,
  raw: unknown,
  sees: (session: string) => boolean,
): Record<string, string | number> {
  const bad = (why: string): never => {
    throw new SpaceError("SPACE_BAD_PARAMS", why)
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return bad("params is an object")
  const given = raw as Record<string, unknown>
  for (const name of Object.keys(given)) if (!Object.hasOwn(job.params, name)) return bad(`${name} is not a param`)
  const out: Record<string, string | number> = {}
  for (const [name, param] of Object.entries(job.params)) {
    if (!Object.hasOwn(given, name)) return bad(`${name} is missing`)
    const problem = paramProblem(param, given[name], sees)
    if (problem) return bad(`${name} ${problem}`)
    out[name] = given[name] as string | number
  }
  return out
}

/** Fills the prompt in one pass, so a value that itself reads `{name}` stays text. Takes only checked params. */
export function spacePrompt(job: SpaceJob, params: Readonly<Record<string, string | number>>): string {
  return job.prompt.replace(HOLE, (hole, name: string) => (Object.hasOwn(params, name) ? String(params[name]) : hole))
}
