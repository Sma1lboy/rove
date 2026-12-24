import { createHash } from "node:crypto"
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { en, zh } from "../src/i18n/workspace.ts"
import type { OpenManifest } from "../src/relay/open/files.ts"

const words = ({ relay, workspace }: Pick<typeof en, "relay" | "workspace">) => ({
  loading: relay.loading,
  damaged: relay.damaged,
  failed: relay.failed,
  retry: workspace.retry,
})

export function openManifest(out: string): OpenManifest {
  const html = readFileSync(`${out}/relay-client/index.html`, "utf8")
  const script = /<script type="module"[^>]* src="([^"]+)"/.exec(html)?.[1]
  const css = [...html.matchAll(/<link rel="stylesheet"[^>]* href="([^"]+)"/g)].map((m) => m[1] as string)
  if (!script || css.length !== 1 || !css[0]) throw new Error("the relay client is not one script and one stylesheet")
  const text = `${readFileSync(`${out}${script}`, "utf8")}\n${readFileSync(`${out}${css[0]}`, "utf8")}`
  const named = new Set([script, css[0]])
  for (const [path] of text.matchAll(/(?:\/relay-client)?\/assets\/[\w.-]+\.(?:woff2|png|webp|wav)/g)) named.add(path)
  const files: Record<string, readonly [number, string]> = {}
  for (const path of named) {
    const bytes = readFileSync(`${out}${path}`)
    files[path] = [bytes.byteLength, createHash("sha256").update(bytes).digest("hex")]
  }
  const known = new Set([...named].map((path) => path.split("/").at(-1)))
  const lost = readdirSync(`${out}/relay-client/assets`).filter((f) => !/\.(?:js|wasm)$/.test(f) && !known.has(f))
  if (lost.length > 0) throw new Error(`the relay page would never load ${lost.join(", ")}`)
  return { script, css: css[0], files }
}

export async function buildRelayStart(out: string): Promise<void> {
  const page = `${out}/relay-client/index.html`
  const manifest = openManifest(out)
  const built = await Bun.build({
    entrypoints: ["src/relay/open/start.ts"],
    target: "browser",
    minify: true,
    define: {
      __OPEN_MANIFEST__: JSON.stringify(manifest),
      __OPEN_WORDS__: JSON.stringify({ en: words(en), zh: words(zh) }),
    },
  })
  const js = built.success ? await built.outputs[0]?.text() : undefined
  if (!js) throw new AggregateError(built.logs, "relay start script build failed")
  const name = `start-${createHash("sha256").update(js).digest("hex").slice(0, 8)}.js`
  if (existsSync(`${out}/relay-client/assets/${name}`)) throw new Error(`${name} is already taken`)
  writeFileSync(`${out}/relay-client/assets/${name}`, js)
  const html = readFileSync(page, "utf8")
    .replace(/\s*<link rel="stylesheet"[^>]*>/g, "")
    .replace(manifest.script, `/relay-client/assets/${name}`)
  writeFileSync(page, html)
}
