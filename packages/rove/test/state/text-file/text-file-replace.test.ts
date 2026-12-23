import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import * as fs from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type TextWrite, readTextAt, writeTextAt } from "@sma1lboy/rove-daemon/text-file.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const hooks = vi.hoisted(() => ({ before: new Map<string, () => void>() }))
vi.mock("node:fs", async (original) => {
  const real = await original<typeof import("node:fs")>()
  const hooked = Object.fromEntries(
    (["renameSync", "linkSync", "copyFileSync", "chmodSync", "mkdirSync"] as const).map((name) => [
      name,
      (...args: unknown[]) => {
        const run = hooks.before.get(name)
        hooks.before.delete(name)
        run?.()
        return (real[name] as (...given: unknown[]) => unknown)(...args)
      },
    ]),
  )
  return { ...real, ...hooked, default: { ...real, ...hooked } }
})

const revOf = (text: string) => createHash("sha256").update(text).digest("hex")
const codeOf = (run: () => unknown) => {
  try {
    run()
  } catch (err) {
    return (err as Error).name
  }
  return "no error"
}
const entries = () => fs.readdirSync(dir).sort()
let dir: string
let file: string

beforeEach(() => {
  hooks.before.clear()
  dir = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "rove-replace-")))
  file = join(dir, "n.md")
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe("a save never drops text it has not seen", () => {
  test("a file changed after the check is put back and reported", () => {
    fs.writeFileSync(file, "old")
    hooks.before.set("renameSync", () => fs.writeFileSync(file, "theirs"))
    expect(writeTextAt(file, "mine", revOf("old"))).toMatchObject({ conflict: { text: "theirs" } })
    expect(fs.readFileSync(file, "utf8")).toBe("theirs")
    expect(entries()).toEqual(["n.md"])
  })

  test("a file created after the check is not replaced", () => {
    hooks.before.set("linkSync", () => fs.writeFileSync(file, "theirs"))
    expect(writeTextAt(file, "mine", null)).toMatchObject({ conflict: { text: "theirs" } })
    expect(fs.readFileSync(file, "utf8")).toBe("theirs")
  })

  test("two changes in a row are both kept, and the answer says where", () => {
    fs.writeFileSync(file, "old")
    hooks.before.set("renameSync", () => {
      fs.writeFileSync(file, "first")
      hooks.before.set("linkSync", () => fs.writeFileSync(file, "second"))
    })
    const reply = writeTextAt(file, "mine", revOf("old")) as Extract<TextWrite, { conflict: unknown }>
    expect(reply.conflict?.text).toBe("second")
    expect(fs.readFileSync(reply.kept as string, "utf8")).toBe("first")
    expect(reply.kept).toMatch(/\/n\.rove-[0-9a-f]{8}\.md$/)
  })

  test("a save killed halfway leaves the text it took away on disk for good", () => {
    for (const runtime of ["bun", "gap"]) {
      fs.writeFileSync(file, "theirs")
      execFileSync("bun", [join(import.meta.dirname, "text-file-cut.ts"), file, runtime])
      const room = join(dir, entries().find((name) => name.startsWith(".rove-")) as string)
      const old = new Date(Date.now() - 2 * 3600_000)
      fs.utimesSync(room, old, old)
      writeTextAt(join(dir, "other.md"), runtime, null)
      expect(fs.readdirSync(room).map((name) => fs.readFileSync(join(room, name), "utf8"))).toContain("theirs")
      fs.rmSync(room, { recursive: true })
      fs.rmSync(join(dir, "other.md"))
    }
  })

  test("when nothing can be put back, the text is kept beside the file", () => {
    fs.writeFileSync(file, "old")
    const full = () => {
      throw Object.assign(new Error("disk full"), { code: "ENOSPC" })
    }
    hooks.before.set("linkSync", () => {
      hooks.before.set("copyFileSync", () => {
        hooks.before.set("linkSync", () => {
          hooks.before.set("copyFileSync", full)
          full()
        })
        full()
      })
      full()
    })
    const reply = writeTextAt(file, "mine", revOf("old")) as Extract<TextWrite, { conflict: unknown }>
    expect(fs.readFileSync(reply.kept as string, "utf8")).toBe("old")
    expect(entries()).toHaveLength(1)
  })

  test("a disk without hard links saves, and still replaces nothing new", () => {
    const refuse = () => {
      throw Object.assign(new Error("no links"), { code: "ENOTSUP" })
    }
    hooks.before.set("linkSync", refuse)
    expect(writeTextAt(file, "mine", null)).toEqual({ rev: revOf("mine") })
    fs.rmSync(file)
    hooks.before.set("linkSync", () => {
      fs.writeFileSync(file, "theirs")
      refuse()
    })
    expect(writeTextAt(file, "mine", null)).toMatchObject({ conflict: { text: "theirs" } })
    expect(fs.readFileSync(file, "utf8")).toBe("theirs")
  })
})

