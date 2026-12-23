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

function included(pattern: string, dir: string): string[] {
  const path = pattern.startsWith("~/") ? join(homedir(), pattern.slice(2)) : pattern
  const full = isAbsolute(path) ? path : join(dir, path)
  const name = basename(full)
  if (!name.includes("*")) return [full]
  const [head = "", ...rest] = name.split("*")
  const tail = rest.at(-1) ?? ""
  try {
    return readdirSync(dirname(full))
      .filter((file) => file.startsWith(head) && file.endsWith(tail) && !file.startsWith("."))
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
      for (const name of block) if (!found.get(name)) found.set(name, value.replaceAll('"', ""))
    }
  }
  return [...found]
    .filter(([host, address]) => !GIT_HOSTS.test(address ?? host))
    .map(([host, address]) => ({ host, ...(address && address !== host ? { address } : {}) }))
}
