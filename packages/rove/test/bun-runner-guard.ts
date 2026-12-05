const file = process.argv[1] ?? ""
if (/\/test\//.test(file) && !file.includes("/test/render/")) {
  console.error(
    `${file} is a vitest file, not a bun test: bun x vitest run <file> (test/daemon/**: bun run test:socket).`,
  )
  process.exit(1)
}
