import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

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
  plugins: [react(), tailwindcss()],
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
