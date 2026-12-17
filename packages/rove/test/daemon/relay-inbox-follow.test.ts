import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { type Made, box } from "./relay-inbox-box.ts"

type Row = { from: string; icon?: string; text: string; now?: { name: string; icon?: string } }

describe("old messages follow their channel's current name and icon", () => {
  const home = process.env.ROVE_HOME_DIR
  beforeEach(() => {
    process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-inbox-follow-"))
  })
  afterEach(() => {
    process.env.ROVE_HOME_DIR = home
  })

  it("shows the renamed channel on its old messages, keeps the snapshot, and never on a channel made again with that id", async () => {
    const b = await box()
    const made = await b.call<Made>("inbox.tokenAdd", { name: "build_watch_demo", id: "build_watch_demo" })
    expect((await b.send(made.token, made.recipient, "build 41 passed")).status).toBe(202)
    await b.call("inbox.tokenEdit", { id: "build_watch_demo", name: "Builds", icon: "hammer" })

    const thread = async () => (await b.call<{ messages: Row[] }>("inbox.message", { id: "row-1" })).messages
    expect(await thread()).toEqual([
      expect.objectContaining({
        from: "build_watch_demo",
        text: "build 41 passed",
        now: { name: "Builds", icon: "hammer" },
      }),
    ])
    await b.call("inbox.tokenEdit", { id: "build_watch_demo", icon: null })
    expect((await thread())[0]?.now).toEqual({ name: "Builds" })

    const { channels } = await b.call<{ channels: { id: string; createdAt: string; name: string }[] }>(
      "inbox.botRows",
      {},
    )
    expect(channels.map((c) => [c.id, c.name])).toEqual([["build_watch_demo", "Builds"]])

    await b.call("inbox.tokenRevoke", { id: "build_watch_demo" })
    await b.call<Made>("inbox.tokenAdd", { name: "Builds", id: "build_watch_demo", icon: "bell" })
    const [old] = await thread()
    expect(old?.from).toBe("build_watch_demo")
    expect(old?.now).toBeUndefined()
  })

  it("tells a bot's chat which channel generation a message came from", async () => {
    const b = await box()
    const made = await b.call<Made>("inbox.tokenAdd", { name: "repo_events_demo", bot: "scout" })
    const [row] = (await b.status()).tokens
    await b.send(made.token, made.recipient, "PR 88 opened")
    expect(b.sent[0]?.source).toMatchObject({ tokenId: made.id, createdAt: row?.createdAt })
  })
})
