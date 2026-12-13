import { expect, test } from "bun:test"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { build } from "vite"
import { relayClientUrl } from "../scripts/relay-client-urls.ts"

test("over the relay, a bundled asset URL resolves while the client runs as a blob: script", async () => {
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
  const js = readFileSync(join(root, "out", "entry.js"), "utf8")
  const location = { href: "https://relay.example/" }
  new Function("location", js.replaceAll("import.meta.url", JSON.stringify("blob:https://relay.example/0f2c")))(
    location,
  )
  expect(Reflect.get(globalThis, "assetUrl")).toMatch(/^https:\/\/relay\.example\/relay-client\/assets\/a-.+\.png$/)
})
