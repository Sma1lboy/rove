import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const STORE = join(ROOT, "node_modules", ".bun")
const read = (path: string) => readFileSync(join(ROOT, path), "utf8")
const patched = Object.entries<string>(JSON.parse(read("package.json")).patchedDependencies ?? {})

function gitHash(file: string): string {
  const body = readFileSync(file)
  return createHash("sha1").update(`blob ${body.length}\0`).update(body).digest("hex")
}

describe.each(patched)("bun applies a patch without checking it: %s", (key, patch) => {
  const name = key.slice(0, key.lastIndexOf("@"))
  const version = key.slice(name.length + 1)

  test("the patch is for the version in bun.lock", () => {
    const locked = [...read("bun.lock").matchAll(/\["((?:@[^/"]+\/)?[^@"]+)@([^"]+)"/g)]
      .filter(([, found]) => found === name)
      .map(([, , found]) => found)
    expect([...new Set(locked)], `make the patch again for the locked ${name}`).toEqual([version])
  })

  test("the installed files are exactly what the patch was written to produce", () => {
    const files = [...read(patch).matchAll(/^diff --git a\/(\S+) .*\nindex [0-9a-f]+\.\.([0-9a-f]+)/gm)]
    expect(files.length).toBeGreaterThan(0)
    const store = `${name.replace("/", "+")}@${version}`
    const copies = readdirSync(STORE).filter((dir) => dir === store || dir.startsWith(`${store}+`))
    expect(copies.length, "run bun install").toBeGreaterThan(0)
    for (const copy of copies)
      for (const [, file = "", after = ""] of files)
        expect(
          gitHash(join(STORE, copy, "node_modules", name, file)).slice(0, after.length),
          `${name}/${file}: run bun install; still red means ${patch} does not fit this version`,
        ).toBe(after)
  })
})
