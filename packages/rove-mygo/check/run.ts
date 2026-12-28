import { parseArgs } from "node:util"
import { TEST_APP, buildApp } from "../scripts/build-app.ts"
import { buildWeb } from "../scripts/build-web.ts"
import { setUp } from "../scripts/setup.ts"
import { checkAttachments } from "./attachments.ts"
import { checkIdle } from "./idle.ts"
import { checkInput } from "./input.ts"
import { checkKatex } from "./katex.ts"
import { checkLive } from "./live.ts"
import { checkMedia } from "./media.ts"
import { checkMic } from "./mic.ts"
import { checkPages } from "./pages.ts"
import { Report } from "./report.ts"
import { clearAbandoned } from "./roots.ts"
import { checkStart } from "./start.ts"
import { checkTerminal } from "./terminal.ts"
import { checkWorker } from "./worker.ts"

const LIMIT = 5 * 60_000
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { "no-build": { type: "boolean" } },
})
const wants = (part: string) => !positionals.length || positionals.includes(part)
const report = new Report()
clearAbandoned()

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
  if (!["input", "attachments", "terminal", "live", "start"].some(wants)) return
  const { startBackend } = await import("./backend.ts")
  const backend = await startBackend()
  report.add("backend", true)
  try {
    await Promise.all([
      wants("terminal") && report.guard("terminal", () => checkTerminal(report, backend)),
      wants("input") && report.guard("input", () => checkInput(report, backend)),
      wants("start") && report.guard("start", () => checkStart(report, backend.url)),
    ])
    if (wants("attachments")) await report.guard("attachments", () => checkAttachments(report, backend))
    if (wants("live")) await report.guard("live", () => checkLive(report, backend))
  } finally {
    await backend.stop()
  }
}

// One after another, so they add one app at a time to those above.
async function withOwnApps() {
  if (wants("media")) await report.guard("media", () => checkMedia(report))
  if (wants("mic")) await report.guard("mic", () => checkMic(report))
  if (wants("katex")) await report.guard("katex", () => checkKatex(report))
  if (wants("worker")) await report.guard("worker", () => checkWorker(report))
}

if (!values["no-build"]) await report.guard("build", build)
if (!report.failed)
  await Promise.all([
    wants("pages") && report.guard("pages", () => checkPages(report)),
    wants("idle") && report.guard("idle", () => checkIdle(report)),
    report.guard("backend", withBackend),
    withOwnApps(),
  ])
console.log(report.failed ? `${report.failed} failed` : "all fine")
process.exit(report.failed ? 1 : 0)
