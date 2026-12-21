import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import {
  defaultInboxMessagesPath,
  defaultInboxPath,
  newInboxAddress,
  tokenHash,
} from "@sma1lboy/rove-daemon/daemon/stores/inbox/relay-inbox.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { type Made, box } from "./relay-inbox-box.ts"

type Row = { id: string; name: string; createdAt: string; taskId: string | null }
const rows = async (b: Awaited<ReturnType<typeof box>>) => (await b.status()).tokens as unknown as Row[]

async function legacy(names: string[], messages: { id: string; from: string }[], ids?: string[]) {
  const address = await newInboxAddress("https://relay.example")
  const tokens = names.map((name, i) => ({
    id: ids?.[i] ?? `old-${i}`,
    name,
    hash: tokenHash(`rvi_secret_${i}`),
    rate: 100,
    burst: 10,
    createdAt: `2026-11-0${i + 1}T00:00:00.000Z`,
    issuedAt: `2026-11-0${i + 1}T00:00:00.000Z`,
    bucket: { tokens: 10, at: 0 },
    day: { date: "", count: 0 },
    hours: {},
    recent: [],
  }))
  mkdirSync(dirname(defaultInboxPath()), { recursive: true })
  writeFileSync(defaultInboxPath(), JSON.stringify({ version: 1, address, tokens, nonces: {} }))
  const at = "2026-11-20T00:00:00.000Z"
  writeFileSync(defaultInboxMessagesPath(), JSON.stringify(messages.map((m) => ({ ...m, at, text: "old" }))))
  return { recipient: address.recipient, secret: (i: number) => `rvi_secret_${i}` }
}

