import { expect, test } from "bun:test"
import { Glob } from "bun"

const UI = `${import.meta.dir}/../src/ui`

test("src/ui does not re-export Rove UI, so every component has one file", async () => {
  const passed: string[] = []
  for await (const file of new Glob("**/*.{ts,tsx}").scan(UI)) {
    const src = await Bun.file(`${UI}/${file}`).text()
    const imported = new Set(
      [...src.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"@sma1lboy\/rove-ui\//g)].flatMap(([, names]) =>
        (names ?? "").split(",").map((n) =>
          n
            .replace(/^\s*type\s+/, "")
            .split(" as ")
            .at(-1)
            ?.trim(),
        ),
      ),
    )
    if (/export\s+(?:type\s+)?(?:\*|\{[^}]*\})[^\n]*from\s+"@sma1lboy\/rove-ui\//.test(src)) passed.push(file)
    for (const [, names] of src.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}\s*$/gm))
      for (const n of (names ?? "").split(","))
        if (imported.has(n.split(" as ")[0]?.trim())) passed.push(`${file}: ${n.trim()}`)
  }
  expect(passed, "Import it from @sma1lboy/rove-ui at the call site instead").toEqual([])
})
