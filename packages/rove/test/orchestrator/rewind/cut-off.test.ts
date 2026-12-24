import fs from "node:fs"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { type Fixture, asks, git, hosts, makeFixture } from "./fixture.ts"

vi.setConfig({ testTimeout: 600_000 })
const EVERY = Number(process.env.ROVE_REWIND_CUT_EVERY ?? 37)
const LOST = { stdout: "", stderr: "connection lost", exitCode: 255 }
let f: Fixture
afterEach(() => f.clean())

describe.each(hosts)("a rewind that is cut off on %s", (_where, exec) => {
  beforeEach(() => {
    f = makeFixture(exec)
  })

  const cutAt = (step: number, ran: boolean) => {
    let count = 0
    const host = Object.create(exec) as typeof exec
    host.run = async (argv, more) => {
      const at = count++
      if (at === step && ran) await exec.run(argv, more)
      return at >= step ? LOST : exec.run(argv, more)
    }
    return { host, count: () => count }
  }
  const all = () => {
    const names = f.git("ls-files", "-co", "-z").split("\0").filter(Boolean).sort()
    const seen = [...new Set(names)].filter((name) => fs.existsSync(f.at(name)))
    return JSON.stringify([
      seen.map((name) => [name, f.read(name), f.mode(name)]),
      f.git("ls-files", "-s"),
      f.mode("dir"),
      f.git("symbolic-ref", "HEAD"),
    ])
  }

  test.each([
    ["before a step", false],
    ["when the answer to a step is lost", true],
  ])("%s: once it is back, all files went back or none did, and asking again finishes it", async (_name, ran) => {
    f.put("dir/old.txt", "old\n")
    f.git("add", "-A")
    const { n } = await f.start()
    f.put("a.txt", "staged\n")
    f.git("add", "a.txt")
    f.put("a.txt", "agent\n", 0o600)
    f.put("b.txt", "b0\n", 0o755)
    f.put("dir/new/x.txt", "agent\n")
    fs.rmSync(f.at("dir/old.txt"))
    fs.chmodSync(f.at("dir"), 0o700)
    await f.end()
    const before = all()
    const whole = cutAt(Number.POSITIVE_INFINITY, false)
    const { undo } = await f.back(n, {}, f.deps(), whole.host)
    const after = all()
    await f.undo(undo.n)
    expect([all(), after === before]).toEqual([before, false])

    const wrong: string[] = []
    for (let step = 0; step < whole.count(); step += EVERY) {
      const failed = await f.back(n, {}, f.deps(), cutAt(step, ran).host).then(
        () => "",
        (err: unknown) => String(err),
      )
      await f.plan(n)
      const settled = all()
      const again = await f.back(n)
      const known = settled === after ? !failed || again.already === true : settled === before && failed !== ""
      if (!known || all() !== after || f.leftovers().some((name) => name.includes("rewind")))
        wrong.push(`${step}: ${settled === after ? "after" : settled === before ? "before" : "MIXED"} ${failed}`)
      await f.undo(again.undo.n)
      if (all() !== before) wrong.push(`${step}: undo`)
    }
    expect(wrong).toEqual([])
  })

  test("what someone wrote after the cut stays, and the plan names the checkpoint with the rest", async () => {
    const { n } = await f.start()
    f.put("a.txt", "agent\n")
    f.put("b.txt", "agent\n")
    await f.end()
    let dead = false
    const host = Object.create(exec) as typeof exec
    host.run = async (argv, more) => {
      dead ||= asks(argv, "commit-tree", "kind=rewind")
      return dead ? LOST : exec.run(argv, more)
    }
    await expect(f.back(n, {}, f.deps(), host)).rejects.toThrow(/could not be put back yet/)
    f.put("a.txt", "a person\n")
    const { cut } = await f.plan(n)
    expect([f.read("a.txt"), f.read("b.txt")]).toEqual(["a person\n", "agent\n"])
    const undo = (await f.list()).find((c) => c.kind === "undo")
    expect(cut).toBe(undo?.n)
    expect(f.git("show", `${undo?.tree}:a.txt`)).toBe("agent\n")
  })

  test("cut off right before it counts as done, then someone edits a file: asking again is not told it went back", async () => {
    const { n } = await f.start()
    f.put("a.txt", "agent\n")
    f.put("b.txt", "agent\n")
    await f.end()
    const asked = { ask: "one", expect: (await f.plan(n)).token }
    const gitDir = f.git("rev-parse", "--absolute-git-dir").trim()
    const work = () => path.join(gitDir, f.leftovers().find((name) => name.startsWith("rove-rewind-")) ?? "none")
    let [last, dead] = [false, false]
    const host = Object.create(exec) as typeof exec
    host.run = async (argv, more) => {
      if (dead) return LOST
      last ||= asks(argv, "commit-tree", "kind=rewind")
      const out = await exec.run(argv, more)
      if (last && asks(argv, "update-ref")) {
        dead = true
        fs.chmodSync(work(), 0o500)
      }
      return out
    }
    await expect(f.back(n, asked, f.deps(), host)).rejects.toThrow(/could not be put back yet/)
    fs.chmodSync(work(), 0o700)
    expect((await f.list()).some((c) => c.ask === "one")).toBe(true)
    f.put("a.txt", "a person\n")
    await expect(f.back(n, asked)).rejects.toThrow(/edited since the preview/)
    expect([f.read("a.txt"), f.read("b.txt")]).toEqual(["a person\n", "agent\n"])
    const undo = (await f.list()).find((c) => c.kind === "undo")
    expect(f.git("show", `${undo?.tree}:a.txt`)).toBe("agent\n")
    expect((await f.back(n, { ask: "two" })).already).toBeUndefined()
    const saved = (await f.list()).findLast((c) => c.kind === "undo")
    expect([f.read("b.txt"), f.git("show", `${saved?.tree}:a.txt`)]).toEqual(["b0\n", "a person\n"])
  })

  test("folder permissions the session changed go back with its files, and return on undo", async () => {
    f.put("dir/x.txt", "x0\n")
    f.put("theirs/x.txt", "x0\n")
    const { n } = await f.start()
    f.put("dir/x.txt", "agent\n")
    f.put("theirs/x.txt", "agent\n")
    fs.chmodSync(f.at("dir"), 0o700)
    await f.end()
    fs.chmodSync(f.at("theirs"), 0o700)
    await f.end([])
    const { undo } = await f.back(n)
    expect([f.read("dir/x.txt"), f.mode("dir"), f.mode("theirs")]).toEqual(["x0\n", "755", "700"])
    await f.undo(undo.n)
    expect([f.read("dir/x.txt"), f.mode("dir"), f.mode("theirs")]).toEqual(["agent\n", "700", "700"])
  })

  test("a submodule added since stays, with its entry and .gitmodules, and the plan says so", async () => {
    const lib = path.join(f.top, "lib")
    fs.mkdirSync(lib)
    git(lib, "init", "-q")
    const as = ["-c", "user.name=T", "-c", "user.email=t@example.com"]
    git(lib, ...as, "commit", "-q", "--allow-empty", "-m", "one")
    const { n } = await f.start()
    f.git("-c", "protocol.file.allow=always", "submodule", "add", "-q", lib, "sub")
    f.put("a.txt", "agent\n")
    await f.end()
    const modules = f.read(".gitmodules")
    expect((await f.plan(n)).repos).toEqual(["sub"])
    await f.back(n)
    expect([f.read("a.txt"), f.read(".gitmodules")]).toEqual(["a0\n", modules])
    expect(f.git("submodule", "status")).toContain("sub")
    f.put("sub/work.txt", "inside\n")
    git(f.at("sub"), "add", "work.txt")
    await f.start()
    const last = (await f.list()).at(-1)?.n ?? 0
    expect((await f.plan(last)).repos).toEqual(["sub"])
  })

  test("a folder that becomes a link right while a file is placed: nothing stays outside", async () => {
    f.put("d/x.txt", "x0\n")
    const { n } = await f.start()
    fs.rmSync(f.at("d/x.txt"))
    f.put("d/y.txt", "stays\n")
    await f.end([])
    if (!exec.isRemote) return
    const far = path.join(f.top, "far")
    fs.mkdirSync(far)
    const host = Object.create(exec) as typeof exec
    const trick = `mv d "${f.top}/moved"; ln -s "${far}" d; ln "$1" "$2" 2>/dev/null`
    host.run = async (argv, more) =>
      exec.run(
        argv.map((arg) => arg.replace('ln "$1" "$2" 2>/dev/null', trick)),
        more,
      )
    await expect(f.back(n, { includeHand: true }, f.deps(), host)).rejects.toThrow()
    expect(fs.readdirSync(far)).toEqual([])
  })
})
