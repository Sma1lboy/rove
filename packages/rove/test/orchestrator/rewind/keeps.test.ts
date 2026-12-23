import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { type Fixture, ME, TASK, checksAside, hosts, makeFixture, savesResult, savesUndo, stages } from "./fixture.ts"

vi.setConfig({ testTimeout: 60_000 })
let f: Fixture
afterEach(() => f.clean())

describe.each(hosts)("what is not the session's stays on %s", (_where, exec) => {
  beforeEach(() => {
    f = makeFixture(exec)
  })

  test("an ignored file from before that was only force-added", async () => {
    f.put(".gitignore", ".env\n")
    f.put(".env", "KEY=long ago\n", 0o600)
    const { n } = await f.start()
    f.git("add", "-f", ".env")
    await f.end()
    await f.back(n)
    expect([f.read(".env"), f.mode(".env")]).toEqual(["KEY=long ago\n", "600"])
  })

  test("a file ignored by a rule outside the folder that went away since", async () => {
    const exclude = path.join(f.repo, ".git/info/exclude")
    fs.mkdirSync(path.dirname(exclude), { recursive: true })
    fs.writeFileSync(exclude, "notes.local\nout/\n")
    f.put("notes.local", "a person's notes\n")
    f.put("out/deep/x", "built\n")
    const { n } = await f.start()
    fs.writeFileSync(exclude, "")
    f.put("src/new.ts", "agent\n")
    await f.end()
    expect((await f.plan(n)).files.map((file) => [file.path, file.owner])).toEqual([
      ["notes.local", "ignored"],
      ["out/deep/x", "ignored"],
      ["src/new.ts", "mine"],
    ])
    await f.back(n)
    expect([f.read("notes.local"), f.read("out/deep/x"), f.read("src/new.ts")]).toEqual([
      "a person's notes\n",
      "built\n",
      "<gone>",
    ])
  })

  test("a folder holding only ignored files does not shield new files beside them", async () => {
    f.put(".gitignore", "*.log\n")
    f.put("src/run.log", "log\n")
    const { n } = await f.start()
    f.put("src/new.ts", "agent\n")
    await f.end()
    await f.back(n)
    expect([f.read("src/new.ts"), f.read("src/run.log")]).toEqual(["<gone>", "log\n"])
  })

  const nest = (dir: string) => {
    f.git("-C", dir, "init", "-q")
    f.git("-C", dir, "add", "-A")
    f.git("-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "own")
  }
  test("files of a repository that lost its .git, and of a folder that became one", async () => {
    f.put("vendor/x.txt", "a person's file\n")
    f.put("lib/x.txt", "x0\n")
    nest("vendor")
    f.put("vendor/x.txt", "a person's edit\n")
    const { n } = await f.start()
    fs.rmSync(f.at("vendor/.git"), { recursive: true })
    nest("lib")
    await f.end()
    f.put("lib/x.txt", "never committed\n")
    await f.back(n)
    expect([f.read("vendor/x.txt"), f.read("lib/x.txt")]).toEqual(["a person's edit\n", "never committed\n"])
  })

  test("a file someone creates where one comes back, right before the write", async () => {
    f.put("out.gen", "old\n")
    const { n } = await f.start()
    fs.rmSync(f.at("out.gen"))
    f.put(".gitignore", "*.gen\n")
    await f.end()
    const act = () => f.put("out.gen", "new bytes\n")
    await expect(f.back(n, {}, f.deps(savesUndo, act))).rejects.toThrow(/nothing was changed.*out\.gen/)
    expect([f.read("out.gen"), f.read(".gitignore")]).toEqual(["new bytes\n", "*.gen\n"])
    expect((await f.list()).some((c) => c.kind === "undo")).toBe(false)
  })

  test("a file someone creates in a folder that turns back into a file", async () => {
    f.put("thing", "a file\n")
    const { n } = await f.start()
    fs.rmSync(f.at("thing"))
    f.put("thing/code.ts", "code\n")
    f.put(".gitignore", "*.log\n")
    await f.end()
    const act = () => f.put("thing/run.log", "log\n")
    await expect(f.back(n, {}, f.deps(savesUndo, act))).rejects.toThrow(/nothing was changed.*thing/)
    expect([f.read("thing/run.log"), f.read("thing/code.ts")]).toEqual(["log\n", "code\n"])
  })

  test("a folder swapped for a link meanwhile: nothing outside is written or removed", async () => {
    f.put("d/x.txt", "x0\n")
    const { n } = await f.start()
    f.put("d/x.txt", "x1\n")
    await f.end()
    const far = path.join(f.top, "far")
    fs.mkdirSync(far)
    fs.writeFileSync(path.join(far, "x.txt"), "outside\n")
    const act = () => {
      fs.renameSync(f.at("d"), path.join(f.top, "moved"))
      fs.symlinkSync(far, f.at("d"))
    }
    await expect(f.back(n, {}, f.deps(savesUndo, act))).rejects.toThrow(/nothing was changed/)
    expect(fs.readdirSync(far).map((name) => fs.readFileSync(path.join(far, name), "utf8"))).toEqual(["outside\n"])
    expect(fs.readFileSync(path.join(f.top, "moved/x.txt"), "utf8")).toBe("x1\n")
  })

  test("what a program still writes into a file it had open is kept and reported", async () => {
    f.put("run.txt", "r0\n")
    const { n } = await f.start()
    f.put("run.txt", "r1\n")
    await f.end()
    const file = fs.openSync(f.at("run.txt"), "a")
    const act = () => fs.writeSync(file, "one more line\n")
    const { aside = [], undo } = await f.back(n, {}, f.deps(savesResult, act))
    fs.closeSync(file)
    expect(f.read("run.txt")).toBe("r0\n")
    expect(aside.map((kept) => fs.readFileSync(kept, "utf8"))).toEqual(["r1\none more line\n"])
    expect((await f.plan(undo.n, { undo: true })).aside).toEqual(aside)
    await f.undo(undo.n)
    expect(f.read("run.txt")).toBe("r1\n")
    expect(aside.map((kept) => fs.existsSync(kept))).toEqual([true])
  })

  test("a version only in the staging area is announced, and undo brings it back", async () => {
    f.put("a.txt", "staged before\n")
    f.git("add", "a.txt")
    f.put("a.txt", "disk\n")
    const { n } = await f.start()
    f.put("a.txt", "staged since\n")
    f.git("add", "a.txt")
    f.put("a.txt", "agent\n")
    await f.end()
    expect((await f.plan(n)).files).toMatchObject([{ path: "a.txt", staged: true }])
    const { undo } = await f.back(n)
    expect([f.read("a.txt"), f.git("show", ":a.txt")]).toEqual(["disk\n", "staged before\n"])
    await f.undo(undo.n)
    expect([f.read("a.txt"), f.git("show", ":a.txt")]).toEqual(["agent\n", "staged since\n"])
  })

  test("a version staged while files are written stays staged", async () => {
    const { n } = await f.start()
    f.put("a.txt", "agent\n")
    f.put("b.txt", "agent\n")
    f.git("add", "-A")
    await f.end()
    const act = () => {
      f.put("a.txt", "staged only\n")
      f.git("add", "a.txt")
      f.put("a.txt", "on disk\n")
    }
    await f.back(n, {}, f.deps(stages, act))
    expect([f.git("show", ":a.txt"), f.read("a.txt"), f.git("show", ":b.txt")]).toEqual([
      "staged only\n",
      "on disk\n",
      "b0\n",
    ])
  })

  test("a point saved by an older Rove: files created since stay, and the plan says so", async () => {
    const { ref, tree } = await f.start()
    const old = f.git("commit-tree", tree, "-p", "HEAD", "-m", "rove checkpoint 1 2026-01-01T00:00:00.000Z").trim()
    f.git("update-ref", ref, old)
    f.put("a.txt", "agent\n", 0o600)
    f.put("new.txt", "agent\n")
    await f.end()
    const plan = await f.plan(1)
    expect(plan.old).toBe(true)
    expect(plan.files.map((file) => [file.path, file.reverts])).toEqual([
      ["a.txt", true],
      ["new.txt", false],
    ])
    const { undo } = await f.back(1)
    expect([f.read("a.txt"), f.mode("a.txt"), f.read("new.txt")]).toEqual(["a0\n", "600", "agent\n"])
    await f.undo(undo.n)
    expect(f.read("a.txt")).toBe("agent\n")
  })

  test("the connection breaks after some files moved: every one is put back", async () => {
    f.put("dir/old.txt", "old\n")
    const { n } = await f.start()
    f.put("a.txt", "agent\n")
    f.put("dir/new.txt", "agent\n")
    fs.rmSync(f.at("dir/old.txt"))
    await f.end()
    let cut = false
    const breaking = Object.create(exec) as typeof exec
    breaking.run = async (argv, opts) => {
      const out = await exec.run(argv, opts)
      if (cut || !argv.some((arg) => arg.startsWith("in/") || arg.startsWith("out/"))) return out
      cut = argv.some((arg) => arg.startsWith("in/"))
      return cut ? { stdout: "", stderr: "connection lost", exitCode: 255 } : out
    }
    const { rewind } = await import("@sma1lboy/rove-core/orchestrator/worktree/rewind/rewind.ts")
    const going = rewind(f.deps(), breaking, f.wt, TASK, { to: n, who: ME, running: [] })
    if (!exec.isRemote) return void (await going)
    await expect(going).rejects.toThrow(/every file was put back/)
    expect(["a.txt", "dir/new.txt", "dir/old.txt"].map(f.read)).toEqual(["agent\n", "agent\n", "<gone>"])
  })

  test("a leftover folder whose list is damaged is kept and reported, not deleted", async () => {
    const { n } = await f.start()
    const dir = path.join(f.git("rev-parse", "--absolute-git-dir").trim(), "rove-rewind-999999999-x")
    fs.mkdirSync(path.join(dir, "out"), { recursive: true })
    fs.writeFileSync(path.join(dir, "out/a.txt"), "someone's\n")
    fs.writeFileSync(path.join(dir, "moves"), "")
    expect((await f.plan(n)).aside).toEqual([path.join(dir, "out/a.txt")])
  })

  test("killed while writing: files that were away come back at the next turn, later edits stay", async () => {
    const { n } = await f.start()
    f.put("a.txt", "agent\n")
    f.put("dir/new.txt", "agent\n")
    await f.end()
    const folders = () => f.leftovers().filter((name) => name.includes("rewind"))
    let dead = false
    const dying = Object.create(exec) as typeof exec
    dying.run = async (argv, opts) => {
      dead ||= checksAside(argv.slice(1), {})
      return dead ? { stdout: "", stderr: "killed", exitCode: 1 } : exec.run(argv, opts)
    }
    const { rewind } = await import("@sma1lboy/rove-core/orchestrator/worktree/rewind/rewind.ts")
    await expect(rewind(f.deps(), dying, f.wt, TASK, { to: n, who: ME, running: [] })).rejects.toThrow()
    expect([f.read("a.txt"), f.read("dir/new.txt")]).toEqual(["a0\n", "<gone>"])
    expect(folders()).toHaveLength(1)
    f.put("a.txt", "a person\n")
    await f.end([])
    expect([f.read("a.txt"), f.read("dir/new.txt")]).toEqual(["a person\n", "agent\n"])
    expect(folders()).toEqual([])
  })
})

const deviceOf = (dir: string) => fs.statSync(dir, { throwIfNoEntry: false })?.dev ?? 0
const otherDisk = ["/dev/shm", "/var/tmp"].find((dir) => ![0, deviceOf(os.tmpdir())].includes(deviceOf(dir)))

test.skipIf(!otherDisk)("a worktree on another disk than its repository", async () => {
  f = makeFixture(hosts[0]?.[1] as never, otherDisk)
  const { n } = await f.start()
  f.put("a.txt", "agent\n", 0o600)
  await f.end()
  let seen = ""
  const { undo } = await f.back(
    n,
    {},
    f.deps(savesResult, () => {
      seen = `${f.leftovers().filter((name) => name.startsWith(".")).length} ${f.git("status", "--short")}`
    }),
  )
  expect([f.read("a.txt"), seen]).toEqual(["a0\n", "1 "])
  await f.undo(undo.n)
  expect([f.read("a.txt"), f.mode("a.txt"), f.leftovers().length]).toEqual(["agent\n", "600", 0])
})
