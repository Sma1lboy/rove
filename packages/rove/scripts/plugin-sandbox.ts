const [name, verb, ...rest] = process.argv.slice(2)
if (!name || !verb) {
  console.error("usage: bun run scripts/plugin-sandbox.ts <name> <link <dir…>|run|api <args…>|smoketest|home|reset>")
  process.exit(2)
}

const forwarded =
  verb === "link" ? ["run", "plugin", "link", ...rest] : verb === "api" ? ["run", "api", ...rest] : [verb, ...rest]

const child = Bun.spawn([process.execPath, "run", "scripts/dev-sandbox.ts", "--name", name, ...forwarded], {
  cwd: process.cwd(),
  stdin: "inherit",
  stdout: "inherit",
  stderr: "inherit",
})
process.exit(await child.exited)
