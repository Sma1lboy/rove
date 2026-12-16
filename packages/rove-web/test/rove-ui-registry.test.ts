import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { basename } from "node:path"
import registry from "@sma1lboy/rove-ui/registry.json"

test("every file a Rove UI item imports installs with that item or one it depends on", () => {
  const items = new Map(registry.items.map((i) => [i.name, i]))
  const files = (name: string) => (items.get(name)?.files ?? []).map((f) => basename(f.path).replace(/\.tsx?$/, ""))
  const reach = (name: string, seen = new Set<string>()): Set<string> => {
    if (seen.has(name)) return seen
    seen.add(name)
    for (const d of items.get(name)?.registryDependencies ?? []) reach(d.replace("@rove/", ""), seen)
    return seen
  }
  const shipped = new Set(registry.items.flatMap((i) => files(i.name)))
  const missing: string[] = []
  for (const item of registry.items) {
    const has = new Set([...reach(item.name)].flatMap(files))
    for (const f of item.files ?? []) {
      const src = readFileSync(
        new URL(import.meta.resolve(`@sma1lboy/rove-ui/${f.path.replace(/^src\//, "")}`)),
        "utf8",
      )
      for (const [, dep] of src.matchAll(/from "\.\/([\w-]+)(?:\.tsx?)?"/g))
        if (shipped.has(dep!) && !has.has(dep!)) missing.push(`${item.name}: ${basename(f.path)} imports ./${dep}`)
    }
  }
  expect([...new Set(missing)]).toEqual([])
})
