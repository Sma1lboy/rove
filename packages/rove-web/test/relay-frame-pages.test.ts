import { expect, test } from "bun:test"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { build } from "vite"

const FRAMES = join(import.meta.dir, "../src/lib/sandbox-frame.ts")

async function framePageAt(base: string): Promise<unknown> {
  const root = mkdtempSync(join(tmpdir(), "relay-frame-pages-"))
  writeFileSync(
    join(root, "entry.js"),
    `import { framePage } from ${JSON.stringify(FRAMES)}\nglobalThis.framePageHere = framePage("artifact-frame.html")\n`,
  )
  await build({
    root,
    base,
    logLevel: "silent",
    configFile: false,
    build: {
      outDir: "out",
      rolldownOptions: { input: join(root, "entry.js"), output: { entryFileNames: "entry.js" } },
    },
  })
  new Function(readFileSync(join(root, "out", "entry.js"), "utf8"))()
  return Reflect.get(globalThis, "framePageHere")
}

test("over a relay the isolated page is the one the relay serves at its root", async () => {
  expect(await framePageAt("/relay-client/")).toBe("/artifact-frame.html")
})

test("a site under a folder keeps its own", async () => {
  expect(await framePageAt("/demo/")).toBe("/demo/artifact-frame.html")
})
