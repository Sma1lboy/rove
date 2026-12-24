import {
  AlertWatch,
  type AskingEpisode,
  type TaskAlert,
  farSessions,
} from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import { expect, it } from "vitest"

function watcher(far?: (away: boolean) => ReturnType<typeof farSessions>) {
  const watch = new AlertWatch(0)
  const calls: string[] = []
  const next = (state: string, at: number, episodes: AskingEpisode[] = [], away = false) =>
    watch.next(
      new Map([["t", state]]),
      episodes,
      (alert: TaskAlert) => calls.push(alert.kind),
      far?.(away),
      () => at,
    )
  return { next, calls }
}

it("a daemon restart that brings an old question back does not call again, a new one does", () => {
  const { next, calls } = watcher()
  next("running", 1)
  next("permission_needed", 10, [{ taskId: "t", tabId: "tab-1", state: "permission_needed", at: 16 }])
  next("", 0)
  next("permission_needed", 16)
  expect(calls).toEqual(["needs_input"])
  next("", 0)
  next("permission_needed", 30)
  expect(calls).toEqual(["needs_input", "needs_input"])
})

it("a page opened during the restart does not call for a question the Inbox already listed", () => {
  const { next, calls } = watcher()
  next("", 0, [{ taskId: "t", tabId: "tab-1", state: "permission_needed", at: 16 }])
  next("permission_needed", 16)
  expect(calls).toEqual([])
  next("running", 20)
  next("permission_needed", 30)
  expect(calls).toEqual(["needs_input"])
})

it("going back to an older question after more work still calls", () => {
  const { next, calls } = watcher()
  next("running", 1)
  next("permission_needed", 10)
  next("running", 11)
  next("permission_needed", 10)
  expect(calls).toEqual(["needs_input", "needs_input"])
})

it("a session on another computer keeps both rules: its first look, its lost link and its daemon's restart are silent", () => {
  const { next, calls } = watcher((away) => farSessions([{ id: "t", machine: { id: "deck", stale: away } }]))
  next("", 0, [], true)
  next("permission_needed", 10)
  next("", 0, [], true)
  next("permission_needed", 10)
  next("", 0)
  next("permission_needed", 10)
  expect(calls).toEqual([])
  next("running", 20)
  next("permission_needed", 30)
  expect(calls).toEqual(["needs_input"])
})
