import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { pathSyntax } from "@sma1lboy/rove-daemon/path-identity.ts"
import { tildify } from "./path-home"

export function pathLeaf(p: string): string {
  return p.slice(lastSeparator(p) + 1)
}

function lastSeparator(p: string): number {
  return pathSyntax(p).sep === "\\" || (process.platform === "win32" && !p.startsWith("/"))
    ? Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"))
    : p.lastIndexOf("/")
}

export function expandHome(p: string): string {
  if (p === "~") return os.homedir()
  if (p.startsWith("~/") || (process.platform === "win32" && p.startsWith("~\\"))) return os.homedir() + p.slice(1)
  return p
}

export function stripTrailingSlash(p: string): string {
  const root = pathSyntax(p).parse(p).root
  let end = p.length
  while (end > root.length && lastSeparator(p.slice(0, end)) === end - 1) end--
  return p.slice(0, end)
}

export type PathSplit = { base: string; filter: string }

export function splitPathForDirSuggest(value: string): PathSplit {
  if (!value) return { base: "", filter: "" }
  const normalized = value === "~" ? "~/" : value
  const expanded = expandHome(normalized)
  const lastSlash = lastSeparator(expanded)
  if (lastSlash === -1) return { base: "", filter: expanded }
  return { base: expanded.slice(0, lastSlash + 1), filter: expanded.slice(lastSlash + 1) }
}

export function isExistingDir(dir: string): boolean {
  if (!dir) return false
  try {
    return fs.statSync(dir).isDirectory()
  } catch {
    return false
  }
}

export function listSubdirs(base: string): readonly string[] {
  if (!base) return []
  try {
    const entries = fs.readdirSync(base, { withFileTypes: true })
    const out: string[] = []
    for (const e of entries) {
      if (e.isDirectory() || (e.isSymbolicLink() && isExistingDir(path.join(base, e.name)))) out.push(e.name)
    }
    return out.sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}

export function filterSubdirs(all: readonly string[], filter: string): readonly string[] {
  const f = filter.toLowerCase()
  const showHidden = f.startsWith(".")
  const visible = showHidden ? all : all.filter((n) => !n.startsWith("."))
  if (!f) return visible
  return visible.filter((n) => n.toLowerCase().startsWith(f))
}

export function joinDrill(typedValue: string, baseExpanded: string, name: string): string {
  const sep = pathSyntax(baseExpanded).sep === "\\" && !typedValue.includes("/") ? "\\" : "/"
  const out = `${baseExpanded + name}${sep}`
  if (typedValue.startsWith("~")) {
    const short = tildify(out)
    if (short.startsWith("~")) return short === "~" ? "~/" : `${short}/`
  }
  return out
}

export function joinPicked(typedValue: string, baseExpanded: string, name: string): string {
  const out = baseExpanded + name
  if (typedValue.startsWith("~")) {
    return tildify(out)
  }
  return out
}

export function isGitDir(dir: string): boolean {
  if (!dir) return false
  try {
    return fs.existsSync(path.join(dir, ".git"))
  } catch {
    return false
  }
}

export function parentDir(dir: string): string {
  const syn = pathSyntax(dir)
  const sep = syn.sep
  const clean = stripTrailingSlash(dir)
  const root = syn.parse(clean).root
  if (!clean || clean === root) return root || sep
  const parent = syn.dirname(clean)
  if (parent === root) return root
  return parent.endsWith(sep) ? parent : `${parent}${sep}`
}

export function stripPathQuotes(value: string): string {
  const t = value.trim()
  if (t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))) {
    return t.slice(1, -1)
  }
  return value
}

export function normalizePastedPath(value: string): string {
  let out = stripPathQuotes(value).trim()
  if (!out) return value
  if (/^file:\/\//i.test(out)) {
    const withoutScheme = out.slice("file://".length)
    let decoded = withoutScheme
    try {
      decoded = decodeURIComponent(withoutScheme)
    } catch {}
    if (/^localhost\//i.test(decoded)) {
      decoded = decoded.slice("localhost".length)
    } else if (!decoded.startsWith("/")) {
      return `\\\\${decoded.replaceAll("/", "\\")}`
    }
    out = /^\/[a-z]:[/\\]/i.test(decoded) ? decoded.slice(1) : decoded
  }
  if (/^\\\\\?\\UNC\\/i.test(out)) {
    out = `\\\\${out.slice("\\\\?\\UNC\\".length)}`
  } else if (/^\\\\\?\\[a-z]:[/\\]/i.test(out)) {
    out = out.slice("\\\\?\\".length)
  }
  if (pathSyntax(out).sep === "/" && (out.startsWith("/") || out.startsWith("~/")) && out.includes("\\ ")) {
    out = out.replaceAll("\\ ", " ")
  }
  return out
}
