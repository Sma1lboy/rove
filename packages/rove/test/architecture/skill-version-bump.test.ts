import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { ROVE_SKILL_VERSION } from "@sma1lboy/rove-core/lib/node/skill-install.ts"
import { describe, expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const SKILL_DIR = join(ROOT, ".agents", "skills", "rove")

const FINGERPRINT = {
  version: 237,
  sha256: {
    "SKILL.md": "88861d899f7a8020452c9c25b4c125be1593de4ddd1481dd532faff3f2a94e4f",
    "references/api-flags.md": "0fedaefdfbab24bdc943ad0e3c2626d4fe1c9c72d2864744b8c829b8a4b98a36",
    "references/bots-and-inbox.md": "c5c91029b912bcd69bf6fc94d514f35eddde21822a6e85f823d87e2c50e5acbd",
    "references/coordination.md": "34430b7ef008a08bfaa7d2ffd6a30b193016f569a1f2c0f816e3121a1f5b231e",
    "references/lifecycle.md": "e90e924a46bde9b831d526510f58dd9515752c4efe5f23dc011a337d71bdd59d",
    "references/mods.md": "557598ffc07f2fdd75e6bff1039059b1169b68a845ff38e70cb0df436fcfe975",
    "references/routing.md": "9c3c7dceedd9177466f64fa2b1805eef837f3f594a7fd62dba0918373390b036",
    "references/side-panel.md": "d81b3f5550e5ce72ef8f11eccb537dab1fcd516b36199bad092445e0065e298f",
    "references/spaces.md": "9b4bdd313a08b5b6d5dcbdc259ccb130dbf7260bc6003ec47e5610e5ef5d2a0e",
    "references/themes.md": "3a6117f3c94f488b8a514909dba39d672ca346be701374c493ae5a11b92032e8",
    "references/workflow-authoring.md": "1cd00d143b179977fbcc19a496d9ab44b83a644d2d642d0aa70234ae734d2a21",
    "references/workflows.md": "cc99f0b6919efa22a129896a95a179b4047e59c70c51f4ca8b203a9fed9a7d1a",
  },
} as const

type SkillFile = keyof typeof FINGERPRINT.sha256

function hashOf(file: SkillFile): string {
  return createHash("sha256")
    .update(readFileSync(join(SKILL_DIR, ...file.split("/"))))
    .digest("hex")
}

function howToFix(): string {
  const next = Math.max(ROVE_SKILL_VERSION, FINGERPRINT.version + 1)
  const rows = (Object.keys(FINGERPRINT.sha256) as SkillFile[])
    .map((f) => `      ${JSON.stringify(f)}: "${hashOf(f)}",`)
    .join("\n")
  return [
    "",
    `Bump ROVE_SKILL_VERSION to ${next} in packages/rove-core/src/lib/node/skill-install.ts, set the`,
    `\`<!-- rove-skill-version: ${next} -->\` marker in BOTH .agents/skills/rove/SKILL.md`,
    "and claude-plugin/skills/rove/SKILL.md, then paste this into FINGERPRINT:",
    "",
    `    version: ${next},`,
    "    sha256: {",
    rows,
    "    },",
    "",
  ].join("\n")
}

describe("agent skill content is versioned", () => {
  test.each(Object.keys(FINGERPRINT.sha256) as SkillFile[])(
    "%s matches the fingerprint recorded for this skill version",
    (file) => {
      expect(hashOf(file), `${file} changed without a skill-version bump.${howToFix()}`).toBe(FINGERPRINT.sha256[file])
    },
  )

  test("the fingerprint records the version this build ships", () => {
    expect(FINGERPRINT.version, `FINGERPRINT.version must track ROVE_SKILL_VERSION.${howToFix()}`).toBe(
      ROVE_SKILL_VERSION,
    )
  })

  test.each([join(SKILL_DIR, "SKILL.md"), join(ROOT, "claude-plugin", "skills", "rove", "SKILL.md")])(
    "%s carries the marker this build expects",
    (path) => {
      expect(readFileSync(path, "utf8")).toContain(`rove-skill-version: ${ROVE_SKILL_VERSION} `)
    },
  )
})
