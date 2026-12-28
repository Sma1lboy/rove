import { parseArgs } from "node:util"
import { TEST_APP, buildApp } from "../scripts/build-app.ts"
import { buildWeb } from "../scripts/build-web.ts"
import { setUp } from "../scripts/setup.ts"
import { checkSpeech, checkUse } from "./accessibility-use.ts"
import { checkAttachments } from "./attachments.ts"
import { checkDrag } from "./drag.ts"
import { checkFocus } from "./focus.ts"
import { checkIdle } from "./idle.ts"
import { checkDigest } from "./digest.ts"
import { checkHistory } from "./history.ts"
import { checkEditing } from "./editing.ts"
import { checkEditingLive } from "./editing-live.ts"
import { checkInput } from "./input.ts"
import { checkKatex } from "./katex.ts"
import { checkLive } from "./live.ts"
import { checkMedia } from "./media.ts"
import { checkNotification } from "./notification.ts"
import { checkPages } from "./pages.ts"
import { Report } from "./report.ts"
import { clearAbandoned } from "./roots.ts"
import { checkRestyle } from "./restyle.ts"
import { checkSelection } from "./selection.ts"
import { checkStart } from "./start.ts"
import { checkStorage } from "./storage.ts"
import { checkTerminal } from "./terminal.ts"
import { checkTimers } from "./timers.ts"
import { checkVisibility } from "./visibility.ts"
import { checkWebviews } from "./webview.ts"
import { checkWorker } from "./worker.ts"

const LIMIT = 10 * 60_000
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { "no-build": { type: "boolean" } },
})
const wants = (part: string) => !positionals.length || positionals.includes(part)
const report = new Report()
clearAbandoned()

setTimeout(() => {
  report.add("time", false, "the check took more than 10 minutes")
  process.exit(1)
}, LIMIT).unref()

async function build() {
  await setUp()
  await Promise.all([buildWeb(), buildApp(TEST_APP, { automation: true })])
  report.add("build", true)
}

async function withBackend() {
  if (!["drag", "focus", "storage", "input", "attachments", "terminal", "live", "start", "selection", "notification", "webview", "documents", "accessibility"].some(wants)) return
  const { startBackend } = await import("./backend.ts")
  const backend = await startBackend()
  report.add("backend", true)
  try {
    await Promise.all([
      wants("notification") && report.guard("notification", () => checkNotification(report, backend)),
      wants("storage") && report.guard("storage", () => checkStorage(report, backend)),
      wants("terminal") && report.guard("terminal", () => checkTerminal(report, backend)),
      wants("input") && report.guard("input", () => checkInput(report, backend)),
      wants("start") && report.guard("start", () => checkStart(report, backend.url)),
    ])
    if (wants("attachments")) await report.guard("attachments", () => checkAttachments(report, backend))
    if (wants("focus")) await report.guard("focus", () => checkFocus(report, backend))
    if (wants("webview")) await report.guard("webview", () => checkWebviews(report, backend))
    if (wants("documents")) await report.guard("documents", () => checkEditingLive(report, backend))
    if (wants("drag")) await report.guard("drag", () => checkDrag(report, backend))
    if (wants("live")) await report.guard("live", () => checkLive(report, backend))
    if (wants("selection")) await report.guard("selection", () => checkSelection(report, backend))
    if (wants("accessibility")) await report.guard("accessibility", () => checkSpeech(report, backend))
  } finally {
    await backend.stop()
  }
}

// One after another, so they add one app at a time to those above.
async function withOwnApps() {
  if (wants("media")) await report.guard("media", () => checkMedia(report))
  if (wants("katex")) await report.guard("katex", () => checkKatex(report))
  if (wants("worker")) await report.guard("worker", () => checkWorker(report))
}

if (!values["no-build"]) await report.guard("build", build)
if (!report.failed)
  await Promise.all([
    (wants("pages") || wants("accessibility")) &&
      report.guard("pages", () => checkPages(report, { sizes: wants("pages"), names: wants("accessibility") })),
    wants("accessibility") && report.guard("accessibility", () => checkUse(report)),
    wants("idle") && report.guard("idle", () => checkIdle(report)),
    wants("digest") && report.guard("digest", () => checkDigest(report)),
    wants("restyle") && report.guard("restyle", () => checkRestyle(report)),
    wants("timers") && report.guard("timers", () => checkTimers(report)),
    wants("history") && report.guard("history", () => checkHistory(report)),
    wants("visibility") && report.guard("visibility", () => checkVisibility(report)),
    report.guard("backend", withBackend),
    withOwnApps(),
  ])
if (!report.failed && wants("editing")) await report.guard("editing", () => checkEditing(report))
console.log(report.failed ? `${report.failed} failed` : "all fine")
process.exit(report.failed ? 1 : 0)