describe("what a save leaves alone", () => {
  test("a file that is not text is not replaced by text", () => {
    for (const bytes of [Buffer.from([1, 0, 2]), Buffer.from([0x63, 0xe9]), Buffer.alloc(20, "a")]) {
      fs.writeFileSync(file, bytes)
      const rev = readTextAt(file, 10)?.rev ?? null
      expect(codeOf(() => writeTextAt(file, "mine", rev, { force: true, maxBytes: 10 }))).toBe("FILE_NOT_TEXT")
      expect(fs.readFileSync(file).equals(bytes)).toBe(true)
    }
  })

  test("new text is never readable by others on its way to a private file", () => {
    fs.writeFileSync(file, "old", { mode: 0o600 })
    let seen: number | undefined
    hooks.before.set("chmodSync", () => {
      const room = entries().find((name) => name.startsWith(".rove-")) as string
      seen = fs.statSync(join(dir, room)).mode & 0o777
      expect(fs.statSync(join(dir, room, "next")).mode & 0o777).toBe(0o600)
    })
    writeTextAt(file, "secret", revOf("old"))
    expect(seen).toBe(0o700)
    expect(fs.statSync(file).mode & 0o777).toBe(0o600)
  })

  test("git sees nothing of a save cut short, and a later save clears only Rove's old leftovers", () => {
    execFileSync("git", ["init", "-q"], { cwd: dir })
    const name = (n: number) => `.rove-0000000${n}-0000-4000-8000-000000000000.tmp`
    hooks.before.set("chmodSync", () => {
      expect(execFileSync("git", ["status", "--porcelain"], { cwd: dir, encoding: "utf8" })).toBe("")
    })
    writeTextAt(file, "one", null)
    const old = new Date(Date.now() - 2 * 3600_000)
    fs.writeFileSync(join(dir, name(1)), "left by an older Rove")
    fs.mkdirSync(join(dir, name(2)))
    fs.mkdirSync(join(dir, name(3)))
    fs.writeFileSync(join(dir, name(3), "old"), "the only copy")
    fs.writeFileSync(join(dir, ".rove-mine.tmp"), "not Rove's")
    for (const left of [name(1), name(2), name(3), ".rove-mine.tmp"]) fs.utimesSync(join(dir, left), old, old)
    fs.mkdirSync(join(dir, name(4)))
    writeTextAt(file, "two", revOf("one"))
    expect(entries()).toEqual([".git", name(3), name(4), ".rove-mine.tmp", "n.md"].sort())
  })
})

test("while another program saves the same file without pause, every version it wrote is accounted for", () => {
  const race = join(import.meta.dirname, "text-file-race.ts")
  const ms = process.env.ROVE_TEST_RACE_MS ?? "1500"
  for (const runtime of ["bun", "gap"]) {
    const out = execFileSync("bun", [race, ms, runtime], { encoding: "utf8" })
    if (process.env.ROVE_TEST_RACE_MS) console.log(runtime, out.trim())
    const result = JSON.parse(out) as { saved: number; lost: number[]; left: string[] }
    expect(result).toMatchObject({ lost: [], left: [] })
    expect(result.saved).toBeGreaterThan(20)
  }
}, 90_000)
