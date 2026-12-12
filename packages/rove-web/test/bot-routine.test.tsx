import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { RecentRunList, recentRuns } from "../src/bot-routine.tsx"
import type { BridgeClient } from "../src/bridge.ts"
import { locale } from "../src/i18n/index.ts"

test("one read of a check-in shows only its three newest results and bounded failure and reply text", async () => {
  const calls: unknown[] = []
  const at = "2026-12-12T03:21:00Z"
  const run = { automationId: "check", at, status: "dispatched" }
  const client = {
    async request(...args: unknown[]) {
      calls.push(args)
      return {
        runs: [
          { ...run, id: "foreign", automationId: "other", error: "other bot" },
          {
            ...run,
            id: "4",
            status: "dispatch_failed",
            error: 'Delivery: {"error":{"code":"401","message":"Expired token"}}',
          },
          { ...run, id: "3", status: "skipped_blocked", blocked: { reason: "quota" } },
          { ...run, id: "2", response: { text: `Ready ${"x".repeat(200)}hidden tail` } },
          { ...run, id: "1", error: "old failure" },
        ],
      }
    },
  } as unknown as BridgeClient
  const runs = await recentRuns(client, "check")
  expect(calls).toEqual([["routine.runs", { id: "check" }]])
  const before = locale.get()
  try {
    locale.set("en")
    const html = renderToStaticMarkup(<RecentRunList runs={runs} />)
    expect(html.match(/<time /g)).toHaveLength(3)
    expect(html).toContain(at)
    expect(html).toContain("401: Expired token")
    expect(html).toContain("blocked: rate limited")
    expect(html).toContain("Ready")
    expect(html).not.toMatch(/other bot|old failure|hidden tail/)
    locale.set("zh")
    expect(renderToStaticMarkup(<RecentRunList runs={runs} />)).toContain("触发限流")
    expect(renderToStaticMarkup(<RecentRunList runs={[]} />)).toContain("尚未执行")
  } finally {
    locale.set(before)
  }
})
