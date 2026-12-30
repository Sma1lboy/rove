import { type MockInstance, afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  clear: vi.fn(),
  confirm: vi.fn(),
  restore: vi.fn(),
  hasRestartable: vi.fn(),
  removeTasks: vi.fn(),
  relaunch: vi.fn(),
}))

vi.mock("../../src/tui/component/settings-dialog/actions-core", () => ({
  hasRestartableDaemon: mocks.hasRestartable,
  removeTasksFileForReset: mocks.removeTasks,
}))

vi.mock("@sma1lboy/rove-core/lib/pure/display/restore-terminal.ts", () => ({
  restoreTerminal: mocks.restore,
}))

vi.mock("../../src/tui-react/ui/dialog-confirm", () => ({
  DialogConfirm: { show: mocks.confirm },
}))

vi.mock("@sma1lboy/rove-api/cli/self-relaunch.ts", () => ({
  relaunchSelf: mocks.relaunch,
}))

import { confirmResetState, confirmRestartDaemon } from "../../src/tui-react/component/settings-dialog/actions.ts"

let exitSpy: MockInstance<typeof process.exit>
let stderrSpy: MockInstance<typeof process.stderr.write>

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset()
  mocks.hasRestartable.mockReturnValue(true)
  mocks.clear.mockReturnValue(true)
  exitSpy = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never)
  stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true)
})

afterEach(() => {
  exitSpy.mockRestore()
  stderrSpy.mockRestore()
})

describe("React settings actions", () => {
  it("confirms the canonical Rove paths before resetting state", async () => {
    mocks.confirm.mockResolvedValue(true)
    const renderer = { destroy: vi.fn() }

    await confirmResetState({} as never, { clear: mocks.clear } as never, renderer)

    expect(mocks.confirm).toHaveBeenCalledWith(
      expect.anything(),
      "Reset UI state?",
      expect.stringContaining("~/.config/rove/state.json and ~/.rove/tasks.json"),
      "cancel",
      undefined,
      { danger: true },
    )
    expect(mocks.clear).toHaveBeenCalledTimes(1)
    expect(mocks.removeTasks).toHaveBeenCalledTimes(1)
    expect(mocks.restore).toHaveBeenCalledWith(renderer)
    expect(exitSpy).toHaveBeenCalledWith(0)
  })

  it("leaves state alone when reset is cancelled", async () => {
    mocks.confirm.mockResolvedValue(false)
    await confirmResetState({} as never, { clear: mocks.clear } as never, null)
    expect(mocks.clear).not.toHaveBeenCalled()
    expect(exitSpy).not.toHaveBeenCalled()
  })

  it("a failed settings clear reports the error and stops every later reset step", async () => {
    mocks.confirm.mockResolvedValue(true)
    mocks.clear.mockReturnValue(false)
    await confirmResetState({} as never, { clear: mocks.clear } as never, { destroy: vi.fn() })
    expect(mocks.removeTasks).not.toHaveBeenCalled()
    expect(mocks.restore).not.toHaveBeenCalled()
    expect(stderrSpy).not.toHaveBeenCalled()
    expect(exitSpy).not.toHaveBeenCalled()
    expect(mocks.confirm).toHaveBeenLastCalledWith(
      expect.anything(),
      "UI state was not reset",
      expect.stringContaining("Your settings and sessions have been kept"),
      "cancel",
    )
  })

  it("stops the daemon and relaunches this process after confirmation", async () => {
    mocks.confirm.mockResolvedValue(true)
    const renderer = { destroy: vi.fn() }
    const orchestrator = { restartDaemon: vi.fn().mockResolvedValue(undefined) }

    await confirmRestartDaemon({} as never, orchestrator as never, renderer)

    expect(orchestrator.restartDaemon).toHaveBeenCalledTimes(1)
    expect(mocks.relaunch).toHaveBeenCalledWith({ renderer, notice: expect.any(String) })
    expect(mocks.restore).not.toHaveBeenCalled()
    expect(exitSpy).not.toHaveBeenCalled()
  })

  it("shows why the daemon was not restarted, and stays open", async () => {
    mocks.confirm.mockResolvedValue(true)
    const orchestrator = { restartDaemon: vi.fn().mockRejectedValue(new Error("refused to stop")) }
    await confirmRestartDaemon({} as never, orchestrator as never, { destroy: vi.fn() })
    expect(mocks.confirm).toHaveBeenLastCalledWith(
      expect.anything(),
      "Backend not restarted",
      "refused to stop",
      "cancel",
    )
    expect(mocks.relaunch).not.toHaveBeenCalled()
  })

  it("does nothing at all without a restartable daemon", async () => {
    mocks.hasRestartable.mockReturnValue(false)
    mocks.confirm.mockResolvedValue(true)
    await confirmRestartDaemon({} as never, undefined, { destroy: vi.fn() })
    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(mocks.relaunch).not.toHaveBeenCalled()
  })

  it("leaves the daemon running when the restart is cancelled", async () => {
    mocks.confirm.mockResolvedValue(false)
    const orchestrator = { restartDaemon: vi.fn() }
    await confirmRestartDaemon({} as never, orchestrator as never, { destroy: vi.fn() })
    expect(orchestrator.restartDaemon).not.toHaveBeenCalled()
    expect(mocks.relaunch).not.toHaveBeenCalled()
  })
})
