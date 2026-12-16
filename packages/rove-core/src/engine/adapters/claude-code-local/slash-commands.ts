import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import type { SlashCommand } from "../../core/slash-commands.ts"
import { userHome } from "../../core/vendor-home.ts"

const BUILTIN = ["clear", "compact", "init", "review"] as const
const MAX_FOUND = 300
const MAX_DEPTH = 3
const HEAD_BYTES = 2_000
const DESCRIPTION_MAX = 140

function describe(path: string): { name?: string; description?: string } {
  let head: string
  try {
    head = readFileSync(path, "utf8").slice(0, HEAD_BYTES)
  } catch {
    return {}
  }
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(head)?.[1] ?? ""
  const field = (key: string): string | undefined => {
    const value = new RegExp(`^${key}:[ \\t]*(.+)$`, "m")
      .exec(front)?.[1]
      ?.trim()
      .replace(/^(["'])(.*)\1$/, "$2")
    return value ? value.slice(0, DESCRIPTION_MAX) : undefined
  }
  const name = field("name")
  const description = field("description")
  return { ...(name ? { name } : {}), ...(description ? { description } : {}) }
}

function entries(dir: string): { name: string; dir: boolean }[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => !entry.name.startsWith("."))
      .map((entry) => ({ name: entry.name, dir: entry.isDirectory() }))
      .sort((a, b) => a.name.localeCompare(b.name))
  } catch {
    return []
  }
}

function commandFiles(dir: string, prefix: string, depth: number, out: SlashCommand[], source: SlashCommand["source"]) {
  for (const entry of entries(dir)) {
    if (out.length >= MAX_FOUND) return
    if (entry.dir) {
      if (depth < MAX_DEPTH) commandFiles(join(dir, entry.name), `${prefix}${entry.name}:`, depth + 1, out, source)
    } else if (entry.name.endsWith(".md")) {
      const { description } = describe(join(dir, entry.name))
      out.push({ name: `${prefix}${entry.name.slice(0, -3)}`, source, ...(description ? { description } : {}) })
    }
  }
}

function skills(dir: string, out: SlashCommand[], source: SlashCommand["source"]) {
  for (const entry of entries(dir)) {
    if (out.length >= MAX_FOUND) return
    if (!entry.dir) continue
    const found = describe(join(dir, entry.name, "SKILL.md"))
    if (!found.name && !found.description) continue
    out.push({ name: entry.name, source, ...(found.description ? { description: found.description } : {}) })
  }
}

export function claudeSlashCommands(o: { cwd?: string; configDir?: string }): SlashCommand[] {
  const out: SlashCommand[] = BUILTIN.map((name) => ({ name, source: "builtin" }))
  const roots: [string, SlashCommand["source"]][] = [
    ...(o.cwd ? [[join(o.cwd, ".claude"), "project"] as [string, SlashCommand["source"]]] : []),
    [o.configDir ?? process.env.CLAUDE_CONFIG_DIR ?? join(userHome(), ".claude"), "user"],
  ]
  for (const [root, source] of roots) {
    commandFiles(join(root, "commands"), "", 0, out, source)
    skills(join(root, "skills"), out, source)
  }
  const seen = new Set<string>()
  return out.filter((command) => !seen.has(command.name) && seen.add(command.name))
}
