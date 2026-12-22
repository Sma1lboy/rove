import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { ROVE_SKILL_VERSION } from "@sma1lboy/rove-core/lib/node/skill-install.ts"
import { describe, expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const SKILL_DIR = join(ROOT, ".agents", "skills", "rove")

const FINGERPRINT = {
  version: 202,
  sha256: {
    "SKILL.md": "583394f72deced518fd685832628e1587a808616f2d28aa41bb5a92b48d4227f",
    "references/api-flags.md": "6480b8184c30ccafabbd3bb9dddd213ca74e8f4ab8e6a31020f3d8f126cfe2cf",
    "references/bots-and-inbox.md": "8a22eb67756c1a579b89669c850a1fe51399216e1675e54b694b56f94cbe4ddc",
    "references/coordination.md": "8db6027988178695f23de1593e829ec979b8f779e1e6ae51e7f8b32efbf4a02d",
    "references/lifecycle.md": "f0c472136c05231983634a1c4fd81395c3349ded087eb2c48ead2e1867b395fc",
    "references/mods.md": "aa15d0fb266c3540e0e1202953c1432d5b07f17a98454d95a40ad8c5437589a4",
    "references/routing.md": "14d17fdb1c292e9f8ecd460de416cff5c94f9753f395ed62096fa92681121cd9",
    "references/side-panel.md": "d81b3f5550e5ce72ef8f11eccb537dab1fcd516b36199bad092445e0065e298f",
    "references/themes.md": "3a6117f3c94f488b8a514909dba39d672ca346be701374c493ae5a11b92032e8",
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
