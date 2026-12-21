import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ handlePtyList: vi.fn() }))

import type * as HandlerHelpers from "@sma1lboy/rove-api/cli/api/handlers/handler-helpers.ts"

vi.mock("@sma1lboy/rove-api/cli/api/handlers/handler-helpers.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof HandlerHelpers>()),
  handlePtyList: mocks.handlePtyList,
}))

import { defaultApiRuntime } from "@sma1lboy/rove-api/cli/api/runtime/runtime.ts"

const tasks = [{ id: "parent" }, { id: "kid", ptyAlias: { taskId: "parent", tabId: "tab-3" } }]

beforeEach(() => {
  mocks.handlePtyList.mockReset()
})

describe("defaultApiRuntime.liveTaskIds", () => {
  it("credits an aliased PTY to the child, not to the parent it is keyed under", async () => {
    mocks.handlePtyList.mockResolvedValue({ sessions: [{ key: "parent::tab-3", alive: true }] })
    expect([...((await defaultApiRuntime.liveTaskIds(tasks)) ?? [])]).toEqual(["kid"])
  })

  it("still credits the parent for its own tabs, and ignores dead sessions", async () => {
    mocks.handlePtyList.mockResolvedValue({
      sessions: [
        { key: "parent::tab-1", alive: true },
        { key: "parent::tab-3", alive: false },
      ],
    })
    expect([...((await defaultApiRuntime.liveTaskIds(tasks)) ?? [])]).toEqual(["parent"])
  })

  it("is null, not empty, when the pty host cannot be asked", async () => {
    mocks.handlePtyList.mockResolvedValue({ sessions: null })
    await expect(defaultApiRuntime.liveTaskIds(tasks)).resolves.toBeNull()
  })
})
