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
    (["renameSync", "linkSync", "copyFileSync", "fchmodSync", "mkdirSync", "accessSync"] as const).map((name) => [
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

  test("a file that goes away during a save is not called read-only", () => {
    fs.writeFileSync(file, "old")
    hooks.before.set("accessSync", () => fs.rmSync(file))
    expect(writeTextAt(file, "mine", revOf("old"))).toEqual({ conflict: null })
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

  const cut = (runtime: string, then: string) =>
    execFileSync("bun", [join(import.meta.dirname, "text-file-cut.ts"), file, runtime, then], { encoding: "utf8" })

  test("a save killed halfway: the text it took away comes back with the next save in that folder", () => {
    for (const [runtime, found] of [
      ["bun", ["mine", "next", "theirs"]],
      ["gap", ["next", "theirs"]],
    ] as const) {
      fs.writeFileSync(file, "theirs")
      cut(runtime, "killed")
      const room = join(dir, entries().find((name) => name.startsWith(".rove-")) as string)
      const old = new Date(Date.now() - 2 * 3600_000)
      fs.utimesSync(room, old, old)
      writeTextAt(join(dir, "other.md"), "next", null)
      expect(fs.existsSync(room)).toBe(false)
      expect(
        entries()
          .map((name) => fs.readFileSync(join(dir, name), "utf8"))
          .sort(),
      ).toEqual(found)
      for (const name of entries()) fs.rmSync(join(dir, name))
    }
  })

  test("a leftover folder that Rove did not make is left alone, and nothing of it is moved", () => {
    const outside = join(dir, "outside")
    const folder = join(dir, "work", "repo")
    fs.mkdirSync(folder, { recursive: true })
    fs.mkdirSync(outside)
    fs.writeFileSync(join(outside, "secret"), "secret")
    const old = new Date(Date.now() - 2 * 3600_000)
    const room = (n: number) => join(folder, `.rove-000000${n + 10}-0000-4000-8000-000000000000.tmp`)
    const note = (name: unknown) => JSON.stringify({ name, base: "b", mine: "m" })
    const planted = ["..", ".", "", "/", "/x", "../x", "a/b", "a\0b", "a\\b", ".git", ".GIT", 7, null, undefined].map(
      note,
    )
    planted.push("not json", "null", "[]", '"x"')
    for (const [n, text] of planted.entries()) {
      fs.mkdirSync(room(n))
      fs.writeFileSync(join(room(n), "old"), `planted ${n}`)
      fs.writeFileSync(join(room(n), "save.json"), text)
    }
    const linked = planted.length
    for (const n of [linked, linked + 1]) {
      fs.mkdirSync(room(n))
      fs.writeFileSync(join(room(n), "save.json"), note("x.md"))
    }
    fs.symlinkSync(join(outside, "secret"), join(room(linked), "old"))
    fs.mkdirSync(join(room(linked + 1), "old"))
    fs.mkdirSync(join(outside, "room"))
    fs.writeFileSync(join(outside, "room", "old"), "far")
    fs.writeFileSync(join(outside, "room", "save.json"), note("y.md"))
    fs.symlinkSync(join(outside, "room"), room(linked + 2))
    fs.mkdirSync(room(linked + 3))
    fs.writeFileSync(join(room(linked + 3), "theirs.txt"), "theirs")
    for (let n = 0; n <= linked + 3; n++) fs.lutimesSync(room(n), old, old)
    fs.utimesSync(join(outside, "room"), old, old)
    const all = () =>
      fs
        .readdirSync(dir, { recursive: true, withFileTypes: true })
        .map((entry) => {
          const path = join(entry.parentPath, entry.name)
          return entry.isFile() ? `${path}: ${fs.readFileSync(path, "utf8")}` : path
        })
        .sort()
    const before = all()
    writeTextAt(join(folder, "n.md"), "mine", null)
    expect(all()).toEqual([...before, `${join(folder, "n.md")}: mine`].sort())
  })

  test.skipIf(!["darwin", "linux"].includes(process.platform))("two files trade places in one step", () => {
    fs.writeFileSync(file, "first")
    expect(JSON.parse(cut("bun", "changed"))).toMatchObject({
      swaps: true,
      reply: { done: false, kept: expect.any(String) },
      file: "second",
      texts: ["first", "second"],
    })
  })

  test("text added to a new file while the old one is away: both are kept", () => {
    fs.writeFileSync(file, "old")
    hooks.before.set("linkSync", () => fs.appendFileSync(file, "added"))
    const reply = writeTextAt(file, "mine", revOf("old")) as Extract<TextWrite, { conflict: unknown }>
    expect(reply.conflict?.text).toBe("added")
    expect(fs.readFileSync(reply.kept as string, "utf8")).toBe("old")
  })

  test("a copy of a file with a very long name fits on the disk", () => {
    file = join(dir, `${"n".repeat(250)}.md`)
    fs.writeFileSync(file, "old")
    hooks.before.set("linkSync", () => fs.writeFileSync(file, "theirs"))
    const reply = writeTextAt(file, "mine", revOf("old")) as Extract<TextWrite, { conflict: unknown }>
    expect(fs.readFileSync(reply.kept as string, "utf8")).toBe("old")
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
    hooks.before.set("fchmodSync", () => {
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
    hooks.before.set("fchmodSync", () => {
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

test("a file another program is renaming is still found under the name that was asked for", () => {
  for (const way of ["over", "away"]) {
    const script = join(import.meta.dirname, "text-file-renames.ts")
    const seen = JSON.parse(execFileSync("bun", [script, way, "4000"], { encoding: "utf8" })) as { looks: number }
    expect(seen).toMatchObject({ misnamed: 0, vanished: 0 })
    expect(seen.looks).toBeGreaterThan(0)
  }
}, 60_000)

test("a link leads to its file, through folders and other links, and a dead or circular one is refused", () => {
  const folder = join(dir, "real")
  fs.mkdirSync(folder)
  fs.writeFileSync(file, "old")
  fs.symlinkSync("real", join(dir, "way"))
  fs.symlinkSync("../n.md", join(folder, "first"))
  fs.symlinkSync(join(dir, "way", "first"), join(dir, "second"))
  expect(writeTextAt(join(dir, "second"), "mine", revOf("old"))).toEqual({ rev: revOf("mine") })
  expect(fs.readFileSync(file, "utf8")).toBe("mine")
  expect(fs.lstatSync(join(dir, "second")).isSymbolicLink()).toBe(true)
  fs.symlinkSync("nowhere/x", join(dir, "dead"))
  expect(codeOf(() => writeTextAt(join(dir, "dead"), "mine", null))).toBe("BAD_ARGS")
  fs.symlinkSync("loop", join(dir, "loop"))
  expect(() => writeTextAt(join(dir, "loop"), "mine", null)).toThrow(/ELOOP/)
})

test("while another program saves the same file without pause, every version it wrote is accounted for", () => {
  const race = join(import.meta.dirname, "text-file-race.ts")
  const ms = process.env.ROVE_TEST_RACE_MS ?? "1500"
  for (const runtime of ["bun", "gap"]) {
    const out = execFileSync("bun", [race, ms, runtime], { encoding: "utf8" })
    if (process.env.ROVE_TEST_RACE_MS) console.log(runtime, out.trim())
    const result = JSON.parse(out) as { saved: number; conflicts: number; lost: number[]; left: string[] }
    expect(result).toMatchObject({ lost: [], left: [] })
    expect(result.saved).toBeGreaterThan(0)
    expect(result.conflicts).toBeGreaterThan(0)
  }
}, 90_000)
