const result = await Bun.build({
  entrypoints: ["src/main.ts", "src/preload.ts"],
  outdir: "dist",
  target: "node",
  format: "cjs",
  external: ["electron"],
  sourcemap: "linked",
  define: { __BUILT_AT__: JSON.stringify(new Date().toISOString()) },
})
if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}
console.log(`built ${result.outputs.map((o) => o.path.replace(`${process.cwd()}/`, "")).join(", ")}`)
