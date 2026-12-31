import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { ROVE_SKILL_VERSION } from "@sma1lboy/rove-core/lib/node/skill-install.ts"
import { describe, expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const SKILL_DIR = join(ROOT, ".agents", "skills", "rove")

const FINGERPRINT = {
  version: 248,
  sha256: {
    "SKILL.md": "45b46747d5b20ef982a949ad48eecf5496bf8482cd766044e313aee1ef76c76b",
    "references/api-flags.md": "8456a1c6c9eb4dd0f8236fc7f45ed6b2781ee46e4c3381d135c88c63602594ba",
    "references/bots-and-inbox.md": "c5c91029b912bcd69bf6fc94d514f35eddde21822a6e85f823d87e2c50e5acbd",
    "references/coordination.md": "f29a42280cc4c395b9bf59d7d102cbf3ce0243189aaec463f899995df6d51927",
    "references/lifecycle.md": "e90e924a46bde9b831d526510f58dd9515752c4efe5f23dc011a337d71bdd59d",
    "references/mods.md": "557598ffc07f2fdd75e6bff1039059b1169b68a845ff38e70cb0df436fcfe975",
    "references/routing.md": "a178108cd2458428d492ebd8a19044dd79d86e8d01cdbbe4bf3030b90c4e2451",
    "references/side-panel.md": "b453fd1994a9d26b61d11bcec08ceb14ef884377bc56cc777d3da75fd438d31b",
    "references/spaces.md": "809ea23f2d9eb4c73b0f42e116c40138bbf9fc8ff5323b46bf671cb9e8d1665f",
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
