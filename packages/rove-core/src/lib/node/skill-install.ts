import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { resolveDaemonHomeDir } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { engineEntry, identifiableEngineIds } from "../../engine/core/registry.ts"
import { userHome } from "../../engine/core/vendor-home.ts"
import { bundledSkillDir, copyBundledSkill, copySkillTree } from "./skill-copy.ts"

export { bundledSkillDir, copyBundledSkill }

export const ROVE_SKILL_VERSION = 210

const SKILL_NAME = "rove"

export function parseSkillVersion(content: string): number | null {
  const m = content.match(/rove-skill-version:\s*(\d+)/)
  return m ? Number.parseInt(m[1], 10) : null
}

export type SkillCopyState = "installed" | "outdated" | "not-installed"

export interface SkillTarget {
  readonly vendor: VendorId
  readonly displayName: string
  readonly dir: string
  readonly state: SkillCopyState
  readonly version: number | null
}

export function readSkillCopy(dir: string): { state: SkillCopyState; version: number | null } {
  let text: string
  try {
    text = readFileSync(join(dir, "SKILL.md"), "utf8")
  } catch {
    return { state: "not-installed", version: null }
  }
  const version = parseSkillVersion(text)
  return { state: version !== null && version >= ROVE_SKILL_VERSION ? "installed" : "outdated", version }
}

export function engineSkillDir(vendor: VendorId): string | null {
  const base = engineEntry(vendor).skillsDir?.()
  return base ? join(base, SKILL_NAME) : null
}

export function skillTargets(vendors: readonly VendorId[] = identifiableEngineIds()): SkillTarget[] {
  const seen = new Set<string>()
  const out: SkillTarget[] = []
  for (const vendor of vendors) {
    const dir = engineSkillDir(vendor)
    if (!dir || seen.has(dir)) continue
    seen.add(dir)
    out.push({ vendor, displayName: engineEntry(vendor).displayName, dir, ...readSkillCopy(dir) })
  }
  return out
}

export function missingSkillNames(installed: readonly VendorId[]): string[] {
  return skillTargets(installed)
    .filter((t) => t.state === "not-installed")
    .map((t) => t.displayName)
}

export interface SkillOverview {
  readonly targets: readonly SkillTarget[]
  readonly installed: boolean
  readonly outdated: readonly SkillTarget[]
}

export function skillOverview(targets: readonly SkillTarget[] = skillTargets()): SkillOverview {
  return {
    targets,
    installed: targets.some((t) => t.state !== "not-installed"),
    outdated: targets.filter((t) => t.state === "outdated"),
  }
}

export interface SkillInstallResult {
  readonly target: SkillTarget
  readonly error: string | null
}

export function installSkill(
  targets: readonly SkillTarget[],
  source: string | null = bundledSkillDir(),
): SkillInstallResult[] {
  if (!source) throw new Error("this Rove build ships no bundled skill")
  return targets.map((target) => {
    try {
      copySkillTree(source, target.dir)
      return { target, error: null }
    } catch (error) {
      return { target, error: error instanceof Error ? error.message : String(error) }
    }
  })
}

export function refreshOutdatedSkills(source: string | null = bundledSkillDir()): SkillInstallResult[] {
  if (!samePath(resolveDaemonHomeDir(), userHome())) return []
  const outdated = skillOverview().outdated
  if (outdated.length === 0 || !source) return []
  return installSkill(outdated, source)
}

export function installSkillErrors(source: string | null = bundledSkillDir()): string | null {
  try {
    const failed = installSkill(
      skillTargets().filter((t) => t.state !== "installed"),
      source,
    ).filter((r) => r.error)
    return failed.length === 0 ? null : failed.map((r) => `${r.target.displayName}: ${r.error}`).join("; ")
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

export function installedSkillDiffersFromBundled(dir: string): boolean {
  const bundled = bundledSkillDir()
  if (!bundled) return false
  try {
    return readFileSync(join(bundled, "SKILL.md"), "utf8") !== readFileSync(join(dir, "SKILL.md"), "utf8")
  } catch {
    return false
  }
}
