import { expect, test } from "bun:test"
import { channelNow } from "../src/inbox/channel-now.ts"

const now = [{ id: "build_watch_demo", createdAt: "2026-12-16T10:00:00.000Z", name: "Builds", icon: "hammer" }]

test("a chat badge takes the channel's current name only from the same generation of that channel", () => {
  expect(channelNow(now, { id: "build_watch_demo", createdAt: "2026-12-16T10:00:00.000Z" })?.name).toBe("Builds")
  expect(channelNow(now, { id: "build_watch_demo", createdAt: "2026-12-01T09:00:00.000Z" })).toBeNull()
  expect(channelNow(now, { id: "build_watch_demo" }, "2026-12-16T11:00:00.000Z")?.name).toBe("Builds")
  expect(channelNow(now, { id: "build_watch_demo" }, "2026-12-16T09:59:59.000Z")).toBeNull()
  expect(channelNow(now, { id: "build_watch_demo" })).toBeNull()
  expect(channelNow(now, { id: "repo_events_demo", createdAt: "2026-12-16T10:00:00.000Z" })).toBeNull()
})
