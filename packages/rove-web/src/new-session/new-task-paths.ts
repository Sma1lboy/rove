export function splitRepoRow(path: string): { base: string; dir: string } {
  const at = lastSeparator(path)
  if (at < 0 || at === path.length - 1) return { base: path, dir: "" }
  return { base: path.slice(at + 1), dir: path.slice(0, at + 1) }
}

function isWindowsPath(path: string): boolean {
  return /^(?:[A-Za-z]:(?:[\\/]|$)|\\\\)/.test(path)
}

function lastSeparator(path: string): number {
  return isWindowsPath(path) || /^~\\/.test(path)
    ? Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"))
    : path.lastIndexOf("/")
}

export function filterText(all: readonly string[], query: string): readonly string[] {
  const q = query.trim().toLowerCase()
  return q ? all.filter((item) => item.toLowerCase().includes(q)) : all
}

export function isAbsolutePath(path: string): boolean {
  return path.startsWith("/") || isWindowsPath(path)
}

export function isPathInput(value: string): boolean {
  return value.startsWith("~") || value.includes("/") || isWindowsPath(value)
}

export function expandTilde(value: string, home: string): string {
  if (!home) return value
  if (value === "~") return home
  return value.startsWith("~/") || value.startsWith("~\\") ? home + value.slice(1) : value
}

export function stripTrailingSlash(path: string): string {
  const windows = isWindowsPath(path)
  const root = windows && /^[A-Za-z]:/.test(path) ? 3 : 1
  let end = path.length
  while (end > root && (path[end - 1] === "/" || (windows && path[end - 1] === "\\"))) end--
  return path.slice(0, end)
}

export function tildify(path: string, home: string): string {
  if (!home) return path
  if (path === home) return "~"
  const next = path[home.length]
  const under = path.startsWith(home) && (next === "/" || (isWindowsPath(home) && next === "\\"))
  return under ? `~${path.slice(home.length)}` : path
}

export function joinPicked(typed: string, base: string, name: string, home: string): string {
  const out = base + name
  return typed.startsWith("~") ? tildify(out, home) : out
}

export function joinDrill(typed: string, base: string, name: string, home: string): string {
  return `${joinPicked(typed, base, name, home)}/`
}

export type RepoResolution = { kind: "path"; path: string } | { kind: "ambiguous"; name: string }

export function resolveRepo(value: string, saved: readonly string[]): RepoResolution {
  const trimmed = value.trim()
  if (!trimmed || isPathInput(trimmed)) return { kind: "path", path: trimmed }
  const matches = saved.filter((path) => splitRepoRow(path).base === trimmed)
  if (matches.length === 1) return { kind: "path", path: matches[0] as string }
  if (matches.length > 1) return { kind: "ambiguous", name: trimmed }
  return { kind: "path", path: trimmed }
}

export function nameOrPath(path: string, saved: readonly string[]): string {
  const name = splitRepoRow(path).base
  const back = resolveRepo(name, saved)
  return back.kind === "path" && back.path === path ? name : path
}

export function deriveFolderName(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, "")
  const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf(":"))
  return (cut >= 0 ? trimmed.slice(cut + 1) : trimmed).replace(/\.git$/i, "")
}

export const CLONE_PARENT_KEY = "rove.web.cloneParent"

const GIT_URL = /^(?:(?:https?|ssh|git):\/\/[A-Za-z0-9[]\S*|[A-Za-z0-9._-]+@[A-Za-z0-9][A-Za-z0-9.-]*:\S+)$/i
const GITHUB_SHORTHAND = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?![.]+(?:git)?$)[A-Za-z0-9._-]{1,100}$/i

export function cloneSource(query: string): string | null {
  const value = query.trim()
  return GIT_URL.test(value) || GITHUB_SHORTHAND.test(value) ? value : null
}

const GITHUB_HOST = /^(?:https?:\/\/(?:www\.)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])/i

export function githubRepoName(query: string): string | null {
  const value = query.trim()
  const path = value.replace(GITHUB_HOST, "")
  if (path === value) return GITHUB_SHORTHAND.test(value) ? value.replace(/\.git$/i, "").toLowerCase() : null
  const [owner, repo] = path.split(/[/?#]/)
  const name = repo?.replace(/\.git$/i, "")
  return owner && name ? `${owner}/${name}`.toLowerCase() : null
}

export function matchPathGlob(glob: string, path: string): boolean {
  let re = ""
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i] as string
    if (c === "*") {
      if (glob[i + 1] === "*") {
        re += ".*"
        i++
      } else re += "[^/]*"
    } else if (c === "?") re += "[^/]"
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&")
  }
  const rx = new RegExp(`^${re}$`)
  return rx.test(path) || rx.test(path.slice(path.lastIndexOf("/") + 1))
}

export function filterByGlob<T extends { path: string }>(list: readonly T[], glob: string): readonly T[] {
  const pattern = glob.trim()
  return pattern ? list.filter((item) => matchPathGlob(pattern, item.path)) : list
}
