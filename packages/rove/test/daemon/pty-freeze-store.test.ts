import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  FREEZE_RESTORE_MAX_BYTES,
  FREEZE_TTL_MS,
  type FreezeableSession,
  clearFrozenSessions,
  fileFreezeSink,
  freezeSession,
  loadFrozenSessions,
  thawRing,
  thawSession,
} from "@sma1lboy/rove-daemon/daemon/pty/pty-freeze-store.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rove-pty-freeze-"))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function fakeSession(over: Partial<FreezeableSession> = {}): FreezeableSession {
  return {
    key: "t1::tab-1",
    cwd: "/wt/t1",
    command: ["/bin/zsh", "-ilc", "claude --session-id abc"],
    cols: 120,
    rows: 40,
    title: "claude",
    totalBytes: 11,
    exit: null,
    chunks: [Buffer.from("hello "), Buffer.from("world")],
    bytes: 11,
    ...over,
  }
}

describe("pty freeze store", () => {
  it("round-trips a session: metadata + scrollback + offsets survive", () => {
    const sink = fileFreezeSink(dir)
    sink.save(freezeSession(fakeSession()))
    const [record] = loadFrozenSessions(dir)
    expect(record).toMatchObject({
      v: 1,
      key: "t1::tab-1",
      cwd: "/wt/t1",
      command: ["/bin/zsh", "-ilc", "claude --session-id abc"],
      cols: 120,
      rows: 40,
      title: "claude",
      totalBytes: 11,
      exit: null,
    })
    expect(Buffer.from(record.ringB64, "base64").toString("utf8")).toBe("hello world")

    const thawed = thawSession(record, 512 * 1024)
    expect(thawed).toMatchObject({ key: "t1::tab-1", alive: false, restored: true, bytes: 11, totalBytes: 11 })
    expect(Buffer.concat(thawed?.chunks ?? []).toString("utf8")).toBe("hello world")
  })

  it("a corrupt or foreign-version file reads as absent and never blocks the rest", () => {
    const sink = fileFreezeSink(dir)
    sink.save(freezeSession(fakeSession({ key: "good::tab-1" })))
    writeFileSync(join(dir, "broken.json"), "{not json", "utf8")
    writeFileSync(
      join(dir, "future.json"),
      JSON.stringify({ ...freezeSession(fakeSession({ key: "x::tab-1" })), v: 99 }),
      "utf8",
    )
    writeFileSync(join(dir, "internal.json"), JSON.stringify(freezeSession(fakeSession({ key: "::spare" }))), "utf8")
    expect(loadFrozenSessions(dir).map((r) => r.key)).toEqual(["good::tab-1"])
  })

  it("drop removes exactly one session; clear wipes the store (rove reset)", () => {
    const sink = fileFreezeSink(dir)
    sink.save(freezeSession(fakeSession({ key: "t1::tab-1" })))
    sink.save(freezeSession(fakeSession({ key: "t2::tab-1" })))
    sink.drop("t1::tab-1")
    expect(loadFrozenSessions(dir).map((r) => r.key)).toEqual(["t2::tab-1"])
    clearFrozenSessions(dir)
    expect(loadFrozenSessions(dir)).toEqual([])
    clearFrozenSessions(dir)
    sink.drop("never-existed")
  })

  it("a background save about to land never outlives a drop or replaces a later save", async () => {
    const sink = fileFreezeSink(dir)
    const staged = () => readdirSync(dir).some((name) => name.endsWith(".tmp"))
    const tick = () => new Promise((done) => setImmediate(done))
    const late: string[] = []
    for (let round = 0; round < 400; round++) {
      const key = `t${round}::tab-1`
      const dropped = round % 2 === 0
      sink.saveAsync?.(freezeSession(fakeSession({ key, title: "older" })))
      while (!staged() && loadFrozenSessions(dir).length === 0) await tick()
      for (let wait = round % 5; wait > 0; wait--) await tick()
      if (dropped) sink.drop(key)
      else sink.save(freezeSession(fakeSession({ key, title: "newer" })))
      for (let wait = 0; wait < 5 || staged(); wait++) await tick()
      if (loadFrozenSessions(dir)[0]?.title !== (dropped ? undefined : "newer")) late.push(key)
      sink.drop(key)
    }
    expect(late).toEqual([])
  })

  it("thawRing trims an oversized ring to the cap's TAIL (the reattach repaint)", () => {
    const big = Buffer.alloc(1024, 0x61)
    const record = freezeSession(fakeSession({ chunks: [big], bytes: 1024, totalBytes: 2048 }))
    const ring = thawRing(record, 256)
    expect(ring?.bytes).toBe(256)
    const thawed = thawSession(record, 256)
    expect(thawed?.totalBytes).toBe(2048)
  })
})

