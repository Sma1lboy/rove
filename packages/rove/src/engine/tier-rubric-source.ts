import {
  AUTO_ROUTING_TIERS,
  type AutoRoutingTier,
  isAutoRoutingTier,
} from "@sma1lboy/rove-core/engine/routing/auto-routing.ts"
import type { TierCriterion, TierExample, TierRubric } from "@sma1lboy/rove-core/engine/routing/tier-rubric-types.ts"

export function rubricSections(markdown: string): Record<AutoRoutingTier, string> {
  const out = {} as Record<AutoRoutingTier, string>
  for (const tier of AUTO_ROUTING_TIERS) {
    const after = markdown.split(`## ${tier} `)[1]
    if (after === undefined) throw new Error(`rubric has no "## ${tier} " section`)
    const section = after.split("\n## ")[0] ?? ""
    const body = section.split("\n").slice(1).join("\n").trim()
    if (!body) throw new Error(`rubric section "${tier}" is empty`)
    out[tier] = body
  }
  return out
}

export function rubricExamples(json: string): TierExample[] {
  const parsed: unknown = JSON.parse(json)
  if (!Array.isArray(parsed) || parsed.length === 0) throw new Error("shots file is not a non-empty array")
  return parsed.map((row, i) => {
    if (typeof row !== "object" || row === null) throw new Error(`shot ${i} is not an object`)
    const { task, tier } = row as { task?: unknown; tier?: unknown }
    if (typeof task !== "string" || !task.trim()) throw new Error(`shot ${i} has no task text`)
    if (typeof tier !== "string" || !isAutoRoutingTier(tier)) throw new Error(`shot ${i} has tier ${String(tier)}`)
    return { task, tier }
  })
}

function joinPythonStrings(source: string): string {
  const parts = [...source.matchAll(/"([^"\\]*)"/g)].map((m) => m[1] ?? "")
  if (parts.length === 0) throw new Error("no string literal found")
  return parts.join("")
}

function slice(source: string, start: string, end: string, what: string): string {
  const from = source.indexOf(start)
  if (from === -1) throw new Error(`jev-head.py has no ${what} (looked for ${JSON.stringify(start)})`)
  const tail = source.slice(from + start.length)
  const to = tail.indexOf(end)
  if (to === -1) throw new Error(`jev-head.py's ${what} is not terminated by ${JSON.stringify(end)}`)
  return tail.slice(0, to)
}

export function pythonCriterion(source: string): string {
  return joinPythonStrings(slice(source, "CRITERION = (", ")\n", "CRITERION"))
}

export function pythonRole(source: string): string {
  const match = source.match(/"role":\s*("(?:[^"\\]*)")/)
  if (!match?.[1]) throw new Error('jev-head.py has no "role" literal')
  return joinPythonStrings(match[1])
}

export function pythonBoundaries(source: string): Record<AutoRoutingTier, string> {
  const body = slice(source, "BOUNDARY = {", "\n}\n", "BOUNDARY")
  const out = {} as Record<AutoRoutingTier, string>
  for (const tier of AUTO_ROUTING_TIERS) {
    const entry = body.split(`"${tier}":`)[1]
    if (entry === undefined) throw new Error(`BOUNDARY has no ${tier} entry`)
    const upTo = entry.split(/",\n/)[0] ?? entry
    out[tier] = joinPythonStrings(`${upTo}"`)
  }
  return out
}

export interface RubricSourceFiles {
  readonly rubricMarkdown: string
  readonly shotsJson: string
  readonly headPython: string
}

export function buildTierRubric(files: RubricSourceFiles): TierRubric {
  const sections = rubricSections(files.rubricMarkdown)
  const boundaries = pythonBoundaries(files.headPython)
  const criteria = {} as Record<AutoRoutingTier, TierCriterion>
  for (const tier of AUTO_ROUTING_TIERS) criteria[tier] = { what: sections[tier], 边界: boundaries[tier] }
  return {
    role: pythonRole(files.headPython),
    criterion: pythonCriterion(files.headPython),
    criteria,
    examples: rubricExamples(files.shotsJson),
  }
}
