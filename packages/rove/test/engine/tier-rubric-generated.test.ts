import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { AUTO_ROUTING_TIERS } from "@sma1lboy/rove-core/engine/routing/auto-routing.ts"
import { DEFAULT_TIER_RUBRIC } from "@sma1lboy/rove-core/engine/routing/tier-rubric.generated.ts"
import { describe, expect, it } from "vitest"
import { buildTierRubric, pythonBoundaries, rubricSections } from "../../src/engine/tier-rubric-source.ts"

const SOURCE_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "docs",
  "design",
  "auto-routing",
)

const read = (name: string) => readFileSync(join(SOURCE_DIR, name), "utf8")
const sources = () => ({
  rubricMarkdown: read("rubric-annotator-v5.md"),
  shotsJson: read("jev-shots.json"),
  headPython: read("jev-head.py"),
})

describe("the generated rubric", () => {
  it("still matches docs/design/auto-routing — run `bun run build:rubric` if this fails", () => {
    expect(DEFAULT_TIER_RUBRIC).toEqual(buildTierRubric(sources()))
  })

  it("carries the labelled examples, which is where swift's floor comes from", () => {
    expect(DEFAULT_TIER_RUBRIC.examples).toHaveLength(24)
    expect(new Set(DEFAULT_TIER_RUBRIC.examples.map((e) => e.tier))).toEqual(new Set(AUTO_ROUTING_TIERS))
  })

  it.each(AUTO_ROUTING_TIERS)("puts %s's boundary rule INSIDE its own option", (tier) => {
    expect(DEFAULT_TIER_RUBRIC.criteria[tier].边界.length).toBeGreaterThan(20)
  })

  it("keeps boundary rules out of the instructions", () => {
    expect(DEFAULT_TIER_RUBRIC.criterion).not.toContain("分界")
  })

  it.each(AUTO_ROUTING_TIERS)("spells %s's boundary key the way the measured request spelled it", (tier) => {
    expect(Object.keys(DEFAULT_TIER_RUBRIC.criteria[tier]).sort()).toEqual(["what", "边界"])
  })
})

describe("the extractors", () => {
  it("throws rather than emitting a partial rubric when a section is missing", () => {
    expect(() => rubricSections("# handbook\n\n## swift —— x\nbody\n")).toThrow(/standard/)
    expect(() => pythonBoundaries('BOUNDARY = {\n    "swift": "a",\n}\n')).toThrow(/standard/)
  })

  it("reads the handbook's own section split, heading line dropped", () => {
    const sections = rubricSections(read("rubric-annotator-v5.md"))
    expect(sections.swift.startsWith("- ")).toBe(true)
    expect(sections.deep).not.toContain("## drop")
  })
})
