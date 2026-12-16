import { expect, test } from "bun:test"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { build } from "vite"
import { relayClientUrl } from "../scripts/relay-client-urls.ts"
import { JS_ASSET, inlineAssets } from "../src/relay/relay-assets.ts"
import type { RelayTransport } from "../src/relay/relay-transport.ts"

test("over the relay, an asset the client's JS references loads through the tunnel as a blob:", async () => {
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
  const tunnel = {
    fetch: async (path: string) =>
      new Response(readFileSync(join(root, "out", path.replace("/relay-client/", ""))), {
        headers: { "content-type": "image/png" },
      }),
  } as unknown as RelayTransport
  const js = await inlineAssets(tunnel, readFileSync(join(root, "out", "entry.js"), "utf8"), JS_ASSET, JSON.stringify)
  const location = { href: "https://relay.example/" }
  new Function("location", js.replaceAll("import.meta.url", JSON.stringify("blob:https://relay.example/0f2c")))(
    location,
  )
  const asset = await fetch(Reflect.get(globalThis, "assetUrl"))
  expect(await asset.text()).toBe("png")
})
