import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { ROVE_SKILL_VERSION } from "@sma1lboy/rove-core/lib/node/skill-install.ts"
import { describe, expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const SKILL_DIR = join(ROOT, ".agents", "skills", "rove")

const FINGERPRINT = {
  version: 204,
  sha256: {
    "SKILL.md": "041c32c2281364e7371a6c40562d93f76a47fe28b81de997cc409fa9f6b9e399",
    "references/api-flags.md": "beb957caab93790a9aaf05b3d3962f1bec67438c5b5d317e311c9b20a667f283",
    "references/bots-and-inbox.md": "4493f0a56eedea73c341d534c1276486420a28d40659381c683097d045b0a05d",
    "references/coordination.md": "8db6027988178695f23de1593e829ec979b8f779e1e6ae51e7f8b32efbf4a02d",
    "references/lifecycle.md": "d89d7051c324e91cc42f92a90c2b6da783b61738b130961d11ee5fd8c9f89873",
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
