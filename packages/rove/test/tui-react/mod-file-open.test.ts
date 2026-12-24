import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  findFileHandler: vi.fn(),
  roveCliInvocation: vi.fn(() => ["rove"]),
  spawnDetached: vi.fn(() => true),
}))

vi.mock("@sma1lboy/rove-daemon/mods/settings-env.ts", () => ({
  findFileHandler: mocks.findFileHandler,
}))

vi.mock("@sma1lboy/rove-core/lib/node/process/invocation.ts", () => ({
  roveCliInvocation: mocks.roveCliInvocation,
}))

vi.mock("@sma1lboy/rove-core/lib/node/process/spawn-detached.ts", () => ({
  spawnDetached: mocks.spawnDetached,
}))

const { tryModFileOpen } = await import("../../src/tui-react/workspace/actions/mod-file-open.ts")

beforeEach(() => {
  vi.clearAllMocks()
  mocks.roveCliInvocation.mockReturnValue(["rove"])
})

describe("tryModFileOpen", () => {
  test("returns false when the registry throws", () => {
    mocks.findFileHandler.mockImplementation(() => {
      throw new Error("bad registry")
    })
    expect(tryModFileOpen("/wt/video.mp4")).toBe(false)
    expect(mocks.spawnDetached).not.toHaveBeenCalled()
  })

  test("returns false when no handler claims the file", () => {
    mocks.findFileHandler.mockReturnValue(null)
    expect(tryModFileOpen("/wt/plain.txt")).toBe(false)
    expect(mocks.spawnDetached).not.toHaveBeenCalled()
  })

  test("spawns the handler action and returns spawnDetached's result", () => {
    mocks.findFileHandler.mockReturnValue({ qualifiedAction: "examples.video:open" })
    mocks.spawnDetached.mockReturnValue(true)

    expect(tryModFileOpen("/wt/video.mp4")).toBe(true)
    expect(mocks.spawnDetached).toHaveBeenCalledWith(
      "rove",
      ["mod", "action", "invoke", "examples.video:open", "/wt/video.mp4"],
      { onError: expect.any(Function) },
    )
  })

  test("propagates a spawn failure", () => {
    mocks.findFileHandler.mockReturnValue({ qualifiedAction: "examples.video:open" })
    mocks.spawnDetached.mockReturnValue(false)

    expect(tryModFileOpen("/wt/video.mp4")).toBe(false)
  })
})
