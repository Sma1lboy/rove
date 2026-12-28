import { parseArgs } from "node:util"
import { TEST_APP, buildApp } from "../scripts/build-app.ts"
import { buildWeb } from "../scripts/build-web.ts"
import { setUp } from "../scripts/setup.ts"
import { checkInput } from "./input.ts"
import { checkPages } from "./pages.ts"
import { Report } from "./report.ts"
import { checkTerminal } from "./terminal.ts"

const LIMIT = 5 * 60_000
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { "no-build": { type: "boolean" } },
})
const wants = (part: string) => !positionals.length || positionals.includes(part)
const report = new Report()

setTimeout(() => {
  report.add("time", false, "the check took more than 5 minutes")
  process.exit(1)
}, LIMIT).unref()

async function build() {
  await setUp()
  await Promise.all([buildWeb(), buildApp(TEST_APP, { automation: true })])
  report.add("build", true)
}

async function withBackend() {
  if (!wants("input") && !wants("terminal")) return
  const { startBackend } = await import("./backend.ts")
  const backend = await startBackend()
  report.add("backend", true)
  try {
    if (wants("terminal")) await report.guard("terminal", () => checkTerminal(report, backend))
    if (wants("input")) await report.guard("input", () => checkInput(report, backend))
  } finally {
    await backend.stop()
  }
}

if (!values["no-build"]) await report.guard("build", build)
if (!report.failed)
  await Promise.all([
    wants("pages") && report.guard("pages", () => checkPages(report)),
    report.guard("backend", withBackend),
  ])
console.log(report.failed ? `${report.failed} failed` : "all fine")
process.exit(report.failed ? 1 : 0)