describe("renaming an inbox channel", () => {
  const home = process.env.ROVE_HOME_DIR
  beforeEach(() => {
    process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-inbox-rename-"))
  })
  afterEach(() => {
    process.env.ROVE_HOME_DIR = home
  })

  it("changes only the name: the old token still sends into the same row, found by the new name", async () => {
    const b = await box()
    const made = await b.call<Made>("inbox.tokenAdd", { name: "build_watch_night" })
    expect((await b.send(made.token, made.recipient)).status).toBe(202)
    const [before] = await rows(b)
    const renamed = await b.call("inbox.tokenEdit", {
      id: made.id,
      name: "夜间构建 看板",
      expect: { createdAt: before!.createdAt, name: before!.name },
    })
    expect(renamed).toEqual({ id: made.id, name: "夜间构建 看板", icon: null })
    expect((await b.send(made.token, made.recipient)).status).toBe(202)
    const [after] = await rows(b)
    expect(after).toMatchObject({ id: made.id, createdAt: before!.createdAt, taskId: before!.taskId })
    expect(b.opened).toHaveLength(1)
    await b.call("inbox.tokenBind", { id: "夜间构建 看板", bot: "scout" })
    await expect(b.call("inbox.tokenBind", { id: "build_watch_night", bot: null })).rejects.toMatchObject({
      name: "TOKEN_NOT_FOUND",
    })
  })

  it("a page that saw an older name or a channel made again does not overwrite, and names never collide", async () => {
    const b = await box()
    const made = await b.call<Made>("inbox.tokenAdd", { name: "Feed", id: "feed" })
    const other = await b.call<Made>("inbox.tokenAdd", { name: "Other" })
    const [seen] = await rows(b)
    const view = { createdAt: seen!.createdAt, name: "Feed" }
    await b.call("inbox.tokenEdit", { id: made.id, name: "Feed A", expect: view })
    await expect(b.call("inbox.tokenEdit", { id: made.id, name: "Feed B", expect: view })).rejects.toMatchObject({
      name: "STALE",
    })
    await b.call("inbox.tokenRevoke", { id: made.id })
    await b.call<Made>("inbox.tokenAdd", { name: "Feed A", id: "feed" })
    await expect(
      b.call("inbox.tokenEdit", { id: "feed", name: "Feed C", expect: { ...view, name: "Feed A" } }),
    ).rejects.toMatchObject({ name: "STALE" })
    for (const name of ["Feed A", "feed"])
      await expect(b.call("inbox.tokenEdit", { id: other.id, name })).rejects.toMatchObject({ name: "NAME_TAKEN" })
    await expect(b.call("inbox.tokenAdd", { name: "Other" })).rejects.toMatchObject({ name: "NAME_TAKEN" })
    await expect(b.call("inbox.tokenEdit", { id: other.id, name: " " })).rejects.toMatchObject({ name: "BAD_NAME" })
    expect((await rows(b)).map((r) => r.name)).toEqual(["Other", "Feed A"])
  })

  it("an old message two same-named channels could own stays nobody's when one is renamed or revoked", async () => {
    for (const leave of ["inbox.tokenEdit", "inbox.tokenRevoke"]) {
      process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-inbox-rename-"))
      const old = await legacy(["通知", "通知"], [{ id: "legacy-row", from: "通知" }])
      const b = await box()
      expect((await rows(b)).map((r) => r.taskId)).toEqual([null, null])
      await expect(b.call("inbox.tokenEdit", { id: "通知", name: "x" })).rejects.toMatchObject({ name: "AMBIGUOUS" })
      await b.call(leave, { id: "old-0", name: "通知 A" })
      expect((await rows(b)).find((r) => r.id === "old-1")?.taskId).toBeNull()
      expect((await b.send(old.secret(1), old.recipient)).status).toBe(202)
      expect(b.opened).toHaveLength(1)
      await b.call("inbox.tokenBind", { id: "old-1", bot: "scout" })
      expect((await b.call<{ rows: string[] }>("inbox.botRows", {})).rows).toEqual(["row-1"])
    }
  })

  it("an old message only one channel could own follows it through a rename, not a new channel with the old name", async () => {
    const old = await legacy(["relay_night"], [{ id: "legacy-row", from: "relay_night" }])
    const b = await box()
    expect((await rows(b))[0]?.taskId).toBe("legacy-row")
    await b.call("inbox.tokenEdit", { id: "old-0", name: "relay_night 2" })
    await b.call<Made>("inbox.tokenAdd", { name: "relay_night" })
    const now = await rows(b)
    expect(now.map((r) => [r.name, r.taskId])).toEqual([
      ["relay_night 2", "legacy-row"],
      ["relay_night", null],
    ])
    expect((await b.send(old.secret(0), old.recipient)).status).toBe(202)
    expect(b.opened).toEqual([])
  })
  it("an old channel whose name is its id keeps its token, its id and its row after a rename", async () => {
    const old = await legacy(
      ["build_watch_night"],
      [{ id: "legacy-row", from: "build_watch_night" }],
      ["build_watch_night"],
    )
    const b = await box()
    await b.call("inbox.tokenEdit", {
      id: "build_watch_night",
      name: "夜间构建 看板",
      expect: { createdAt: "2026-11-01T00:00:00.000Z", name: "build_watch_night" },
    })
    expect((await b.send(old.secret(0), old.recipient)).status).toBe(202)
    expect(b.opened).toEqual([])
    expect((await rows(b)).map((r) => [r.id, r.name, r.taskId])).toEqual([
      ["build_watch_night", "夜间构建 看板", "legacy-row"],
    ])
    await b.call("inbox.tokenBind", { id: "夜间构建 看板", bot: "scout" })
    const unbound = await b.call<{ changed: { id: string }[] }>("inbox.tokenBind", {
      id: "build_watch_night",
      bot: null,
    })
    expect(unbound.changed.map((t) => t.id)).toEqual(["build_watch_night"])
  })

  it("a rename that cannot be written leaves the old name in place", async () => {
    const b = await box()
    const made = await b.call<Made>("inbox.tokenAdd", { name: "build_watch_night" })
    chmodSync(dirname(defaultInboxPath()), 0o500)
    try {
      await expect(b.call("inbox.tokenEdit", { id: made.id, name: "夜间构建" })).rejects.toThrow()
    } finally {
      chmodSync(dirname(defaultInboxPath()), 0o700)
    }
    expect((await rows(b)).map((r) => r.name)).toEqual(["build_watch_night"])
  })
  it("an icon is picked, changed on its own, reset to the default, and each message keeps the one it came with", async () => {
    const b = await box()
    const made = await b.call<Made>("inbox.tokenAdd", { name: "build_watch_night", icon: "hammer" })
    const notify = await b.call<Made>("inbox.tokenAdd", { name: "price_feed_demo", icon: "chart" })
    await expect(b.call("inbox.tokenAdd", { name: "x", icon: "https://evil" })).rejects.toMatchObject({
      name: "BAD_ICON",
    })
    await b.call("inbox.tokenBind", { id: made.id, bot: "scout" })
    expect((await b.send(made.token, made.recipient)).status).toBe(202)
    expect((await b.send(notify.token, notify.recipient)).status).toBe(202)
    expect(await b.call("inbox.tokenEdit", { id: made.id, icon: "bell" })).toEqual({
      id: made.id,
      name: "build_watch_night",
      icon: "bell",
    })
    expect((await b.send(made.token, made.recipient)).status).toBe(202)
    expect(await b.call("inbox.tokenEdit", { id: made.id, icon: null })).toMatchObject({ icon: null })
    expect((await b.send(made.token, made.recipient)).status).toBe(202)
    expect(b.sent.map((s) => (s.source as { icon?: string }).icon ?? "inbox")).toEqual(["hammer", "bell", "inbox"])
    const kept = JSON.parse(readFileSync(defaultInboxMessagesPath(), "utf8")) as { from: string; icon?: string }[]
    expect(kept.map((m) => [m.from, m.icon])).toEqual([["price_feed_demo", "chart"]])
    const rows = (await b.status()).tokens as unknown as { id: string; icon: string | null; renamed?: boolean }[]
    expect(rows.map((r) => [r.id, r.icon])).toEqual([
      [made.id, null],
      [notify.id, "chart"],
    ])
    await expect(b.call("inbox.tokenEdit", { id: made.id })).rejects.toMatchObject({ name: "BAD_ARGS" })
    await expect(b.call("inbox.tokenEdit", { id: made.id, icon: "skull" })).rejects.toMatchObject({ name: "BAD_ICON" })
  })
  it("two windows editing the icon: whichever saves second is refused and nothing is written", async () => {
    const b = await box()
    const made = await b.call<Made & { createdAt?: string }>("inbox.tokenAdd", { name: "build_watch_night" })
    const [row] = await rows(b)
    const seen = { createdAt: row!.createdAt, name: "build_watch_night", icon: null }
    expect(await b.call("inbox.tokenEdit", { id: made.id, icon: "chart", expect: seen })).toMatchObject({
      icon: "chart",
    })
    await expect(b.call("inbox.tokenEdit", { id: made.id, icon: "bell", expect: seen })).rejects.toMatchObject({
      name: "STALE",
    })
    await expect(b.call("inbox.tokenEdit", { id: made.id, name: "夜间构建", expect: seen })).rejects.toMatchObject({
      name: "STALE",
    })
    const now = (await b.status()).tokens as unknown as { name: string; icon: string | null }[]
    expect(now.map((r) => [r.name, r.icon])).toEqual([["build_watch_night", "chart"]])
    const reset = { ...seen, icon: "chart" }
    expect(await b.call("inbox.tokenEdit", { id: made.id, icon: null, expect: reset })).toMatchObject({ icon: null })
    for (const same of [null, "inbox"])
      expect(
        await b.call("inbox.tokenEdit", {
          id: made.id,
          name: `n-${same}`,
          expect: { ...seen, name: (await rows(b))[0]!.name, icon: same },
        }),
      ).toMatchObject({ name: `n-${same}` })
  })
})
