import { readFileSync, readdirSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, isAbsolute, join } from "node:path"
import { parseSshTarget } from "../registry.ts"

export interface SshHost {
  readonly host: string
  readonly address?: string
}

const GIT_HOSTS = /(?:^|\.)(?:github\.com|gitlab\.com|bitbucket\.org|codeberg\.org|dev\.azure\.com)$/i
const MAX_INCLUDE_DEPTH = 4

function globPattern(name: string): RegExp {
  const escaped = name.replace(/[.+^$()|{}[\]\\]/g, "\\$&")
  return new RegExp(`^${escaped.replaceAll("*", ".*").replaceAll("?", ".")}$`)
}

function included(pattern: string, dir: string): string[] {
  const path = pattern.startsWith("~/") ? join(homedir(), pattern.slice(2)) : pattern
  const full = isAbsolute(path) ? path : join(dir, path)
  const name = basename(full)
  if (!/[*?]/.test(name)) return [full]
  const glob = globPattern(name)
  try {
    return readdirSync(dirname(full))
      .filter((file) => glob.test(file) && (name.startsWith(".") || !file.startsWith(".")))
      .sort()
      .map((file) => join(dirname(full), file))
  } catch {
    return []
  }
}

function lines(path: string, dir: string, depth = 0): string[] {
  let text: string
  try {
    text = readFileSync(path, "utf8")
  } catch {
    return []
  }
  return text.split("\n").flatMap((line) => {
    const include = /^\s*Include[\s=]+(.+?)\s*$/i.exec(line)?.[1]
    if (!include) return [line]
    if (depth >= MAX_INCLUDE_DEPTH) return []
    return include
      .split(/\s+/)
      .flatMap((pattern) => included(pattern.replaceAll('"', ""), dir))
      .flatMap((file) => lines(file, dir, depth + 1))
  })
}

function hostName(value: string, host: string): string {
  return value.replace(/%([%h])/g, (_, token: string) => (token === "h" ? host : "%"))
}

export function sshConfigHosts(path = join(homedir(), ".ssh", "config")): SshHost[] {
  const found = new Map<string, string | undefined>()
  let block: string[] = []
  for (const line of lines(path, dirname(path))) {
    const [, key = "", value = ""] = /^\s*(\w+)[\s=]+(.+?)\s*$/.exec(line) ?? []
    if (/^match$/i.test(key)) block = []
    else if (/^host$/i.test(key)) {
      block = value
        .replaceAll('"', "")
        .split(/\s+/)
        .filter((name) => !/[*?!]/.test(name) && parseSshTarget(name)?.host === name)
      for (const name of block) if (!found.has(name)) found.set(name, undefined)
    } else if (/^hostname$/i.test(key)) {
      for (const name of block) if (!found.get(name)) found.set(name, hostName(value.replaceAll('"', ""), name))
    }
  }
  return [...found]
    .filter(([host, address]) => !GIT_HOSTS.test(address ?? host))
    .map(([host, address]) => ({ host, ...(address && address !== host ? { address } : {}) }))
}
