import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { createInterface } from "node:readline"
import { fileURLToPath } from "node:url"
import { type Fixture, git, hosts, makeFixture, savesResult } from "./fixture.ts"

const [rounds = 10, onHost = 0] = process.argv.slice(2).map(Number)
const names = ["a.txt", "b.txt", "d/x", "d/y", "e/f/g", "new.txt", "d/new", "out.gen", "d/out.gen", "free.txt"]
const f = makeFixture(hosts[onHost]?.[1] as never)
const shaOf = (content: string | Buffer) =>
  createHash("sha1")
    .update(`blob ${Buffer.byteLength(content)}\0`)
    .update(content)
    .digest("hex")

function onDisk(dir: string, into: Set<string>): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) onDisk(file, into)
    else if (entry.isFile() && entry.name !== ".git") into.add(shaOf(fs.readFileSync(file)))
  }
}

function everywhere(fixture: Fixture, aside: readonly string[]): Set<string> {
  const found = new Set<string>()
  onDisk(fixture.wt, found)
  for (const file of aside) found.add(shaOf(fs.readFileSync(file)))
  const refs = git(fixture.wt, "for-each-ref", "--format=%(objectname)", "refs/rove/checkpoints").trim()
  const listed = refs ? git(fixture.wt, "rev-list", "--objects", "--no-object-names", ...refs.split("\n")) : ""
  for (const sha of listed.split("\n")) found.add(sha)
  for (const row of git(fixture.wt, "ls-files", "-s").split("\n")) found.add(row.split(" ")[1] ?? "")
  return found
}

const someone = spawn(process.execPath, [fileURLToPath(new URL("./meddler.ts", import.meta.url)), f.wt], {
  stdio: ["pipe", "pipe", "inherit"],
})
const answers = createInterface({ input: someone.stdout })[Symbol.asyncIterator]()
const tell = (go: boolean, pause = 0) => someone.stdin.write(`${JSON.stringify({ go, paths: names, pause })}\n`)
const tally = {
  rounds: 0,
  ops: 0,
  written: 0,
  wentBack: 0,
  refused: 0,
  putBack: 0,
  failed: 0,
  aside: 0,
  lost: [] as string[],
}

const noSpace = () => {
  throw new Error("no space")
}

const bothSeen = () => Math.min(tally.written, tally.wentBack) > 0
for (let round = 0; round < rounds || (!bothSeen() && round < rounds * 10); round++) {
  tally.rounds = round + 1
  f.put(".gitignore", "")
  for (const name of ["a.txt", "d/x", "e/f/g", "out.gen"]) {
    fs.rmSync(f.at(name), { recursive: true, force: true })
    f.put(name, `before ${round} ${name}\n`)
  }
  const { n } = await f.start()
  for (const name of ["a.txt", "d/x", "new.txt", "d/new"]) f.put(name, `agent ${round} ${name}\n`)
  for (const name of ["e/f/g", "out.gen"]) fs.rmSync(f.at(name), { force: true })
  f.put(".gitignore", "*.gen\n")
  if (round % 2 === 0) f.git("add", "-A")
  await f.end()
  tell(true, [6, 60, 300, 900][round % 4])
  let aside: readonly string[] = []
  try {
    const done = await f.back(n, {}, round % 4 === 3 ? f.deps(savesResult, noSpace) : f.deps())
    tally.wentBack++
    aside = done.aside ?? []
    if (round % 3 === 0) aside = [...aside, ...((await f.undo(done.undo.n)).aside ?? [])]
  } catch (err) {
    const why = String(err)
    aside = [...why.matchAll(/kept in (.+?)(?:;|$)/g)].flatMap((hit) => (hit[1] ?? "").split(", "))
    if (/CHECKPOINT_REFUSED: nothing was changed/.test(why)) tally.refused++
    else if (/no space; every file was put back/.test(why)) tally.putBack++
    else {
      tally.failed++
      if (tally.failed <= 5) console.error(round, why)
    }
  }
  tell(false)
  const { live, staged, ops } = JSON.parse(String((await answers.next()).value)) as {
    live: string[]
    staged: string[]
    ops: number
  }
  const found = everywhere(f, aside)
  for (const content of [...live, ...staged])
    if (!found.has(shaOf(content))) tally.lost.push(`${round} ${staged.includes(content) ? "staged" : ""} ${content}`)
  tally.ops += ops
  tally.written += live.length + staged.length
  tally.aside += aside.length
}
someone.stdin.end()
f.clean()
console.log(JSON.stringify(tally))
