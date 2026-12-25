/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { DaemonConnectionState } from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { AutomationsPage } from "../../src/tui-react/component/automations-page"
import { UpdatePage } from "../../src/tui-react/component/update-page"
import { act, renderComponent, waitForFrameText } from "./harness"

const NOW = Date.now()
const AUTOMATION = {
  id: "a1",
  name: "weekday audit",
  repo: "/x/rove",
  prompt: "audit",
  schedule: "0 9 * * MON-FRI",
  enabled: true,
  nextRunAt: new Date(NOW + 3_600_000).toISOString(),
  missedRunGraceMinutes: 60,
  createdAt: "2026-07-01T00:00:00Z",
  updatedAt: "2026-07-01T00:00:00Z",
}

function fakeOrchestrator(opts: { automations?: unknown[] } = {}) {
  const connection = createStateCell<DaemonConnectionState>("online")
  const automations = opts.automations ?? []
  let failing = false
  const rejected = Promise.withResolvers<void>()
  const orchestrator = {
    connectionStateSignal: () => connection,
    listAutomations: async () => {
      if (failing) {
        rejected.resolve()
        throw new Error("daemon socket closed")
      }
      return { automations, keepsDaemonAlive: automations.length > 0 }
    },
    automationRuns: async () => ({ runs: [] }),
    listTasks: () => [{ repo: "/x/rove" }],
  } as unknown as RemoteOrchestrator
  return {
    orchestrator,
    connection,
    failReads: (on = true) => {
      failing = on
    },
    readRejected: rejected.promise,
  }
}

test("a failed registry check does not render as green up-to-date", async () => {
  const previous = process.env.ROVE_FAKE_UPDATE ?? ""
  process.env.ROVE_FAKE_UPDATE = ""
  const realFetch = globalThis.fetch
  globalThis.fetch = (async () => {
    throw new Error("offline")
  }) as unknown as typeof fetch
  try {
    const { frame } = await renderComponent(<UpdatePage onClose={() => {}} />, { width: 74, height: 20 })
    const text = await waitForFrameText(frame, "could not reach the registry", { timeoutMs: 3000 })
    expect(text).toContain("reopen Update to retry")
    expect(text).not.toContain(`latest  v${process.env.npm_package_version ?? ""}`)
  } finally {
    globalThis.fetch = realFetch
    process.env.ROVE_FAKE_UPDATE = previous
  }
})

test("the routines page keeps its rows when a poll fails", async () => {
  const { orchestrator, connection, failReads, readRejected } = fakeOrchestrator({ automations: [AUTOMATION] })
  const { frame, mockInput } = await renderComponent(
    <AutomationsPage orchestrator={orchestrator} focused={true} onClose={() => {}} />,
    { width: 74, height: 20, providers: { dialog: true, notifications: true } },
  )
  await waitForFrameText(frame, "weekday audit")

  failReads()
  await act(async () => {
    connection.set("disconnected")
  })
  await act(async () => {
    mockInput.pressKey("r")
    await readRejected
  })
  await act(async () => {})
  expect(await frame()).toContain("weekday audit")
})

test("the routines page says a first read failed instead of claiming there are none, then recovers", async () => {
  const { orchestrator, failReads } = fakeOrchestrator({ automations: [AUTOMATION] })
  failReads()
  const { frame, mockInput } = await renderComponent(
    <AutomationsPage orchestrator={orchestrator} focused={true} onClose={() => {}} />,
    { width: 74, height: 20, providers: { dialog: true, notifications: true } },
  )
  const failed = await waitForFrameText(frame, "Could not read the routines: daemon socket closed")
  expect(failed).not.toContain("No routines")
  expect(failed).not.toContain("none active")
  failReads(false)
  await act(async () => {
    mockInput.pressKey("r")
  })
  expect(await waitForFrameText(frame, "weekday audit")).not.toContain("Could not read")
})
