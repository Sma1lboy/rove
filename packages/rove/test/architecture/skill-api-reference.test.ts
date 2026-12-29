import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { VERB_GROUP_IDS } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import { describe, expect, test } from "vitest"
import { REFERENCE_PATHS, describeStale, regenerate, sectionsByGroup } from "../../../../scripts/gen-skill-api-flags.ts"
import { API_SRC, CORE_SRC } from "../core-package.ts"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const FIX = "bun scripts/gen-skill-api-flags.ts"

const reference = () => readFileSync(REFERENCE_PATHS[0], "utf8")
const skill = () => readFileSync(join(ROOT, ".agents", "skills", "rove", "SKILL.md"), "utf8")

describe("api-flags.md flag tables are generated from the verb specs", () => {
  test("no generated block is stale", () => {
    const { stale } = regenerate(reference())
    expect(
      stale,
      `api-flags.md no longer matches the verb specs:\n${describeStale(stale)}\nRegenerate with: ${FIX}`,
    ).toEqual([])
  })

  test("regenerating is idempotent", () => {
    const once = regenerate(reference()).text
    expect(regenerate(once).text).toBe(once)
  })

  test("every verb group the binary serves has a section", () => {
    const sections = sectionsByGroup(reference())
    expect(
      VERB_GROUP_IDS.filter((group) => !sections.get(group)),
      "verb groups with no <!-- generated:begin --> region in api-flags.md",
    ).toEqual([])
  })
})

describe("SKILL.md signposts the reference by intent", () => {
  test("stays short enough to load every session, and links every reference", () => {
    const body = skill().replace(/^---\n[\s\S]*?\n---\n/, "")
    expect(body.length, "SKILL.md grew past 15k characters: move detail into references/").toBeLessThanOrEqual(15_000)
    const files = readdirSync(join(ROOT, ".agents", "skills", "rove", "references"))
    expect(files.filter((file) => !body.includes(`](references/${file})`))).toEqual([])
  })

  test("an agent asked to bring sessions back after a crash finds the one command that does it", () => {
    const row = skill()
      .split("\n")
      .find((line) => line.startsWith("|") && /crash/.test(line))
    expect(row, "SKILL.md has no signpost row for sessions a crash cut off").toContain("interrupted-resume --all")
  })

  function signpostedSections(): Set<string> {
    const rows = skill()
      .split("\n")
      .filter((l) => l.trim().startsWith("|") && l.trim().endsWith("|"))
      .map((l) => l.trim().slice(1, -1).split("|"))
      .filter((cells) => cells.length === 2)
    return new Set(rows.map((cells) => cells[1].trim()))
  }

  test("every section of api-flags.md is reachable from a signpost row", () => {
    const signposted = signpostedSections()
    const unreachable = [...sectionsByGroup(reference())].filter(([, section]) => !signposted.has(section))
    expect(
      unreachable,
      "these api-flags.md sections have no SKILL.md signpost row — an agent asked for them in the user's own words will never open the file",
    ).toEqual([])
  })
})

describe("the error-code table names codes the source throws", () => {
  test("every documented code appears as a literal in the source", () => {
    const source = [
      join(ROOT, "packages", "rove", "src", "cli"),
      join(API_SRC, "cli"),
      join(ROOT, "packages", "rove", "src", "orchestrator"),
      join(CORE_SRC, "orchestrator"),
      join(ROOT, "packages", "rove-daemon", "src", "daemon"),
    ]
      .map(readTsSources)
      .join("\n")
    const codes = reference()
      .split("\n")
      .filter((l) => /^\| `[A-Z][A-Z0-9_]+` \|/.test(l))
      .map((l) => l.split("`")[1])
    expect(codes.length).toBeGreaterThan(4)
    expect(
      codes.filter((code) => !source.includes(`"${code}"`)),
      "api-flags.md documents error codes no source file throws",
    ).toEqual([])
  })
})

function readTsSources(dir: string): string {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && entry.name.endsWith(".ts")) {
      out.push(readFileSync(join(entry.parentPath ?? dir, entry.name), "utf8"))
    }
  }
  return out.join("\n")
}
