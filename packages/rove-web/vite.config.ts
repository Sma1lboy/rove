import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { type Plugin, defineConfig } from "vite"

const woff2Only: Plugin = {
  name: "woff2-only",
  enforce: "pre",
  transform: (code, id) =>
    id.includes("@fontsource/") && id.endsWith(".css")
      ? code.replace(/,\s*url\([^)]+\.woff\) format\('woff'\)/g, "")
      : null,
}

const webBuild = process.env.ROVE_WEB_BUILD || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
process.env.ROVE_WEB_BUILD = webBuild
const buildId: Plugin = {
  name: "build-id",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "build.json", source: JSON.stringify({ id: webBuild }) })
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
    },
  },
  define: { __ROVE_WEB_BUILD__: JSON.stringify(webBuild) },
  plugins: [woff2Only, buildId, react(), tailwindcss()],
  worker: { format: "es" },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "vendor", test: /node_modules\/(?:\.bun\/)?(react|react-dom|scheduler)/, priority: 30 },
            { name: "shared", minShareCount: 2, priority: 10 },
          ],
        },
      },
    },
  },
})
