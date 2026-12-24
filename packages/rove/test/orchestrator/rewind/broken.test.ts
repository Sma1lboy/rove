import fs from "node:fs"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { type Fixture, checksAside, hosts, makeFixture, savesResult, stages } from "./fixture.ts"

vi.setConfig({ testTimeout: 60_000 })
let f: Fixture
afterEach(() => f.clean())

type Argv = readonly string[]
const swapsIndex = (argv: Argv) => argv.some((arg) => arg.includes('mv -f -- "$1.lock"'))
const LOST = { stdout: "", stderr: "connection lost", exitCode: 255 }

describe.each(hosts)("a rewind that breaks half way on %s", (_where, exec) => {
  beforeEach(() => {
    f = makeFixture(exec)
  })

  const failing = (when: (argv: Argv) => boolean, opts: { ran?: boolean; dies?: boolean } = {}) => {
    let hit = false
    const host = Object.create(exec) as typeof exec
    host.run = async (argv, more) => {
      if (hit && opts.dies) return LOST
      if (hit || !when(argv)) return exec.run(argv, more)
      hit = true
      if (opts.ran) await exec.run(argv, more)
      return LOST
    }
    return host
  }
  const folders = () => f.leftovers().filter((name) => name.includes("rewind-"))
  const killed = async (to: number, when = (argv: Argv) => checksAside(argv.slice(1), {})) => {
    await expect(f.back(to, {}, f.deps(), failing(when, { dies: true }))).rejects.toThrow()
    const [name = ""] = folders()
    return path.join(f.git("rev-parse", "--absolute-git-dir").trim(), name)
  }

  test.each([
    ["the answer to it is lost", { ran: true }],
    ["it never ran", {}],
  ])("a staged version survives when the staging area was being written and %s", async (_name, how) => {
    const { n } = await f.start()
    f.put("a.txt", "staged since\n")
    f.git("add", "a.txt")
    f.put("a.txt", "agent\n")
    await f.end()
    await expect(f.back(n, {}, f.deps(), failing(swapsIndex, how))).rejects.toThrow(/every file was put back/)
    expect([f.read("a.txt"), f.git("show", ":a.txt")]).toEqual(["agent\n", "staged since\n"])
  })

  test("someone stages over it before it is put back: the undo point keeps the first version", async () => {
    const { n } = await f.start()
    f.put("a.txt", "staged since\n")
    f.git("add", "a.txt")
    const staged = f.git("rev-parse", ":a.txt").trim()
    f.put("a.txt", "agent\n")
    await f.end()
    const act = () => {
      const blob = path.join(f.top, "blob")
      fs.writeFileSync(blob, "staged by someone\n")
      f.git("update-index", "--cacheinfo", `100644,${f.git("hash-object", "-w", blob).trim()},a.txt`)
      throw new Error("no space")
    }
    await expect(f.back(n, {}, f.deps(savesResult, act))).rejects.toThrow(/a\.txt.*checkpoint \d+ holds/)
    expect(f.git("show", ":a.txt")).toBe("staged by someone\n")
    const undo = (await f.list()).find((c) => c.kind === "undo")
    expect(f.git("rev-parse", `${undo?.notes}:staged/a.txt`).trim()).toBe(staged)
  })

  test("a list with long emoji names is read back whole", async () => {
    const names = Array.from({ length: 200 }, (_, i) => `${"🙂".repeat(50)}${"x".repeat(i % 3)}-${i}.txt`)
    const { n } = await f.start()
    for (const name of names) f.put(name, "agent\n")
    await f.end()
    await killed(n)
    await f.end([])
    expect(names.filter((name) => f.read(name) !== "agent\n")).toEqual([])
    expect(folders()).toEqual([])
  })

  test("a file in the leftover folder that is not on its list is kept and reported", async () => {
    const { n } = await f.start()
    f.put("a.txt", "agent\n")
    await f.end()
    const dir = await killed(n)
    fs.writeFileSync(path.join(dir, "out/other.txt"), "someone's\n")
    expect((await f.plan(n)).aside).toEqual([path.join(dir, "out/other.txt")])
    expect(fs.readFileSync(path.join(dir, "out/other.txt"), "utf8")).toBe("someone's\n")
  })

  test("a file that cannot come back yet is kept, reported, and comes back later", async () => {
    const { n } = await f.start()
    f.put("dir/new.txt", "agent\n")
    await f.end()
    const dir = await killed(n)
    f.put("dir", "in the way\n")
    expect((await f.plan(n)).aside).toEqual([path.join(dir, "out/dir/new.txt")])
    fs.rmSync(f.at("dir"))
    expect((await f.plan(n)).aside).toBeUndefined()
    expect([f.read("dir/new.txt"), folders()]).toEqual(["agent\n", []])
  })

  test("a file that only changed permissions comes back when the kill hit while it was away", async () => {
    const { n } = await f.start()
    f.put("a.txt", "a0\n", 0o755)
    await f.end()
    const dir = await killed(n)
    fs.rmSync(f.at("a.txt"))
    fs.writeFileSync(path.join(dir, "in/0"), "a0\n")
    await f.plan(n)
    expect([f.read("a.txt"), f.mode("a.txt")]).toEqual(["a0\n", "755"])
  })

  test.each([
    ["a process that is not Rove", (name: string) => name.replace(/-\d+-/, "-1-")],
    ["a Rove on another computer, long ago", (name: string) => name.replace(/-\d+-\w+-\w+-/, "-1-0-elsewhere-")],
  ])("a leftover folder whose number now belongs to %s is tidied up", async (_name, rename) => {
    const { n } = await f.start()
    f.put("dir/new.txt", "agent\n")
    await f.end()
    const dir = await killed(n)
    fs.renameSync(dir, rename(dir))
    await f.plan(n)
    expect([f.read("dir/new.txt"), folders()]).toEqual(["agent\n", []])
  })

  test("a rename of case only is put back when saving the result fails", async () => {
    const { n } = await f.start()
    f.git("mv", "a.txt", "A.txt")
    await f.end()
    const act = () => {
      throw new Error("no space")
    }
    await expect(f.back(n, {}, f.deps(savesResult, act))).rejects.toThrow(/every file was put back/)
    expect(fs.readdirSync(f.wt).filter((name) => /^a\.txt$/i.test(name))).toEqual(["A.txt"])
    expect(f.read("A.txt")).toBe("a0\n")
  })

  test("CRLF files go back after a rule asks for LF", async () => {
    f.git("config", "core.autocrlf", "true")
    f.put("w.txt", "one\r\ntwo\r\nlast")
    const { n } = await f.start()
    f.put(".gitattributes", "* text eol=lf\n")
    f.put("w.txt", "agent\n")
    await f.end()
    const { undo } = await f.back(n)
    expect(f.bytes("w.txt")).toBe("one\r\ntwo\r\nlast")
    await f.undo(undo.n)
    expect(f.bytes("w.txt")).toBe("agent\n")
  })

  test("files in read-only folders come back, leave again, and the folders stay read-only", async () => {
    f.put("lib/deep/x.txt", "x0\n")
    f.put("kept/k.txt", "k0\n")
    for (const dir of ["lib/deep", "lib", "kept"]) fs.chmodSync(f.at(dir), 0o555)
    const { n } = await f.start()
    for (const dir of ["lib", "lib/deep", "kept"]) fs.chmodSync(f.at(dir), 0o755)
    fs.rmSync(f.at("lib"), { recursive: true })
    f.put("kept/new.txt", "agent\n")
    fs.chmodSync(f.at("kept"), 0o555)
    await f.end()
    const { undo } = await f.back(n)
    expect([f.read("lib/deep/x.txt"), f.read("kept/new.txt")]).toEqual(["x0\n", "<gone>"])
    expect(["lib", "lib/deep", "kept"].map(f.mode)).toEqual(["555", "555", "555"])
    await f.undo(undo.n)
    expect([f.read("lib/deep/x.txt"), f.read("kept/new.txt"), f.mode("kept")]).toEqual(["<gone>", "agent\n", "555"])
    fs.chmodSync(f.at("kept"), 0o755)
  })

  test("undo leaves what a person edited since, unless asked", async () => {
    const { n } = await f.start()
    f.put("a.txt", "agent\n")
    await f.end()
    const { undo } = await f.back(n)
    f.put("a.txt", "a person\n")
    const { undo: second } = await f.undo(undo.n)
    expect(f.read("a.txt")).toBe("a person\n")
    await f.back(undo.n, { undo: true, includeHand: true })
    expect([f.read("a.txt"), second.n > undo.n]).toEqual(["agent\n", true])
  })

  test("what someone stages meanwhile survives a later failure", async () => {
    const { n } = await f.start()
    f.put("a.txt", "agent\n")
    f.put("b.txt", "agent\n")
    f.git("add", "-A")
    await f.end()
    const act = () => {
      f.put("a.txt", "staged by someone\n")
      f.git("add", "a.txt")
      f.put("a.txt", "a0\n")
    }
    const using = f.deps(stages, act)
    const { runGit } = using
    using.runGit = async (host, args, opts) => {
      if (savesResult(args, {})) throw new Error("no space")
      return runGit(host, args, opts)
    }
    await expect(f.back(n, {}, using)).rejects.toThrow(/every file was put back/)
    expect([f.git("show", ":a.txt"), f.git("show", ":b.txt")]).toEqual(["staged by someone\n", "agent\n"])
  })

  test("a read-only file whose bytes Git would convert comes back on undo", async () => {
    f.put(".gitattributes", "* text eol=crlf\n")
    f.git("add", "-A")
    const { n } = await f.start()
    f.put("ro.txt", "one\ntwo\n", 0o444)
    await f.end()
    const { undo } = await f.back(n)
    await f.undo(undo.n)
    expect([f.bytes("ro.txt"), f.mode("ro.txt")]).toEqual(["one\ntwo\n", "444"])
  })

  test("someone stages while the staging area is written, and the next try breaks: their version stays", async () => {
    const { n } = await f.start()
    f.put("a.txt", "agent\n")
    f.git("add", "a.txt")
    await f.end()
    let staged = false
    const using = f.deps()
    const { runGit } = using
    using.runGit = async (host, args, opts) => {
      if (staged && args.includes("ls-files") && opts.env?.GIT_INDEX_FILE?.endsWith("-copy")) {
        using.runGit = runGit
        return LOST
      }
      return runGit(host, args, opts)
    }
    const host = Object.create(exec) as typeof exec
    host.run = async (argv, more) => {
      if (!staged && swapsIndex(argv)) {
        staged = true
        f.put("a.txt", "staged by someone\n")
        f.git("add", "a.txt")
        f.put("a.txt", "a0\n")
      }
      return exec.run(argv, more)
    }
    await expect(f.back(n, {}, using, host)).rejects.toThrow(/every file was put back/)
    expect(f.git("show", ":a.txt")).toBe("staged by someone\n")
  })

  test.each([
    ["a new file", "dir/new.txt", "agent\n", 0o644],
    ["a change of permissions only", "a.txt", "a0\n", 0o755],
  ])("killed while putting back %s: it still comes back later", async (_name, file, text, mode) => {
    const { n } = await f.start()
    f.put(file, text, mode)
    await f.end()
    let [failed, dead] = [false, false]
    const using = f.deps(savesResult, () => {
      failed = true
      throw new Error("no space")
    })
    const host = Object.create(exec) as typeof exec
    host.run = async (argv, more) => {
      dead ||= failed && argv.includes("--no-filters")
      return dead ? LOST : exec.run(argv, more)
    }
    await expect(f.back(n, {}, using, host)).rejects.toThrow()
    fs.rmSync(f.at(file), { force: true })
    await f.plan(n)
    expect([f.read(file), f.mode(file), folders()]).toEqual([text, mode.toString(8), []])
  })

  test("killed between placing a file and dropping its copy: the file leaves again, one a person made stays", async () => {
    f.put("gone.txt", "old\n")
    f.put("theirs.txt", "old\n")
    const { n } = await f.start()
    fs.rmSync(f.at("gone.txt"))
    fs.rmSync(f.at("theirs.txt"))
    f.put("a.txt", "agent\n")
    await f.end()
    const dir = await killed(n)
    fs.linkSync(f.at("gone.txt"), path.join(dir, "in/1"))
    fs.writeFileSync(path.join(dir, "in/2"), "old\n")
    await f.plan(n)
    expect([f.read("a.txt"), f.read("gone.txt"), f.read("theirs.txt")]).toEqual(["agent\n", "<gone>", "old\n"])
  })

  test("a failed write of the staging area leaves no lock behind", async () => {
    const { n } = await f.start()
    f.put("a.txt", "agent\n")
    f.git("add", "a.txt")
    await f.end()
    const host = Object.create(exec) as typeof exec
    host.run = async (argv, more) =>
      exec.run(
        argv.map((arg) => arg.replace('cp -p -- "$3" "$1.lock"', "false")),
        more,
      )
    await expect(f.back(n, {}, f.deps(), host)).rejects.toThrow(/staging area/)
    f.git("add", "a.txt")
    expect(f.git("show", ":a.txt")).toBe("agent\n")
  })

  test("folder permissions return after a kill", async () => {
    f.put("lib/x.txt", "x0\n")
    const { n } = await f.start()
    f.put("lib/x.txt", "agent\n")
    f.put("lib/new.txt", "agent\n")
    await f.end()
    fs.chmodSync(f.at("lib"), 0o555)
    await killed(n)
    await f.plan(n)
    expect([f.mode("lib"), f.read("lib/new.txt")]).toEqual(["555", "agent\n"])
    fs.chmodSync(f.at("lib"), 0o755)
  })

  test.each([
    ["a rule in the worktree", ".gitattributes"],
    ["a rule in the Git directory", "../repo/.git/info/attributes"],
  ])("CRLF files keep their bytes when %s expands keywords since", async (_name, where) => {
    f.git("config", "core.autocrlf", "true")
    f.put("w.txt", "$Id$\r\nlast\r\n")
    const { n } = await f.start()
    const rules = where.startsWith("..") ? path.join(f.repo, ".git/info/attributes") : f.at(where)
    fs.mkdirSync(path.dirname(rules), { recursive: true })
    fs.writeFileSync(rules, "* ident\n")
    f.put("w.txt", "agent\r\n")
    await f.end()
    await f.back(n)
    expect(f.bytes("w.txt")).toBe("$Id$\r\nlast\r\n")
  })
})
