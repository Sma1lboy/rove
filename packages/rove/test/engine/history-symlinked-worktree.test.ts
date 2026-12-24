import { join } from "node:path"
import { protocolEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { afterEach, describe, expect, it, vi } from "vitest"
import { SAID, SAID_AT, linkedWorktree, recordConversation } from "./history-fixtures.ts"

const ID = "aaaaaaaa-1111-2222-3333-444444444444"
const VENDORS = ["codex", "copilot", "kimi", "antigravity", "cursor", "bob"] as const

afterEach(() => vi.unstubAllEnvs())

describe.each(VENDORS)("%s conversations of a workspace reached through a symlink", (vendor) => {
  const history = protocolEntry(vendor).history

  it("are found when the engine recorded the real folder", async () => {
    const { home, real, link } = linkedWorktree()
    recordConversation[vendor](home, real, ID)
    expect(await history.listSessionIdsForWorktree(link)).toEqual([ID])
    expect(await history.latestTranscriptMtimeForWorktree(link)).toBeGreaterThan(0)
    expect(await history.listSessionIdsForWorktree(home)).toEqual([])
  })

  it("are found when the engine recorded the link", async () => {
    const { home, link } = linkedWorktree()
    recordConversation[vendor](home, link, ID)
    expect(await history.listSessionIdsForWorktree(link)).toEqual([ID])
  })

  it("are still found by the recorded path after the folder is gone", async () => {
    const { home, real } = linkedWorktree()
    const gone = join(real, "gone")
    recordConversation[vendor](home, gone, ID)
    expect(await history.listSessionIdsForWorktree(gone)).toEqual([ID])
    expect(await history.listSessionIdsForWorktree(join(real, "never"))).toEqual([])
  })
})

it.each(["codex", "antigravity"] as const)(
  "%s matches a session's own conversation through a symlink",
  async (vendor) => {
    const { home, real, link } = linkedWorktree()
    recordConversation[vendor](home, real, ID)
    const match = protocolEntry(vendor).history.matchSession
    expect(await match?.(link, { prompt: SAID, createdAt: SAID_AT })).toBe(ID)
    expect(await match?.(home, { prompt: SAID, createdAt: SAID_AT })).toBeNull()
  },
)

it("the comparison access checks use still tells a link from its target", () => {
  const { real, link } = linkedWorktree()
  expect(samePath(link, real)).toBe(false)
})
