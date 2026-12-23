import { fileURLToPath } from "node:url"
import base from "./vite.config.ts"

const here = (file: string) => fileURLToPath(new URL(file, import.meta.url))

export default {
  ...base,
  build: {
    ...base.build,
    rolldownOptions: {
      ...base.build?.rolldownOptions,
      input: { demo: here("demo.html"), gallery: here("gallery.html"), ui: here("src/ui.ts") },
      preserveEntrySignatures: "strict",
      output: {
        ...base.build?.rolldownOptions?.output,
        entryFileNames: (chunk: { name: string }) => (chunk.name === "ui" ? "src/ui.ts" : "assets/[name]-[hash].js"),
      },
    },
  },
}
