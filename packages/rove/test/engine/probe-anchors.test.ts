
import { foregroundEngine } from "@sma1lboy/rove-core/engine/session/foreground.ts"
import { enginePresence } from "@sma1lboy/rove-core/engine/session/session-engine-presence.ts"
import { describe, expect, it } from "vitest"
import type { TaskPtyLike } from "../../src/tui/panes/terminal/pty-types"
import { createLiveEngines } from "../../src/tui/workspace/live-engine"

const TREE = "100 1 -zsh\n101 100 claude --resume abc\n200 1 -zsh\n"

function recording(): { snapshot: (anchors?: readonly number[]) => Promise<string>; seen: number[][] } {
  const seen: number[][] = []
  return {
    snapshot: async (anchors) => {
      seen.push([...(anchors ?? [])])
      return TREE
    },
    seen,
  }
}

describe("walk anchors reach the snapshot", () => {
  it("enginePresence anchors on the session pid it is asked about", async () => {
    const rec = recording()
    expect(await enginePresence(100, undefined, rec.snapshot)).toEqual({ kind: "engine", vendor: "claude" })
    expect(await enginePresence(200, undefined, rec.snapshot)).toEqual({ kind: "none" })
    expect(rec.seen).toEqual([[100], [200]])
  })

  it("foregroundEngine anchors on the shell it walks", async () => {
    const rec = recording()
    expect(await foregroundEngine(100, rec.snapshot)).toMatchObject({ vendor: "claude" })
    expect(rec.seen).toEqual([[100]])
  })

  it("the live-engine store anchors on every pid in one pass", async () => {
    const rec = recording()
    const pty = (shellPid: number): TaskPtyLike => ({ shellPid }) as unknown as TaskPtyLike
    const store = createLiveEngines({
      entries: () => [
        ["a", pty(100)],
        ["b", pty(200)],
      ],
      snapshot: rec.snapshot,
    })
    await store.probe()
    expect(store.get("a")).toBe("claude")
    expect(rec.seen).toHaveLength(1)
    expect([...rec.seen[0]].sort((x, y) => x - y)).toEqual([100, 200])
    store.dispose()
  })
})
