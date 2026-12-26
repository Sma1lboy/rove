import { mkdirSync } from "node:fs"
import { headlessBuilds } from "@sma1lboy/rove-core/engine/headless/build.ts"

const OUT_DIR = "./release-bin"
mkdirSync(OUT_DIR, { recursive: true })

const outfile = `${OUT_DIR}/rove`
const result = await Bun.build({
  entrypoints: ["./src/cli/rove.ts"],
  conditions: ["browser"],
  external: ["node-pty"],
  minify: { syntax: true, whitespace: true, identifiers: false },
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    ROVE_HEADLESS_BUILD: JSON.stringify(await headlessBuilds()),
  },
  compile: { outfile },
})
if (!result.success) {
  console.error("compile failed:")
  for (const log of result.logs) console.error(log)
  process.exit(1)
}
console.log(`compiled ${outfile}`)
