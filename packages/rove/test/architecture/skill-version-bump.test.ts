import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { ROVE_SKILL_VERSION } from "@sma1lboy/rove-core/lib/node/skill-install.ts"
import { describe, expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const SKILL_DIR = join(ROOT, ".agents", "skills", "rove")

const FINGERPRINT = {
  version: 245,
  sha256: {
    "SKILL.md": "b3f1b612e047300775fc7d6f0209599eeca7254e5e2bd6607b3431c827f83de4",
    "references/api-flags.md": "a566210b5e65f871d641cb5f7d5270c5f6b05d9f7290b6206f3e2770cb495466",
    "references/bots-and-inbox.md": "c5c91029b912bcd69bf6fc94d514f35eddde21822a6e85f823d87e2c50e5acbd",
    "references/coordination.md": "34430b7ef008a08bfaa7d2ffd6a30b193016f569a1f2c0f816e3121a1f5b231e",
    "references/lifecycle.md": "e90e924a46bde9b831d526510f58dd9515752c4efe5f23dc011a337d71bdd59d",
    "references/mods.md": "557598ffc07f2fdd75e6bff1039059b1169b68a845ff38e70cb0df436fcfe975",
    "references/routing.md": "a178108cd2458428d492ebd8a19044dd79d86e8d01cdbbe4bf3030b90c4e2451",
    "references/side-panel.md": "9ea31253289ddfe888fe7b20337cac0f2f7bdf6fe5bdf422e7ebb52cf413c8cc",
    "references/spaces.md": "edd804bb05f121eed8aba92da0b8982e65118b52fdb79c3eb0587b95d38f439d",
    "references/themes.md": "3a6117f3c94f488b8a514909dba39d672ca346be701374c493ae5a11b92032e8",
    "references/workflow-authoring.md": "c1f0d78ec3dd4b5bdd50acb05f02948d1f879f6b2d4adf4c3211bcf7cf957acd",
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
