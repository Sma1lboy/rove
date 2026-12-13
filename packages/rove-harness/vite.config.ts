/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite"
import viteReact from "@vitejs/plugin-react"
import { type Plugin, defineConfig } from "vite"
import { configDefaults } from "vitest/config"

const woff2Only: Plugin = {
  name: "woff2-only",
  enforce: "pre",
  transform: (code, id) =>
    id.includes("@fontsource/") && id.endsWith(".css") ? code.replace(/,\s*url\([^)]+\.woff\) format\('woff'\)/g, "") : null,
}

const ptyPort = process.env.ROVE_PTY_PORT ?? "5175"

const config = defineConfig({
  resolve: { tsconfigPaths: true, dedupe: ["react", "react-dom"] },
  server: {
    proxy: {
      "/pty": {
        target: `ws://localhost:${ptyPort}`,
        ws: true,
        changeOrigin: true,
        ...(process.env.ROVE_HARNESS_LAN === "1"
          ? { headers: { origin: "http://localhost" } }
          : {}),
      },
    },
  },
  plugins: [
    woff2Only,
    tailwindcss(),
    viteReact(),
  ],
  test: { exclude: [...configDefaults.exclude, "e2e/**"], setupFiles: ["../../scripts/strip-rove-session-env.mjs"] },
})

export default config
