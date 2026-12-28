import { afterAll, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"

const g = globalThis as Record<string, unknown>
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { language: "en-US", languages: ["en-US"], platform: "Linux", userAgent: "bun" },
})
g.window ??= globalThis
const memory = new Map<string, string>()
g.localStorage ??= {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
}
g.sessionStorage ??= g.localStorage
g.location ??= { hash: "", search: "", pathname: "/", origin: "http://localhost", href: "http://localhost/" }
const { locale } = await import("../src/i18n/index.ts")
const { startingRepo } = await import("../src/routines/routine-composer.tsx")
const { filterRuns } = await import("../src/routines/routine-run-log.ts")
const { RunLog } = await import("../src/routines/routine-run-log.tsx")
const { workspaceOf } = await import("../src/routines/routines-data.ts")

const was = locale.get()
afterAll(() => locale.set(was))

const REPOS = ["/work/acme-api", "/work/billing"]
const session = (over: Record<string, unknown>) => ({ id: "T1", repo: "/work/billing", kind: "task", ...over }) as never

test("New routine starts on the workspace of the session you are in: its folder, No folder, or the first one when it has neither", () => {
  expect(startingRepo(REPOS, workspaceOf(session({})))).toBe("/work/billing")
  const loose = session({ kind: "dir", noProject: true, repo: "/home/.rove/sessions/draft" })
  expect(startingRepo(REPOS, workspaceOf(loose))).toBeNull()
  expect(startingRepo(REPOS, workspaceOf(session({ repo: "/home/.rove/bots/alfred" })))).toBe("/work/acme-api")
  expect(startingRepo(REPOS, workspaceOf(undefined))).toBe("/work/acme-api")
})

const run = (n: number, over: Record<string, unknown> = {}) =>
  ({
    id: `r${n}`,
    automationId: "a",
    runNumber: n,
    scheduledFor: "2026-12-28T09:00:00.000Z",
    at: "2026-12-28T09:00:01.000Z",
    status: "dispatched",
    trigger: "manual",
    taskId: "T1",
    tabId: "tab-1",
    ...over,
  }) as never

const unreported = run(2, {
  deliveryStatus: "missing",
  deliveryMissing: { cause: "turn-failed", reason: "turn-failed: Not logged in · Please run /login" },
})

test("a run that never reported back reads failed with the same reason as the list, and is found under Failed", () => {
  locale.set("en")
  const runs = [unreported, run(1, { deliveryStatus: "reported", response: { text: "done", at: "" } })]
  expect(filterRuns(runs, "failed").map((row) => row.runNumber)).toEqual([2])
  expect(filterRuns(runs, "ok").map((row) => row.runNumber)).toEqual([1])
  const log = renderToStaticMarkup(
    <RunLog
      runs={[unreported]}
      now={Date.parse("2026-12-28T09:05:00.000Z")}
      when={() => "5m ago"}
      openRun={() => {}}
    />,
  )
  expect(log).toContain("failed, tab-1")
  expect(log).toContain("The engine hit an error before it reported back. Not logged in · Please run /login")
  expect(log).not.toContain("Sent to a session")
})
