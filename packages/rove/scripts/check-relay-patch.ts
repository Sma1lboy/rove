import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

const RELAY_AGENT = '"heartbeat-missed"'
const PATCHED = [
  /\.ping\(`\$\{[^}]+\} \$\{Math\.round\(performance\.now\(\)\)\}`\)/,
  /localPort:[^,{}]+,\s*inTurn:/,
] as const

export function relayPatchProblem(dist: string): string | null {
  const files = readdirSync(dist, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.m?js$/.test(file))
    .map((file) => ({ file, code: readFileSync(join(dist, file), "utf8") }))
    .filter(({ code }) => code.includes(RELAY_AGENT))
  if (files.length === 0) return `no file in ${dist} carries the relay agent, so its fix cannot be checked`
  const bare = files.filter(({ code }) => !PATCHED.every((part) => part.test(code))).map(({ file }) => file)
  return bare.length ? `built without the relay agent fix from vendor/relay-kit: ${bare.join(", ")}` : null
}

if (import.meta.main) {
  const problem = relayPatchProblem(process.argv[2] ?? "./dist")
  if (problem) console.error(problem)
  process.exit(problem ? 1 : 0)
}
