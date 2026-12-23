import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  LockfileError,
  acquire,
  acquireSync,
  isProcessAlive,
  release,
} from "@sma1lboy/rove-core/orchestrator/index/lockfile.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const beforeUnlink = vi.hoisted(() => ({ run: undefined as ((path: string) => void) | undefined }))

vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>()
  return {
    ...fs,
    unlinkSync: (path: string) => {
      beforeUnlink.run?.(path)
      fs.unlinkSync(path)
    },
  }
})

describe("isProcessAlive", () => {
  it("returns true for the current process", () => {
    expect(isProcessAlive(process.pid)).toBe(true)
  })

  it("rejects non-positive / non-integer pids without throwing", () => {
    expect(isProcessAlive(0)).toBe(false)
    expect(isProcessAlive(-1)).toBe(false)
    expect(isProcessAlive(Number.NaN)).toBe(false)
    expect(isProcessAlive(1.5)).toBe(false)
  })

  it.each([
    ["ESRCH", false],
    ["EPERM", true],
    ["EINVAL", true],
    [undefined, true],
  ] as const)("treats a %s kill probe as alive=%s", (code, alive) => {
    const killSpy = vi.spyOn(process, "kill").mockImplementation(() => {
      throw Object.assign(new Error(String(code)), code === undefined ? {} : { code })
    })
    try {
      expect(isProcessAlive(4242)).toBe(alive)
    } finally {
      killSpy.mockRestore()
    }
  })
})

describe("acquire / release", () => {
  let dir: string
  let lock: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "rove-lock-"))
    lock = join(dir, "index.lock")
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("creates a lockfile holding pid:token, then releases it idempotently", async () => {
    const token = await acquire(lock)
    expect(token.startsWith(`${process.pid}:`)).toBe(true)
    expect((await readFile(lock, "utf8")).trim()).toBe(token)
    await release(lock, token)
    await expect(release(lock, token)).resolves.toBeUndefined()
  })

  it("rejects when a SIBLING holder in this same process holds the lock", async () => {
    await writeFile(lock, `${process.pid}:some-other-instance`)
    await expect(acquire(lock)).rejects.toBeInstanceOf(LockfileError)
    expect((await readFile(lock, "utf8")).trim()).toBe(`${process.pid}:some-other-instance`)
  })

  it("steals a stale lockfile whose holder is gone", async () => {
    await writeFile(lock, "999999")
    const token = await acquire(lock)
    expect((await readFile(lock, "utf8")).trim()).toBe(token)
  })

  it("still reads the holder pid from a legacy bare-pid lock", async () => {
    await writeFile(lock, String(process.pid))
    await expect(acquire(lock)).rejects.toBeInstanceOf(LockfileError)
  })

  it("forceTakeover steals from a live holder", async () => {
    await acquire(lock)
    const token = await acquire(lock, { forceTakeover: true })
    expect((await readFile(lock, "utf8")).trim()).toBe(token)
  })

  it("release only removes a lock we still own", async () => {
    const victim = await acquire(lock)
    const thief = await acquire(lock, { forceTakeover: true })
    await release(lock, victim)
    expect((await readFile(lock, "utf8")).trim()).toBe(thief)
    await release(lock, thief)
    await expect(readFile(lock, "utf8")).rejects.toMatchObject({ code: "ENOENT" })
  })

  it("lets one of two processes take over the same stale lock at the same moment", async () => {
    await writeFile(lock, "999999")
    let rival: string | undefined
    beforeUnlink.run = (path) => {
      if (path !== lock) return
      beforeUnlink.run = undefined
      try {
        rival = acquireSync(lock, 50)
      } catch (err) {
        expect(err).toBeInstanceOf(LockfileError)
      }
    }
    const token = acquireSync(lock)
    expect(beforeUnlink.run).toBeUndefined()
    expect(rival).toBeUndefined()
    expect(await readFile(lock, "utf8")).toBe(token)
  })

  it("steals a lockfile whose content isn't a pid at all", async () => {
    await writeFile(lock, "not-a-pid")
    const token = await acquire(lock)
    expect(await readFile(lock, "utf8")).toBe(token)
  })
})
