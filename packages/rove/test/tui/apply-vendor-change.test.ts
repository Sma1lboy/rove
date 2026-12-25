import { describe, expect, test, vi } from "vitest"
import {
  type EnginePick,
  type TaskActionContext,
  applyVendorChange,
  pickVendorFlow,
} from "../../src/tui/lib/task-actions"

function ctx(setVendor: () => Promise<void>) {
  return {
    orch: { setVendor: vi.fn(setVendor) } as never,
    logger: { error: vi.fn() },
    logPrefix: "[test]",
    notifyError: vi.fn(),
    notifyInfo: vi.fn(),
  }
}

describe("applyVendorChange", () => {
  test("a successful switch reports that it applies on reopen", async () => {
    const c = ctx(async () => {})
    await expect(applyVendorChange(c, "t1", "codex")).resolves.toBe(true)
    expect(c.notifyError).not.toHaveBeenCalled()
    const said = c.notifyInfo.mock.calls[0]?.[0] as string
    expect(said).toContain("applies on reopen")
  })

  test("stays silent on success when the caller already showed the result", async () => {
    const c = ctx(async () => {})
    await expect(applyVendorChange(c, "t1", "codex", { silentSuccess: true })).resolves.toBe(true)
    expect(c.notifyInfo).not.toHaveBeenCalled()
    expect(c.notifyError).not.toHaveBeenCalled()
  })

  test("still reports a FAILURE even when success is silent", async () => {
    const c = ctx(async () => {
      throw new Error("daemon refused")
    })
    await expect(applyVendorChange(c, "t1", "codex", { silentSuccess: true })).resolves.toBe(false)
    expect(c.notifyError).toHaveBeenCalled()
  })

  test("a rejected switch reports the failure and the reason", async () => {
    const c = ctx(async () => {
      throw new Error("daemon refused")
    })
    await expect(applyVendorChange(c, "t1", "codex")).resolves.toBe(false)
    expect(c.logger.error).toHaveBeenCalled()
    const said = c.notifyError.mock.calls[0]?.[0] as string
    expect(said).toContain("Couldn't switch the engine")
    expect(said).toContain("daemon refused")
    expect(c.notifyInfo).not.toHaveBeenCalled()
  })
})

describe("pickVendorFlow", () => {
  const task = { id: "t1", vendor: "claude", modelEffort: undefined, model: "sonnet" }
  function flowCtx(pick: EnginePick | undefined) {
    const setVendor = vi.fn(async () => {})
    const c: TaskActionContext & { setVendor: typeof setVendor; pickEngine: ReturnType<typeof vi.fn> } = {
      orch: { setVendor } as never,
      setVendor,
      tasks: () => [task] as never,
      confirm: async () => true,
      promptText: async () => undefined,
      pickEngine: vi.fn(async () => pick),
      logger: { error: vi.fn() },
      logPrefix: "[test]",
    }
    return c
  }

  test("opens on the task's engine, level and model", async () => {
    const c = flowCtx(undefined)
    await pickVendorFlow(c, "t1")
    expect(c.pickEngine).toHaveBeenCalledWith(
      expect.objectContaining({ current: "claude", currentEffort: undefined, currentModel: "sonnet" }),
    )
    expect(c.setVendor).not.toHaveBeenCalled()
  })

  test("re-picking the same engine with the same model writes nothing", async () => {
    const c = flowCtx({ vendor: "claude", model: "sonnet" })
    await pickVendorFlow(c, "t1")
    expect(c.setVendor).not.toHaveBeenCalled()
  })

  test("a running session's own tab changes, and the task's record is left alone", async () => {
    const change = vi.fn(async () => {})
    const c = flowCtx({ vendor: "claude", model: "opus", effort: "high" })
    const running = { ...c, runningEngine: () => ({ vendor: "claude", model: "haiku", modelEffort: "low", change }) }
    await pickVendorFlow(running, "t1")
    expect(c.pickEngine).toHaveBeenCalledWith(expect.objectContaining({ currentModel: "haiku", currentEffort: "low" }))
    expect(change).toHaveBeenCalledWith({ vendor: "claude", model: "opus", effort: "high" })
    expect(c.setVendor).not.toHaveBeenCalled()
  })

  test("a model-only change is a real change and persists with its tri-state", async () => {
    const c = flowCtx({ vendor: "claude", model: "" })
    await pickVendorFlow(c, "t1")
    expect(c.setVendor).toHaveBeenCalledWith("t1", "claude", undefined, "")
  })
})
