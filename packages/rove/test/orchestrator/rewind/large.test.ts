import { randomFillSync } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { pickLarge } from "@sma1lboy/rove-core/orchestrator/worktree/rewind/large-files.ts"
import { layOut } from "@sma1lboy/rove-core/orchestrator/worktree/rewind/lay-out.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { type Fixture, git, hosts, makeFixture, savesUndo } from "./fixture.ts"

vi.setConfig({ testTimeout: 60_000 })
let f: Fixture
afterEach(() => f?.clean())

const MB = 1024 * 1024
const noise = randomFillSync(Buffer.alloc(9 * MB))

function sparse(rel: string, size: number): void {
  f.put(rel, "")
  fs.truncateSync(f.at(rel), size)
}

const stored = () => Number(/size: (\d+)/.exec(f.git("count-objects", "-v"))?.[1])
const sha = (rel: string) => f.git("hash-object", "--no-filters", rel).trim()

describe.each(hosts)("large files on %s", (_where, exec) => {
  beforeEach(() => {
    f = makeFixture(exec)
  })

  test("a snapshot leaves out a large new file, names it, and does not store it again as it changes", async () => {
    f.put("data/big.bin", noise)
    f.put("small.txt", "small\n")
    const first = await f.save()
    expect(first).toMatchObject({ created: true, uncaptured: ["data/big.bin"] })
    expect(first.checkpoint.large).toEqual({ count: 1, names: ["data/big.bin"] })
    expect(f.git("ls-tree", "-r", "--name-only", first.checkpoint.tree).split("\n")).toEqual([
      "a.txt",
      "b.txt",
      "small.txt",
      "",
    ])
    fs.appendFileSync(f.at("data/big.bin"), "more\n")
    expect((await f.save()).created).toBe(false)
    expect(stored()).toBeLessThan(1024)
  })

  test.each(["small then large", "large then small", "new since", "large all along"])(
    "%s: going back and undoing leave it alone",
    async (order) => {
      const before = order === "small then large" ? "tiny\n" : noise
      if (order !== "new since") f.put("only/x.bin", before)
      const { n } = await f.start()
      f.put("only/x.bin", order === "large then small" ? "tiny\n" : Buffer.concat([noise, Buffer.from(order)]))
      f.put("a.txt", "agent\n")
      f.put("only/new.txt", "agent\n")
      await f.end()
      const now = sha("only/x.bin")
      const plan = await f.plan(n)
      expect(plan.files.filter((file) => file.reverts).map((file) => file.path)).toEqual(["a.txt", "only/new.txt"])
      expect(plan.large).toEqual({ count: 1, names: ["only/x.bin"] })
      const { undo } = await f.back(n)
      expect([sha("only/x.bin"), f.read("a.txt"), f.read("only/new.txt")]).toEqual([now, "a0\n", "<gone>"])
      await f.undo(undo.n)
      expect([sha("only/x.bin"), f.read("a.txt"), f.read("only/new.txt")]).toEqual([now, "agent\n", "agent\n"])
      expect(f.leftovers()).toEqual([])
    },
  )

  test("more large files than fit on a command line are all left out", async () => {
    for (let i = 0; i < 120; i++) sparse(`parts/${i} [a] ü.bin`, 9 * MB)
    f.put("parts/small.txt", "small\n")
    fs.mkdirSync(f.at("nested"))
    git(f.at("nested"), "init", "-q")
    const { n, tree, large } = await f.start()
    expect(large?.count).toBe(120)
    expect(f.git("ls-tree", "-r", "--name-only", tree)).toBe("a.txt\nb.txt\nparts/small.txt\n")
    for (let i = 0; i < 120; i++) f.put(`parts/${i} [a] ü.bin`, "tiny\n")
    f.put("a.txt", "agent\n")
    await f.end()
    await f.back(n)
    expect([fs.readdirSync(f.at("parts")).length, f.read("a.txt")]).toEqual([121, "a0\n"])
  })

  test("a file that has to come back where a large one stands is left out", async () => {
    f.put("out", "a file\n")
    const { n } = await f.start()
    fs.rmSync(f.at("out"))
    f.put("out/big.bin", noise)
    f.put("a.txt", "agent\n")
    await f.end()
    await f.back(n)
    expect([fs.statSync(f.at("out/big.bin")).size, f.read("a.txt")]).toEqual([noise.length, "a0\n"])
  })

  test("a tracked file of tens of megabytes still goes back", async () => {
    f.put("db.bin", noise)
    f.git("add", "db.bin")
    f.git("commit", "-qm", "db")
    const { n } = await f.start()
    fs.appendFileSync(f.at("db.bin"), "agent\n")
    await f.end()
    await f.back(n)
    expect(f.git("status", "--short")).toBe("")
  })

  test.each([true, false])("a tracked file past the total stays; large at the snapshot: %s", async (largeFirst) => {
    f.put("db.bin", "v0\n")
    f.git("add", "db.bin")
    f.git("commit", "-qm", "db")
    const small = () => f.put("db.bin", "v1\n")
    const large = () => sparse("db.bin", 201 * MB)
    const [then, since] = largeFirst ? [large, small] : [small, large]
    then()
    const { n } = await f.start()
    since()
    f.put("a.txt", "agent\n")
    await f.end()
    expect((await f.plan(n)).large).toEqual({ count: 1, names: ["db.bin"] })
    const size = fs.statSync(f.at("db.bin")).size
    await f.back(n)
    expect([fs.statSync(f.at("db.bin")).size, f.read("a.txt")]).toEqual([size, "a0\n"])
  })

  test.each([1, 120])("%i large files, one the only tracked file", async (count) => {
    f.git("rm", "-q", "a.txt", "b.txt")
    f.put("db.bin", "v0\n")
    f.git("add", "db.bin")
    sparse("db.bin", 201 * MB)
    for (let i = 1; i < count; i++) sparse(`more/${i}`, 9 * MB)
    f.put("new.txt", "new\n")
    const { tree, large } = await f.start()
    expect(large?.count).toBe(count)
    expect(f.git("ls-tree", "-r", "--name-only", tree)).toBe("db.bin\nnew.txt\n")
    f.git("rm", "-qf", "--cached", "db.bin")
    expect((await f.end()).large?.count).toBe(count)
  })

  test("past a hundred left out, edited, deleted and new files are all still saved", async () => {
    f.put("run.sh", "echo\n", 0o755)
    f.git("add", "-A")
    f.git("commit", "-qm", "run")
    for (let i = 0; i < 120; i++) sparse(`more/${i}`, 9 * MB)
    f.put("run.sh", "echo 2\n")
    fs.rmSync(f.at("a.txt"))
    fs.symlinkSync("b.txt", f.at("link"))
    const { tree } = await f.start()
    const rows = f.git("ls-tree", "-r", tree).trim().split("\n")
    expect(rows.map((row) => `${row.slice(0, 6)} ${row.split("\t")[1]}`)).toEqual([
      "100644 b.txt",
      "120000 link",
      "100755 run.sh",
    ])
    expect(f.git("show", `${tree}:run.sh`)).toBe("echo 2\n")
  })

  test("a file first staged since, then past the total, stays and does not stop the rest", async () => {
    const { n } = await f.start()
    f.put("db.bin", "v0\n")
    f.git("add", "db.bin")
    sparse("db.bin", 201 * MB)
    f.put("a.txt", "agent\n")
    await f.end()
    await f.back(n)
    expect([fs.statSync(f.at("db.bin")).size, f.read("a.txt")]).toEqual([201 * MB, "a0\n"])
  })

  test("a snapshot from before the limit: its large files come back if gone or small now, undo returns, the rest stays", async () => {
    const { n, notes = "", ref } = await f.start()
    for (const name of ["gone.bin", "small.bin", "here.bin"]) f.put(name, noise)
    f.git("add", "-A")
    const tree = f.git("write-tree").trim()
    f.git("rm", "-q", "--cached", "gone.bin", "small.bin", "here.bin")
    const said = `rove checkpoint ${n} notes=${notes} 2026-01-01T00:00:00.000Z`
    f.git("update-ref", ref, f.git("commit-tree", tree, "-p", "HEAD", "-p", notes, "-m", said).trim())
    fs.rmSync(f.at("gone.bin"))
    f.put("small.bin", "tiny\n")
    fs.appendFileSync(f.at("here.bin"), "since\n")
    const sizes = () =>
      ["gone.bin", "small.bin", "here.bin"].map((name) => fs.existsSync(f.at(name)) && fs.statSync(f.at(name)).size)
    const { undo } = await f.back(n, { who: undefined })
    expect(sizes()).toEqual([noise.length, noise.length, noise.length + 6])
    await f.undo(undo.n)
    expect(sizes()).toEqual([false, 5, noise.length + 6])
  })

  test.each([1, 120])("a large file where a folder was does not stop the rest; %i large", async (count) => {
    f.put("data/f.txt", "f0\n")
    f.git("add", "-A")
    f.git("commit", "-qm", "data")
    f.put("data/f.txt", "f1\n")
    const { n } = await f.start()
    fs.rmSync(f.at("data"), { recursive: true })
    f.put("data", noise)
    for (let i = 1; i < count; i++) sparse(`more/${i}`, 9 * MB)
    f.put("a.txt", "agent\n")
    const { n: large } = await f.end()
    await f.back(n)
    expect([fs.statSync(f.at("data")).size, f.read("a.txt")]).toEqual([noise.length, "a0\n"])
    fs.rmSync(f.at("data"))
    f.put("data/f.txt", "since\n")
    await f.back(large)
    expect([f.read("data/f.txt"), f.read("a.txt")]).toEqual(["since\n", "agent\n"])
  })

  test.each(["lost", "damaged"])("a snapshot whose notes are %s: nothing it does not hold is removed", async (how) => {
    f.put("x.bin", noise)
    const { n, ref, tree, notes = "" } = await f.start()
    f.put("x.bin", "tiny\n")
    f.put("a.txt", "agent\n")
    await f.end()
    const empty = f.git("commit-tree", `${tree}`, "-m", "x").trim()
    const mark = how === "lost" ? "" : ` notes=${empty}`
    const args = how === "lost" ? [] : ["-p", empty]
    const made = f.git(
      "commit-tree",
      tree,
      "-p",
      "HEAD",
      ...args,
      "-m",
      `rove checkpoint ${n}${mark} 2026-01-01T00:00:00.000Z`,
    )
    f.git("update-ref", ref, made.trim())
    expect(notes).not.toBe("")
    await f.back(n).catch((err: Error) => expect(err.message).toMatch(/^CHECKPOINT_/))
    expect(f.read("x.bin")).toBe("tiny\n")
  })

  test("a file that grows past the limit between the preview and the write stays", async () => {
    f.put("log.txt", "one\n")
    const { n } = await f.start()
    f.put("log.txt", "two\n")
    f.put("a.txt", "agent\n")
    await f.end()
    const { token } = await f.plan(n)
    f.put("log.txt", noise)
    await f.back(n, { expect: token })
    expect([fs.statSync(f.at("log.txt")).size, f.read("a.txt")]).toEqual([noise.length, "a0\n"])
  })

  test("a file that grows past the limit while files are written stays, and nothing goes back", async () => {
    f.put("log.txt", "one\n")
    const { n } = await f.start()
    f.put("log.txt", "two\n")
    f.put("a.txt", "agent\n")
    await f.end()
    const grow = f.deps(savesUndo, () => f.put("log.txt", noise))
    await expect(f.back(n, {}, grow)).rejects.toThrow("CHECKPOINT_REFUSED: nothing was changed")
    expect([fs.statSync(f.at("log.txt")).size, f.read("a.txt")]).toEqual([noise.length, "agent\n"])
  })

  test("a fork starts without the large new file and with the committed version of a tracked one", async () => {
    f.put("db.bin", "v0\n")
    f.git("add", "db.bin")
    f.git("commit", "-qm", "db")
    sparse("db.bin", 201 * MB)
    f.put("x.bin", noise)
    f.put("small.txt", "small\n")
    const { checkpoint } = await f.save()
    const fork = path.join(path.dirname(f.wt), "fork")
    git(f.repo, "worktree", "add", "-q", fork, "-b", "fork", "feature")
    await layOut(f.deps(), exec, fork, checkpoint)
    expect(
      fs
        .readdirSync(fork)
        .filter((name) => name !== ".git")
        .sort(),
    ).toEqual(["a.txt", "b.txt", "db.bin", "small.txt"])
    expect(fs.readFileSync(path.join(fork, "db.bin"), "utf8")).toBe("v0\n")
    expect(checkpoint.large?.names).toEqual(["db.bin", "x.bin"])
  })

  test("a fork keeps the line endings of a tracked file that was left out", async () => {
    f.git("config", "core.autocrlf", "true")
    for (const name of ["db.txt", "staged.txt"]) f.put(name, "one\r\ntwo\r\n")
    f.git("add", "-A")
    f.git("commit", "-qm", "db")
    f.put("staged.txt", "three\r\n")
    f.git("add", "staged.txt")
    sparse("db.txt", 201 * MB)
    sparse("staged.txt", 202 * MB)
    const { checkpoint } = await f.save()
    const fork = path.join(path.dirname(f.wt), "fork")
    git(f.repo, "worktree", "add", "-q", fork, "-b", "fork", "feature")
    await layOut(f.deps(), exec, fork, checkpoint)
    expect(["db.txt", "staged.txt"].map((name) => fs.readFileSync(path.join(fork, name), "utf8"))).toEqual([
      "one\r\ntwo\r\n",
      "three\r\n",
    ])
  })
})

describe("which files are too much for one snapshot", () => {
  const files = (count: number, mb: number, name = "f") =>
    Array.from({ length: count }, (_, i) => ({ path: `${name}${String(i).padStart(4, "0")}`, size: mb * MB }))

  test("a thousand files of 5 MB: only as many as fit in 200 MB are saved", () => {
    expect(pickLarge(files(1000, 5), [])).toHaveLength(960)
  })

  test("new files give way before changed tracked ones, largest first", () => {
    expect(pickLarge([...files(2, 5, "new"), ...files(1, 8, "newer")], files(1, 190, "db"))).toEqual(["newer0000"])
    expect(pickLarge(files(3, 1), [...files(2, 150, "db"), ...files(1, 2, "src")])).toEqual(["db0000"])
  })
})
