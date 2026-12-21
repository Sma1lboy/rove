import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"

test.each(["rove-core", "rove-daemon", "rove-api"])(
  "%s is imported by its real paths, so a file has one name",
  (pkg) => {
    const manifest = fileURLToPath(new URL(`../../../${pkg}/package.json`, import.meta.url))
    expect(JSON.parse(readFileSync(manifest, "utf8")).exports).toEqual({
      "./package.json": "./package.json",
      "./*": "./src/*",
    })
  },
)
