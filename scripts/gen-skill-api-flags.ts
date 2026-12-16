#!/usr/bin/env bun

import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { FlagSpec, VerbGroup, VerbSpec } from "../packages/rove-api/src/cli/api/verbs/types.ts"
import { VERB_GROUP_IDS } from "../packages/rove-api/src/cli/api/verbs/types.ts"
import { VERBS } from "../packages/rove-api/src/cli/api/verbs/verbs.ts"

const ROOT = fileURLToPath(new URL("..", import.meta.url))

export const REFERENCE_PATHS = [
  join(ROOT, ".agents/skills/rove/references/api-flags.md"),
  join(ROOT, "claude-plugin/skills/rove/references/api-flags.md"),
]

const FIX_COMMAND = "bun scripts/gen-skill-api-flags.ts"

const BEGIN = /^<!-- generated:begin (.+?) -->$/
const END = "<!-- generated:end -->"

const WRAP_COLS = 90

const ALTERNATES: ReadonlyArray<readonly [string, string]> = [["prompt", "prompt-file"]]

function renderFlag(f: FlagSpec): string {
  const values = f.type === "enum" && f.values ? `{${f.values.join("|")}}` : ""
  const marker = f.required ? "(REQ)" : f.default !== undefined ? `(${f.default})` : ""
  const shape = f.placeholder && /[,:]/.test(f.placeholder) ? ` <${f.placeholder}>` : ""
  return `--${f.name}${values}${marker}${shape}`
}

function renderFlags(verb: VerbSpec): string[] {
  const byName = new Map(verb.flags.map((f) => [f.name, f]))
  const fused = new Map<string, string>()
  const dropped = new Set<string>()
  for (const [primary, secondary] of ALTERNATES) {
    const a = byName.get(primary)
    if (!a || !byName.has(secondary)) continue
    fused.set(primary, `--${primary}|--${secondary}${a.required ? "(REQ)" : ""}`)
    dropped.add(secondary)
  }
  return verb.flags.filter((f) => !dropped.has(f.name)).map((f) => fused.get(f.name) ?? renderFlag(f))
}

function renderVerb(verb: VerbSpec, column: number): string[] {
  const tokens = renderFlags(verb)
  if (tokens.length === 0) return [verb.name.padEnd(column) + "(none)"]
  const indent = " ".repeat(column)
  const lines: string[] = []
  let current = verb.name.padEnd(column)
  let started = false
  for (const token of tokens) {
    if (started && current.length + 1 + token.length > WRAP_COLS) {
      lines.push(current)
      current = indent + token
    } else {
      current = started ? `${current} ${token}` : current + token
    }
    started = true
  }
  lines.push(current)
  return lines
}

export function renderGroups(groups: readonly VerbGroup[]): string {
  const verbs = VERBS.filter((v) => groups.includes(v.group))
  if (verbs.length === 0) throw new Error(`no verbs in group(s): ${groups.join(", ")}`)
  const column = Math.max(...verbs.map((v) => v.name.length)) + 2
  const body = verbs.flatMap((v) => renderVerb(v, column))
  return ["```text", ...body, "```"].join("\n")
}

function parseGroups(raw: string): VerbGroup[] {
  return raw.split(",").map((part) => {
    const id = part.trim()
    if (!(VERB_GROUP_IDS as readonly string[]).includes(id)) {
      throw new Error(`unknown verb group "${id}" in a generated:begin marker`)
    }
    return id as VerbGroup
  })
}

export function sectionsByGroup(source: string): Map<VerbGroup, string> {
  const map = new Map<VerbGroup, string>()
  let heading = ""
  for (const line of source.split("\n")) {
    if (line.startsWith("## "))
      heading = line
        .slice(3)
        .replace(/\s*\(.*$/, "")
        .trim()
    const match = BEGIN.exec(line)
    if (match) for (const group of parseGroups(match[1])) map.set(group, heading)
  }
  return map
}

export interface StaleRegion {
  readonly groups: string
  readonly stray: string[]
  readonly missing: string[]
}

export function describeStale(regions: readonly StaleRegion[]): string {
  return regions
    .map((r) => [`[${r.groups}]`, ...r.stray.map((l) => `  - ${l}`), ...r.missing.map((l) => `  + ${l}`)].join("\n"))
    .join("\n")
}

export interface RegenResult {
  readonly text: string
  readonly stale: StaleRegion[]
  readonly covered: VerbGroup[]
}

export function regenerate(source: string): RegenResult {
  const lines = source.split("\n")
  const out: string[] = []
  const stale: StaleRegion[] = []
  const covered: VerbGroup[] = []
  for (let i = 0; i < lines.length; i++) {
    const match = BEGIN.exec(lines[i])
    if (!match) {
      out.push(lines[i])
      continue
    }
    const raw = match[1]
    const groups = parseGroups(raw)
    covered.push(...groups)
    const close = lines.indexOf(END, i + 1)
    if (close === -1) throw new Error(`unclosed generated region "${raw}"`)
    const fresh = renderGroups(groups)
    const had = lines.slice(i + 1, close)
    const want = fresh.split("\n")
    if (had.join("\n") !== fresh) {
      stale.push({
        groups: raw,
        stray: had.filter((l) => !want.includes(l)),
        missing: want.filter((l) => !had.includes(l)),
      })
    }
    out.push(lines[i], ...fresh.split("\n"), END)
    i = close
  }
  return { text: out.join("\n"), stale, covered }
}

function main(): void {
  const check = process.argv.includes("--check")
  const canonical = readFileSync(REFERENCE_PATHS[0], "utf8")
  const { text, stale, covered } = regenerate(canonical)

  const missing = VERB_GROUP_IDS.filter((g) => !covered.includes(g))
  if (missing.length > 0) {
    console.error(`api-flags.md has no section for verb group(s): ${missing.join(", ")}`)
    console.error(`Add a "## <section>" with a <!-- generated:begin ${missing[0]} --> region.`)
    process.exit(1)
  }

  const drifted = REFERENCE_PATHS.filter((p) => readFileSync(p, "utf8") !== text)
  if (check) {
    if (stale.length > 0) {
      console.error(`api-flags.md no longer matches the verb specs:\n${describeStale(stale)}`)
      console.error(`Regenerate with: ${FIX_COMMAND}`)
      process.exit(1)
    }
    if (drifted.length > 1) {
      console.error(`skill copies disagree: ${drifted.join(", ")}\nRegenerate with: ${FIX_COMMAND}`)
      process.exit(1)
    }
    console.log("api-flags.md is up to date")
    return
  }

  for (const path of REFERENCE_PATHS) writeFileSync(path, text)
  console.log(stale.length > 0 ? `regenerated:\n${describeStale(stale)}` : "no changes")
}

if (import.meta.main) main()
