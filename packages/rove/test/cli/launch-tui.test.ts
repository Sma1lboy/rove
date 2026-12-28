import { afterEach, beforeEach, expect, it, vi } from "vitest"
const mocks = vi.hoisted(() => ({ start: vi.fn(), apply: vi.fn() }))
vi.mock("../../src/tui/index.tsx", () => ({ startTui: mocks.start }))
vi.mock("../../src/cli/onboarding/onboarding.ts", () => ({ runPendingWelcomeInstalls: mocks.apply }))
import { launchTui } from "../../src/cli/onboarding/launch-tui.ts"

const atQuit = () => process.listeners("exit").filter((listener) => listener === mocks.apply)
beforeEach(() => vi.clearAllMocks())
afterEach(() => process.removeListener("exit", mocks.apply))

it("applies a queued welcome install when Rove quits, and a leftover one before the TUI takes the screen", async () => {
  const order: string[] = []
  mocks.start.mockImplementation(async () => {
    order.push("tui mounted")
  })
  mocks.apply.mockImplementation(() => order.push("install"))
  await launchTui()
  expect(order).toEqual(["install", "tui mounted"])
  for (const quit of atQuit()) quit(0)
  expect(order).toEqual(["install", "tui mounted", "install"])
})

it("leaves nothing to run at quit if the TUI fails to start", async () => {
  mocks.start.mockRejectedValue(new Error("renderer failed"))
  await expect(launchTui()).rejects.toThrow("renderer failed")
  expect(atQuit()).toEqual([])
})
