import { execFileSync } from "node:child_process"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { type Plugin, defineConfig } from "vite"

const woff2Only: Plugin = {
  name: "woff2-only",
  enforce: "pre",
  transform: (code, id) =>
    /@fontsource\/|katex\//.test(id) && id.endsWith(".css")
      ? code.replace(/,\s*url\([^)]+\.(?:woff|ttf)\) ?format\(["'](?:woff|truetype)["']\)/g, "")
      : null,
}

const readCatalog = (id: string, webKey: "en" | "zh", tuiKey: "tuiEn" | "tuiZh"): string => {
  const raw = execFileSync(
    "bun",
    [
      "-e",
      `const m = await import(process.argv[1]); process.stdout.write(JSON.stringify([m[${JSON.stringify(webKey)}], m[${JSON.stringify(tuiKey)}]]))`,
      id,
    ],
    { encoding: "utf8", maxBuffer: 16 << 20 },
  )
  const [web, tui] = JSON.parse(raw) as [unknown, unknown]
  return `export const ${webKey} = JSON.parse(${JSON.stringify(JSON.stringify(web))});\nexport const ${tuiKey} = JSON.parse(${JSON.stringify(JSON.stringify(tui))});\n`
}

const lazyI18n: Plugin = {
  name: "lazy-i18n",
  enforce: "pre",
  apply: "build",
  resolveId(source, importer) {
    if (source === "./catalogs/seed.ts" && importer?.endsWith("/i18n/index.ts")) {
      return this.resolve("./catalogs/seed-lazy.ts", importer)
    }
    return null
  },
  load(id) {
    if (id.endsWith("/src/i18n/catalogs/en.ts")) return readCatalog(id, "en", "tuiEn")
    if (id.endsWith("/src/i18n/catalogs/zh.ts")) return readCatalog(id, "zh", "tuiZh")
    return null
  },
}

const webBuild = process.env.ROVE_WEB_BUILD || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
process.env.ROVE_WEB_BUILD = webBuild
const buildId: Plugin = {
  name: "build-id",
  apply: "build",
  generateBundle(_, bundle) {
    const locales: Record<string, string> = {}
    for (const file of Object.values(bundle)) {
      const lang = file.type === "chunk" && /\/i18n\/catalogs\/(en|zh)\.ts$/.exec(file.facadeModuleId ?? "")?.[1]
      if (lang) locales[lang] = file.fileName
    }
    this.emitFile({ type: "asset", fileName: "build.json", source: JSON.stringify({ id: webBuild, locales }) })
  },
}

const themedColours: Plugin = {
  name: "themed-colours",
  apply: "build",
  writeBundle(_, bundle) {
    for (const { fileName, ...file } of Object.values(bundle)) {
      if (file.type !== "asset" || !fileName.endsWith(".css")) continue
      const [frozen] = String(file.source).match(/[\w-]+:\s*var\(--lightningcss-(?:light|dark)[^;}]*/) ?? []
      if (frozen)
        this.error(
          `${fileName}: "${frozen}" stays in its dark colour in the light theme. The minifier wrote it in place of light-dark(); give the light colour under :root[data-scheme="light"] in tailwind.css`,
        )
    }
  },
}

const scriptsNotPreloads: Plugin = {
  name: "scripts-not-preloads",
  apply: "build",
  transformIndexHtml: {
    order: "post",
    handler: (html) =>
      html.replace(/<link rel="modulepreload"([^>]*) href=("[^"]+")>/g, '<script type="module"$1 src=$2></script>'),
  },
}

const bridge = process.env.ROVE_BRIDGE_URL ?? "ws://127.0.0.1:7878"
const bridgeHttp = bridge.replace(/^ws/, "http")

export default defineConfig({
  resolve: { dedupe: ["react", "react-dom"] },
  optimizeDeps: { exclude: ["@gespenst/core"] },
  server: {
    proxy: {
      "/ws": { target: bridge, ws: true },
      "/login": { target: bridgeHttp },
      "/logout": { target: bridgeHttp },
      "/themes": { target: bridgeHttp },
      "/media": { target: bridgeHttp },
    },
  },
  define: { __ROVE_WEB_BUILD__: JSON.stringify(webBuild) },
  plugins: [woff2Only, lazyI18n, buildId, themedColours, scriptsNotPreloads, react(), tailwindcss()],
  worker: { format: "es" },
  build: {
    minify: false,
    outDir: "dist",
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "vendor", test: /node_modules\/(?:\.bun\/)?(react|react-dom|scheduler)[@/]/, priority: 30 },
            { name: "shared", tags: ["$initial"], minShareCount: 2, priority: 10 },
          ],
        },
      },
    },
  },
})
