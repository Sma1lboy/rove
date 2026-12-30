import { beforeEach, describe, expect, it, vi } from "vitest"

const spies = vi.hoisted(() => ({
  enforceResetGate: vi.fn(),
  installHooks: vi.fn(async () => [] as string[]),
  connectDaemon: vi.fn(async () => ({})),
  joinDaemon: vi.fn(async () => {}),
  startSkillStatus: vi.fn(),
  publishTitle: vi.fn(),
  startWorkspaceHost: vi.fn(async (_opts?: { afterFirstFrame?: () => void }) => {}),
  takeWhatsNew: vi.fn(() => null as string | null),
  takeWelcome: vi.fn(() => null as { shell: string | null } | null),
}))

vi.mock("@sma1lboy/rove-api/cli/hook-cmd.ts", () => ({ ensureGlobalRoveHooks: spies.installHooks }))
vi.mock("@sma1lboy/rove-daemon/client/daemon-process.ts", () => ({ connectOrStartDaemon: spies.connectDaemon }))
vi.mock("../../src/cli/daemon/front-end.ts", () => ({ joinDaemon: spies.joinDaemon, tellWindows: vi.fn() }))
vi.mock("../../src/tui-react/workspace/skill-status.ts", () => ({ startSkillStatus: spies.startSkillStatus }))
vi.mock("../../src/cli/reset-gate.ts", async (importActual) => ({
  ...(await importActual<typeof import("../../src/cli/reset-gate.ts")>()),
  enforceResetGate: spies.enforceResetGate,
}))
vi.mock("../../src/cli/onboarding/whats-new.ts", () => ({ takeWhatsNew: spies.takeWhatsNew }))
vi.mock("../../src/cli/onboarding/welcome.ts", () => ({ takeWelcome: spies.takeWelcome }))
vi.mock("../../src/tui/lib/outer-terminal-title.ts", () => ({ publishRoveTerminalTitle: spies.publishTitle }))
vi.mock("../../src/tui-react/workspace/start-workspace", () => ({ startWorkspaceHost: spies.startWorkspaceHost }))

import { startTui } from "../../src/tui/index"

beforeEach(() => {
  vi.clearAllMocks()
})

describe("startTui", () => {
  it("installs engine hooks only once the Workspace Host has drawn its first frame", async () => {
    const order: string[] = []
    spies.installHooks.mockImplementationOnce(async () => {
      order.push("hooks")
      return []
    })
    spies.startWorkspaceHost.mockImplementationOnce(async (opts) => {
      order.push("host")
      opts?.afterFirstFrame?.()
    })

    await startTui()
    await vi.waitFor(() => expect(spies.installHooks).toHaveBeenCalledOnce())

    expect(order).toEqual(["host", "hooks"])
    await vi.waitFor(() => expect(spies.connectDaemon).toHaveBeenCalledOnce())
  })

  it("reads the What's New stamp before the reset gate and hands it to the host", async () => {
    const order: string[] = []
    spies.takeWhatsNew.mockImplementationOnce(() => {
      order.push("whats-new")
      return "0.9.100"
    })
    spies.enforceResetGate.mockImplementationOnce(() => {
      order.push("reset-gate")
    })

    await startTui()

    expect(order).toEqual(["whats-new", "reset-gate"])
    expect(spies.startWorkspaceHost).toHaveBeenCalledWith(
      expect.objectContaining({ whatsNewFrom: "0.9.100", welcome: null }),
    )
  })

  it("reads the welcome gate before the reset gate and hands it to the host", async () => {
    const order: string[] = []
    spies.takeWelcome.mockImplementationOnce(() => {
      order.push("welcome")
      return { shell: "zsh" }
    })
    spies.enforceResetGate.mockImplementationOnce(() => {
      order.push("reset-gate")
    })

    await startTui()

    expect(order).toEqual(["welcome", "reset-gate"])
    expect(spies.startWorkspaceHost).toHaveBeenCalledWith(
      expect.objectContaining({ whatsNewFrom: null, welcome: { shell: "zsh" } }),
    )
  })
})
