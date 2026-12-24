import { TabCloseBroker } from "@sma1lboy/rove-daemon/daemon/stores/tab-close-broker.ts"
import { describe, expect, it } from "vitest"
import { TASK, dispatch, fakeCtx } from "./handler-test-context.ts"

describe("TabCloseBroker", () => {
  it("a false acknowledgement is accepted but settles nothing", async () => {
    const broker = new TabCloseBroker()
    const pending = broker.create("req-1", 10_000)
    const unsettled = Symbol("still-pending")

    expect(broker.settle("req-1", false)).toBe(true)
    expect(await Promise.race([pending, Promise.resolve(unsettled)])).toBe(unsettled)

    expect(broker.settle("req-1", true)).toBe(true)
    expect(await pending).toBe(true)
    expect(broker.settle("req-1", true)).toBe(false)
    broker.clear()
  })

  it("an unknown request id is rejected either way", () => {
    const broker = new TabCloseBroker()
    expect(broker.settle("never-created", true)).toBe(false)
    expect(broker.settle("never-created", false)).toBe(false)
  })

  it("a TUI that did not close the tab leaves the request open for one that did", async () => {
    const { ctx, rec } = fakeCtx({ getTask: () => TASK })
    const pending = dispatch("terminalTab.close", { taskId: "t1", tabId: "tab-3" }, ctx)
    const requestId = (rec.published[0] as { payload: Record<string, unknown> }).payload.requestId as string
    const unsettled = Symbol("still-pending")

    expect(await dispatch("terminalTab.closeReply", { requestId, closed: false }, ctx)).toEqual({ ok: true })
    expect(await Promise.race([pending, Promise.resolve(unsettled)])).toBe(unsettled)

    expect(await dispatch("terminalTab.closeReply", { requestId }, ctx)).toEqual({ ok: true })
    expect(await Promise.race([pending, Promise.resolve(unsettled)])).toBe(unsettled)

    expect(await dispatch("terminalTab.closeReply", { requestId, closed: true }, ctx)).toEqual({ ok: true })
    expect(await pending).toEqual({ ok: true, handled: true })
  })
})
