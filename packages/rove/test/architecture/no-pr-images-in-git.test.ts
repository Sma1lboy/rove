import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const LOCAL_ONLY = ["pr-evidence", "docs/assets/reviews", "mod-evidence"]

test("pull request images and local test output are not committed; scripts/pr-images.mjs uploads images", () => {
  const committed = execFileSync("git", ["ls-files", "--", ...LOCAL_ONLY], { cwd: ROOT, encoding: "utf8" })
  expect(committed.split("\n").filter(Boolean)).toEqual([])
})