describe("existing-permission remediation", () => {
  function modeOf(path: string): string {
    return (statSync(path).mode & 0o777).toString(8)
  }

  it("tightens a pre-existing 0755 directory and its 0644 records", () => {
    const legacy = join(dir, "legacy")
    mkdirSync(legacy, { mode: 0o755 })
    chmodSync(legacy, 0o755)
    const record = join(legacy, "t1%3A%3Atab-1.json")
    writeFileSync(record, JSON.stringify(freezeSession(fakeSession())), { encoding: "utf8", mode: 0o644 })
    chmodSync(record, 0o644)

    expect(modeOf(legacy)).toBe("755")
    expect(modeOf(record)).toBe("644")

    fileFreezeSink(legacy)

    expect(modeOf(legacy)).toBe("700")
    expect(modeOf(record)).toBe("600")
  })

  it("tightens every pre-existing record, not just the one that gets re-frozen", () => {
    const legacy = join(dir, "many")
    mkdirSync(legacy, { mode: 0o755 })
    const names = ["a%3A%3Atab-1.json", "b%3A%3Atab-1.json", "c%3A%3Atab-1.json"]
    for (const name of names) {
      writeFileSync(join(legacy, name), JSON.stringify(freezeSession(fakeSession())), "utf8")
      chmodSync(join(legacy, name), 0o644)
    }

    fileFreezeSink(legacy).save(freezeSession(fakeSession({ key: "a::tab-1" })))

    expect(names.map((name) => modeOf(join(legacy, name)))).toEqual(["600", "600", "600"])
  })
})

describe("pruning stale + over-budget records", () => {
  const DAY = 24 * 60 * 60 * 1000

  function writeRecord(key: string, updatedAt: string, ringBytes = 0): void {
    const chunks = ringBytes > 0 ? [Buffer.alloc(ringBytes, 0x61)] : undefined
    fileFreezeSink(dir).save({ ...freezeSession(fakeSession({ key, ...(chunks ? { chunks } : {}) })), updatedAt })
    const at = Date.parse(updatedAt) / 1000
    utimesSync(join(dir, `${encodeURIComponent(key)}.json`), at, at)
  }

  const HALF_BUDGET_RING = Math.ceil(((FREEZE_RESTORE_MAX_BYTES / 2 + 2 * 1024 * 1024) * 3) / 4)

  it("deletes records past the TTL instead of thawing them", () => {
    const now = Date.parse("2026-08-30T00:00:00.000Z")
    writeRecord("fresh::tab-1", new Date(now - DAY).toISOString())
    writeRecord("orphan::tab-1", new Date(now - 30 * DAY).toISOString())

    const loaded = loadFrozenSessions(dir, now)

    expect(loaded.map((r) => r.key)).toEqual(["fresh::tab-1"])
    expect(readdirSync(dir).filter((n) => n.endsWith(".json"))).toHaveLength(1)
  })

  it("restores newest-first up to the byte budget and LEAVES the rest on disk", () => {
    const now = Date.parse("2026-08-30T00:00:00.000Z")
    writeRecord("newer::tab-1", new Date(now - 60_000).toISOString(), HALF_BUDGET_RING)
    writeRecord("older::tab-1", new Date(now - 120_000).toISOString(), HALF_BUDGET_RING)

    const loaded = loadFrozenSessions(dir, now)

    expect(loaded.map((r) => r.key)).toEqual(["newer::tab-1"])
    expect(readdirSync(dir).filter((n) => n.endsWith(".json"))).toHaveLength(2)
  })

  it("still restores a lone record larger than the whole budget", () => {
    const now = Date.parse("2026-08-30T00:00:00.000Z")
    writeRecord("huge::tab-1", new Date(now - 60_000).toISOString(), FREEZE_RESTORE_MAX_BYTES)

    expect(loadFrozenSessions(dir, now).map((r) => r.key)).toEqual(["huge::tab-1"])
  })

  it("expires a record the budget never reads, so the TTL still bounds the directory", () => {
    const now = Date.parse("2026-08-30T00:00:00.000Z")
    writeRecord("newer::tab-1", new Date(now - 60_000).toISOString(), HALF_BUDGET_RING)
    writeRecord("ancient::tab-1", new Date(now - 30 * DAY).toISOString(), HALF_BUDGET_RING)

    const loaded = loadFrozenSessions(dir, now)

    expect(loaded.map((r) => r.key)).toEqual(["newer::tab-1"])
    expect(readdirSync(dir).filter((n) => n.endsWith(".json"))).toEqual(["newer%3A%3Atab-1.json"])
  })

  it("keeps a record right at the TTL edge", () => {
    const now = Date.parse("2026-08-30T00:00:00.000Z")
    writeRecord("edge::tab-1", new Date(now - FREEZE_TTL_MS).toISOString())
    expect(loadFrozenSessions(dir, now).map((r) => r.key)).toEqual(["edge::tab-1"])
  })
})
