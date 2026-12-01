import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"

describe("production React build", () => {
  test.each(["build.ts", "compile.ts"])("scripts/%s pins NODE_ENV=production", (script) => {
    const source = readFileSync(fileURLToPath(new URL(`../../scripts/${script}`, import.meta.url)), "utf8")
    expect(source).toContain('"process.env.NODE_ENV": JSON.stringify("production")')
  })
})
