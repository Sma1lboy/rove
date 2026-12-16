import { readFileSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { expect, test } from "vitest"
import { CORE_SRC } from "../core-package.ts"

const ENGINE_SRC = join(CORE_SRC, "engine")

function sourceFiles(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) sourceFiles(path, files)
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) files.push(path)
  }
  return files
}

test("engine code finds the user's home through userHome(), so a test can move every engine's config at once", () => {
  const offenders = sourceFiles(ENGINE_SRC)
    .filter((file) => file !== join(ENGINE_SRC, "core", "vendor-home.ts"))
    .filter((file) => /\bhomedir\b/.test(readFileSync(file, "utf8")))
    .map((file) => relative(CORE_SRC, file))
  expect(offenders).toEqual([])
})
