import { readFileSync } from "node:fs"
import type { Plugin } from "vite"
import base from "./vite.config.ts"

const framePages: Plugin = {
  name: "frame-pages",
  apply: "build",
  generateBundle() {
    for (const fileName of ["artifact-frame.html", "widget-frame.html"])
      this.emitFile({ type: "asset", fileName, source: readFileSync(new URL(`public/${fileName}`, import.meta.url)) })
  },
}

export default {
  ...base,
  base: "./",
  publicDir: false,
  plugins: [...(base.plugins ?? []), framePages],
  build: { outDir: "dist-demo", emptyOutDir: true, rollupOptions: { input: "demo.html" } },
}
