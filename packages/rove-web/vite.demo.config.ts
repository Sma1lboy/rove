import base from "./vite.config.ts"

export default {
  ...base,
  base: "./",
  publicDir: false,
  build: { outDir: "dist-demo", emptyOutDir: true, rollupOptions: { input: "demo.html" } },
}
