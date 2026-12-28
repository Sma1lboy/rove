import { dirname, resolve } from "node:path"
import type { BunPlugin } from "bun"
import { PACKAGE, WEB } from "./paths.ts"

const FROM_WEB = resolve(WEB, "src")
export const bloub = resolve(dirname(Bun.resolveSync("@meowsora/bloub/package.json", FROM_WEB)), "dist/plush")
const local = (path: string) => resolve(PACKAGE, "src", path)

function resolver(native: boolean): BunPlugin {
  return {
    name: "rove-web",
    setup(b) {
      b.onResolve({ filter: /^@web\// }, (a) => ({ path: resolve(FROM_WEB, a.path.slice(5)) }))
      b.onResolve({ filter: /^react(-dom)?(\/|$)/ }, (a) => ({ path: Bun.resolveSync(a.path, WEB) }))
      if (native) {
        b.onResolve({ filter: /\/(xterm\/term-mount|ghostty\/term-mount-ghostty)\.ts$/ }, () => ({
          path: local("terminal/mount.ts"),
        }))
        b.onResolve({ filter: /^bloub-tint$/ }, () => ({ path: `${bloub}/tint.js` }))
        b.onResolve({ filter: /\/tint\.js$/ }, (a) =>
          a.importer.includes("bloub") ? { path: local("replace/bloub-tint.ts") } : undefined,
        )
      }
      b.onResolve({ filter: /\?inline$/ }, (a) => ({
        path: Bun.resolveSync(a.path.slice(0, -"?inline".length), dirname(a.importer)),
        namespace: "inline",
      }))
      b.onLoad({ filter: /./, namespace: "inline" }, async (a) => ({
        contents: `export default ${JSON.stringify(`data:image/svg+xml,${encodeURIComponent(await Bun.file(a.path).text())}`)}`,
        loader: "js",
      }))
      b.onResolve({ filter: /\?(url|raw|worker)/ }, (a) => ({ path: a.path, namespace: "url" }))
      b.onLoad({ filter: /./, namespace: "url" }, (a) => ({
        contents: `export default ${JSON.stringify(`asset:${a.path}`)}`,
        loader: "js",
      }))
      if (native)
        // Its rules are in the style table; loading it asks for its fonts.
        b.onLoad({ filter: /\/katex\.min\.css$/ }, () => ({
          contents: `globalThis.__host?.("katex-fonts", "")`,
          loader: "js",
        }))
      b.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "js" }))
      // A worker has no module loader: what it imports by address is read and run.
      b.onLoad({ filter: /\/mermaid-worker\.ts$/ }, async (a) => {
        const source = await Bun.file(a.path).text()
        const call = "await import(/* @vite-ignore */ ask.file)"
        if (!source.includes(call)) throw new Error(`${a.path} no longer imports its file this way`)
        return { contents: source.replace(call, "globalThis.__load(ask.file)"), loader: "ts" }
      })
    },
  }
}

export async function bundle(entry: string, native: boolean): Promise<{ code: string; inputs: string[] }> {
  const result = await Bun.build({
    entrypoints: [resolve(PACKAGE, entry)],
    target: "browser",
    format: "iife",
    minify: { syntax: true, whitespace: true, identifiers: !process.env.KEEP_NAMES },
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.env.DEV": "false",
      "import.meta.env.BASE_URL": '"/"',
      "import.meta.env": "{}",
      "import.meta.url": '"http://x/"',
      "import.meta.resolve": "undefined",
    },
    loader: { ".woff2": "file", ".wasm": "file", ".svg": "text" },
    plugins: [resolver(native)],
    metafile: true,
    throw: false,
  } as never)
  if (!result.success) throw new AggregateError(result.logs, `cannot bundle ${entry}`)
  const main = result.outputs.find((output) => output.kind === "entry-point")
  if (!main) throw new Error(`${entry} made no script`)
  const inputs = Object.keys((result as any).metafile.inputs).map((path) => resolve(path))
  return { code: await main.text(), inputs }
}

export const asciiOnly = (code: string) =>
  code.replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)
