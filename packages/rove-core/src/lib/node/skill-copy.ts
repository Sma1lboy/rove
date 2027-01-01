import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export function bundledSkillDir(): string | null {
  const here = fileURLToPath(import.meta.url)
  const candidates = [resolve(here, "../../../../../../.agents/skills/rove"), resolve(here, "../../skills/rove")]
  return candidates.find((dir) => existsSync(join(dir, "SKILL.md"))) ?? null
}

export function copySkillTree(src: string, dest: string): void {
  mkdirSync(dest, { recursive: true })
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const from = join(src, entry.name)
    const to = join(dest, entry.name)
    if (entry.isDirectory()) copySkillTree(from, to)
    else writeFileSync(to, readFileSync(from))
  }
}

export function removeSkillTree(src: string, dest: string): void {
  const there = lstatSync(dest, { throwIfNoEntry: false })
  if (!there) return
  if (there.isSymbolicLink()) {
    unlinkSync(dest)
    return
  }
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const to = join(dest, entry.name)
    if (entry.isDirectory()) removeSkillTree(join(src, entry.name), to)
    else rmSync(to, { force: true })
  }
  if (readdirSync(dest).length === 0) rmdirSync(dest)
}

export function copyBundledSkill(dest: string, source: string | null = bundledSkillDir()): boolean {
  if (!source) return false
  copySkillTree(source, dest)
  return true
}
