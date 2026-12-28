import { isAbsolute, normalize } from "node:path"
import {
  SPACE_LIMITS,
  SPACE_LOCAL_ID,
  SPACE_PLACEMENTS,
  type SpaceDeclaration,
  type SpaceJob,
  type SpaceParam,
  type SpacePlacement,
  type SpaceSessionScope,
  spaceJobProblem,
} from "@sma1lboy/rove-mod-sdk/contract"
import { asString, asStringArray, asTableArray, fail, oneOf, onlyKeys } from "./manifest-coerce.ts"
import { insideMod } from "./manifest-pages.ts"

const PARAM_KEYS = {
  text: ["type", "label", "pattern", "max"],
  number: ["type", "label", "min", "max"],
  choice: ["type", "label", "options"],
  session: ["type", "label"],
} as const

function asTable(value: unknown, at: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(`\`${at}\` must be a table`)
  return value as Record<string, unknown>
}

function asTitle(value: unknown, at: string): string {
  const title = asString(value, at)
  if (title.length > SPACE_LIMITS.title) fail(`\`${at}\` is longer than ${SPACE_LIMITS.title}`)
  return title
}

function asId(value: unknown, at: string): string {
  const id = asString(value, at)
  if (!SPACE_LOCAL_ID.test(id)) fail(`\`${at}\` may use up to 64 letters, digits, - and _`)
  return id
}

function asFolder(value: unknown, at: string): string {
  const path = asString(value, at)
  if (!isAbsolute(path)) fail(`\`${at}\` must be an absolute path`)
  return path
}

function parseParam(raw: unknown, at: string): SpaceParam {
  const t = asTable(raw, at)
  const type = oneOf(t.type, ["text", "number", "choice", "session"] as const, `${at}.type`)
  onlyKeys(t, PARAM_KEYS[type], at)
  const label = t.label === undefined ? {} : { label: asTitle(t.label, `${at}.label`) }
  const number = (key: "min" | "max") => {
    if (t[key] === undefined) return {}
    if (typeof t[key] !== "number" || !Number.isFinite(t[key])) fail(`\`${at}.${key}\` must be a number`)
    return { [key]: t[key] as number }
  }
  if (type === "number") return { type, ...number("min"), ...number("max"), ...label }
  if (type === "choice") return { type, options: asStringArray(t.options, `${at}.options`) ?? [], ...label }
  if (type === "session") return { type, ...label }
  const pattern = t.pattern === undefined ? {} : { pattern: asString(t.pattern, `${at}.pattern`) }
  return { type, ...pattern, ...number("max"), ...label }
}

function parseJob(t: Record<string, unknown>, at: string): SpaceJob {
  onlyKeys(t, ["id", "label", "repo", "session", "prompt", "params"], at)
  const params = Object.entries(t.params === undefined ? {} : asTable(t.params, `${at}.params`))
  const job: SpaceJob = {
    id: asId(t.id, `${at}.id`),
    label: asTitle(t.label, `${at}.label`),
    repo: asFolder(t.repo, `${at}.repo`),
    session: oneOf(t.session ?? "own", ["own", "new"] as const, `${at}.session`),
    prompt: asString(t.prompt, `${at}.prompt`),
    params: Object.fromEntries(params.map(([name, param]) => [name, parseParam(param, `${at}.params.${name}`)])),
  }
  const problem = spaceJobProblem(job)
  if (problem) fail(`\`${at}\`: ${problem}`)
  return job
}

function parseScope(value: unknown, at: string): SpaceSessionScope {
  if (value === undefined) return "own"
  const scope = asString(value, at)
  if (scope === "own" || scope === "all") return scope
  if (!scope.startsWith("repo:")) fail(`\`${at}\` must be own | all | repo:<absolute path>`)
  return `repo:${asFolder(scope.slice(5), at)}`
}

function parseIcon(value: unknown, at: string): string {
  const icon = asString(value, at)
  if (icon.endsWith(".svg") ? !insideMod(icon) : !/^[a-z0-9-]{1,64}$/.test(icon))
    fail(`\`${at}\` must be an icon name or an .svg path inside the mod`)
  return icon
}

function onlyOnce(ids: readonly string[], at: string): void {
  const twice = ids.find((id, i) => ids.indexOf(id) !== i)
  if (twice !== undefined) fail(`duplicate id \`${twice}\` in \`${at}\``)
}

function parsePlacement(value: unknown, at: string, warnings: string[]): SpacePlacement[] {
  const said = asStringArray(value, at) ?? []
  for (const place of said)
    if (!(SPACE_PLACEMENTS as readonly string[]).includes(place))
      warnings.push(`${at} \`${place}\` is not supported; ignoring it`)
  return SPACE_PLACEMENTS.filter((place) => said.includes(place))
}

const SPACE_KEYS = ["id", "title", "icon", "dir", "sessions", "placement", "jobs"]

export function parseModSpaces(raw: unknown, warnings: string[]): SpaceDeclaration[] {
  const tables = asTableArray(raw, "spaces")
  if (tables.length > SPACE_LIMITS.spacesPerMod) fail(`a mod has at most ${SPACE_LIMITS.spacesPerMod} spaces`)
  const spaces = tables.map((t, i): SpaceDeclaration => {
    const at = `spaces[${i}]`
    for (const key of Object.keys(t))
      if (!SPACE_KEYS.includes(key)) warnings.push(`${at} has no key \`${key}\` in this version of Rove; ignoring it`)
    const placement = parsePlacement(t.placement, `${at}.placement`, warnings)
    const dir = asString(t.dir ?? "web", `${at}.dir`)
    if (!insideMod(dir) || normalize(dir).replace(/[\\/]+$/, "") === ".")
      fail(`\`${at}.dir\` must be a folder inside the mod`)
    const jobs = asTableArray(t.jobs, `${at}.jobs`)
    if (jobs.length > SPACE_LIMITS.jobs) fail(`\`${at}\` has more than ${SPACE_LIMITS.jobs} jobs`)
    const parsed = jobs.map((job, j) => parseJob(job, `${at}.jobs[${j}]`))
    onlyOnce(
      parsed.map((job) => job.id),
      `${at}.jobs`,
    )
    return {
      id: asId(t.id, `${at}.id`),
      title: asTitle(t.title, `${at}.title`),
      ...(t.icon === undefined ? {} : { icon: parseIcon(t.icon, `${at}.icon`) }),
      dir,
      sessions: parseScope(t.sessions, `${at}.sessions`),
      ...(placement.length > 0 ? { placement } : {}),
      jobs: parsed,
    }
  })
  onlyOnce(
    spaces.map((space) => space.id),
    "spaces",
  )
  return spaces
}
