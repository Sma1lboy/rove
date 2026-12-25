import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { hashFiles } from "@sma1lboy/rove-core/orchestrator/worktree/rewind/git-read.ts"
import { layOut } from "@sma1lboy/rove-core/orchestrator/worktree/rewind/lay-out.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { type Fixture, git, hosts, makeFixture } from "./fixture.ts"

vi.setConfig({ testTimeout: 60_000 })
let f: Fixture
afterEach(() => {
  expect(f.leftovers()).toEqual([])
  f.clean()
})

describe.each(hosts)("bytes and permissions on %s", (_where, exec) => {
  beforeEach(() => {
    f = makeFixture(exec)
  })
  const wide = (text: string) =>
    Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]).toString("latin1")
  const attributes = (text: string) => () => f.put(".gitattributes", text)

  test.each<[string, () => unknown, string, string]>([
    ["text=auto", attributes("* text=auto\n"), "one\r\ntwo\r\n", "one\r\ntwo\r\nthree\r\n"],
    ["autocrlf=input", () => f.git("config", "core.autocrlf", "input"), "one\r\ntwo\r\n", "one\r\n2\r\n"],
    ["autocrlf=true, a file without CR", () => f.git("config", "core.autocrlf", "true"), "one\n", "one\ntwo\n"],
    ["mixed line endings", attributes("* text=auto\n"), "one\r\ntwo\n", "one\ntwo\r\n3\n"],
    ["eol=crlf", attributes("* text eol=crlf\n"), "one\ntwo\n", "one\r\ntwo\n3\n"],
    ["an encoding", attributes("f text working-tree-encoding=UTF-16LE-BOM eol=lf\n"), wide("a\n"), wide("a\r\nb\n")],
    ["ident", attributes("f ident\n"), "$Id: kept $\n", "$Id: kept $\nmore\n"],
  ])("%s: going back and undoing return every byte", async (_name, setup, before, after) => {
    setup()
    f.put("f", Buffer.from(before, "latin1"))
    const { n } = await f.start()
    f.put("f", Buffer.from(after, "latin1"))
    await f.end()
    const { undo } = await f.back(n)
    expect(f.bytes("f")).toBe(before)
    await f.undo(undo.n)
    expect(f.bytes("f")).toBe(after)
  })

  test("a filter that keeps the length is noticed, and its smudge side never runs", async () => {
    f.put(".gitattributes", "*.up filter=up\n")
    f.git("config", "filter.up.clean", "tr a-z A-Z")
    f.git("config", "filter.up.smudge", `touch ${f.top}/ran; cat`)
    f.put("x.up", "Secret One\n")
    const { n } = await f.start()
    f.put("x.up", "Secret Two\n")
    await f.end()
    const { undo } = await f.back(n)
    expect(f.read("x.up")).toBe("Secret One\n")
    await f.undo(undo.n)
    expect(f.read("x.up")).toBe("Secret Two\n")
    expect(fs.existsSync(path.join(f.top, "ran"))).toBe(false)
  })

  const localLfs = () => {
    const clean = path.join(f.top, "clean.sh")
    const store = path.join(f.repo, ".git/lfs/objects")
    fs.writeFileSync(
      clean,
      `t=$(mktemp); cat > "$t"; id=$(${process.execPath} -e 'process.stdout.write(require("crypto").createHash("sha256").update(require("fs").readFileSync(process.argv[1])).digest("hex"))' "$t")
r=\${id#??}; d=${store}/\${id%"$r"}/\${r%"\${r#??}"}; mkdir -p "$d"; cp "$t" "$d/$id"; rm "$t"
printf 'version https://git-lfs.github.com/spec/v1\\noid sha256:%s\\nsize %s\\n' "$id" "$(($(wc -c < "$d/$id")))"\n`,
    )
    f.put(".gitattributes", "*.bin filter=lfs\n")
    f.git("config", "filter.lfs.clean", `sh ${clean}`)
    f.git("config", "filter.lfs.smudge", `touch ${f.top}/ran; cat`)
    return store
  }

  test("large files come from the local store; one that is not there stays and is listed", async () => {
    const store = localLfs()
    f.put("x.bin", "x".repeat(5000))
    f.put("y.bin", "old y".repeat(900))
    const { n } = await f.start()
    f.put("x.bin", "z".repeat(6000))
    f.put("y.bin", "new y".repeat(700))
    await f.end()
    const id = createHash("sha256").update("old y".repeat(900)).digest("hex")
    fs.rmSync(path.join(store, id.slice(0, 2), id.slice(2, 4), id))

    const { files } = await f.plan(n)
    expect(files.map((file) => [file.path, file.owner, file.reverts])).toEqual([
      ["x.bin", "mine", true],
      ["y.bin", "missing", false],
    ])
    const { undo } = await f.back(n)
    expect(f.read("x.bin")).toBe("x".repeat(5000))
    expect(f.read("y.bin")).toBe("new y".repeat(700))
    fs.rmSync(store, { recursive: true })
    await f.undo(undo.n)
    expect(f.read("x.bin")).toBe("z".repeat(6000))
    expect(fs.existsSync(path.join(f.top, "ran"))).toBe(false)
  })

  test("a fork gets the staged large file from the local store when the one on disk was left out", async () => {
    const store = localLfs()
    f.put("x.bin", "x".repeat(5000))
    f.git("add", "-A")
    f.git("commit", "-qm", "lfs")
    f.put("x.bin", "z".repeat(6000))
    f.git("add", "x.bin")
    fs.truncateSync(f.at("x.bin"), 201 * 1024 * 1024)
    const { checkpoint } = await f.save()
    expect(checkpoint.large?.names).toEqual(["x.bin"])
    const fork = path.join(path.dirname(f.wt), "fork")
    const laidOut = async () => {
      git(f.repo, "-c", "filter.lfs.smudge=cat", "worktree", "add", "-q", fork, "-B", "fork", "feature")
      await layOut(f.deps(), exec, fork, checkpoint)
      const text = fs.readFileSync(path.join(fork, "x.bin"), "utf8")
      git(f.repo, "worktree", "remove", "--force", fork)
      return text
    }
    expect(await laidOut()).toBe("z".repeat(6000))
    fs.rmSync(store, { recursive: true })
    expect(await laidOut()).toMatch(/^version .*\noid sha256:\w+\nsize 6000\n$/)
  })

  test("permissions of files and folders come back both ways", async () => {
    f.put("key.txt", "k0\n", 0o600)
    f.put("run.sh", "r0\n", 0o700)
    f.put("private/deep/x", "x0\n", 0o640)
    fs.chmodSync(f.at("private"), 0o700)
    const { n } = await f.start()
    f.put("key.txt", "k1\n", 0o444)
    f.put("run.sh", "r1\n", 0o755)
    fs.rmSync(f.at("private"), { recursive: true })
    f.put("mine/y", "y\n", 0o600)
    fs.chmodSync(f.at("mine"), 0o711)
    await f.end()
    const { undo } = await f.back(n)
    expect(["key.txt", "run.sh", "private/deep/x", "private"].map(f.mode)).toEqual(["600", "700", "640", "700"])
    await f.undo(undo.n)
    expect(["key.txt", "run.sh", "mine/y", "mine"].map(f.mode)).toEqual(["444", "755", "600", "711"])
    expect(fs.existsSync(f.at("private"))).toBe(false)
  })

  test("a link that cannot be stored leaves every other name its own hash", async () => {
    const blob = (text: string) => createHash("sha1").update(`blob ${text.length}\0${text}`).digest("hex")
    const folder = (text: string) => path.join(f.repo, ".git/objects", blob(text).slice(0, 2))
    const target = ["nowhere", "elsewhere", "gone"].find((name) => !fs.existsSync(folder(name))) ?? ""
    fs.symlinkSync(target, f.at("first"))
    fs.symlinkSync("a.txt", f.at("second"))
    f.put("x", "x\n")
    f.put("y", "yy\n")
    fs.writeFileSync(folder(target), "")
    const found = await hashFiles({ deps: f.deps(), exec, cwd: f.wt }, ["first", "x", "second", "y"])
    expect(found).toEqual(["?", blob("x\n"), blob("a.txt"), blob("yy\n")])
  })

  test("odd names, links and folders that became links", async () => {
    const odd = ["-n", "new\nline", "tab\tx", 'quo"te', "sp ace ", ":(top)x", "*", "é", "back\\slash", "a=b", "$(x)"]
    f.put("docs/a.md", "a\n")
    fs.symlinkSync("a.txt", f.at("ln"))
    const { n } = await f.start()
    for (const name of odd) f.put(name, "x\n", 0o600)
    fs.rmSync(f.at("docs"), { recursive: true })
    fs.mkdirSync(path.join(f.top, "far"))
    fs.writeFileSync(path.join(f.top, "far/a.md"), "outside\n")
    fs.symlinkSync(path.join(f.top, "far"), f.at("docs"))
    fs.rmSync(f.at("ln"))
    f.put("ln", "now a file\n")
    await f.end()
    const { undo } = await f.back(n)
    expect(odd.filter((name) => fs.existsSync(f.at(name)))).toEqual([])
    expect([f.read("docs/a.md"), fs.lstatSync(f.at("docs")).isDirectory(), fs.readlinkSync(f.at("ln"))]).toEqual([
      "a\n",
      true,
      "a.txt",
    ])
    await f.undo(undo.n)
    expect(odd.filter((name) => f.read(name) !== "x\n" || f.mode(name) !== "600")).toEqual([])
    expect([fs.readlinkSync(f.at("docs")), f.read("ln")]).toEqual([path.join(f.top, "far"), "now a file\n"])
    expect(fs.readFileSync(path.join(f.top, "far/a.md"), "utf8")).toBe("outside\n")
  })
})
