import { expect, test } from "bun:test"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { build } from "vite"
import { relayClientUrl } from "../scripts/relay-client-urls.ts"

test("over the relay, an asset the client's JS references is asked of the start script", async () => {
  const root = mkdtempSync(join(tmpdir(), "relay-client-urls-"))
  writeFileSync(join(root, "a.png"), "png")
  writeFileSync(join(root, "entry.js"), 'globalThis.assetUrl = new URL("./a.png", import.meta.url).href\n')
  await build({
    root,
    base: "/relay-client/",
    logLevel: "silent",
    configFile: false,
    experimental: { renderBuiltUrl: relayClientUrl },
    build: {
      outDir: "out",
      assetsInlineLimit: 0,
      rolldownOptions: { input: join(root, "entry.js"), output: { entryFileNames: "entry.js" } },
    },
  })
  Reflect.set(globalThis, "__roveFile", (path: string) => `data:,${path}`)
  new Function(readFileSync(join(root, "out", "entry.js"), "utf8").replaceAll("import.meta.url", '"blob:x"'))()
  expect(Reflect.get(globalThis, "assetUrl")).toMatch(/^data:,\/relay-client\/assets\/a-[\w-]+\.png$/)
})
