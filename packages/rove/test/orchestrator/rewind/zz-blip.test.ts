import fs from "node:fs"
import { expect, test } from "vitest"
import { hosts, makeFixture } from "./fixture.ts"

const far = hosts[1]![1]
const LOST = { stdout: "", stderr: "Connection reset by peer", exitCode: 255 }

function chat() {
  const f = makeFixture(hosts[0]![1])
  f.put("dir/old.txt", "old\n")
  f.git("add", "-A")
  f.git("commit", "-qm", "old")
  return f
}
const all = (f: ReturnType<typeof chat>) => {
  const names = [...new Set(f.git("ls-files", "-co", "-z").split("\0").filter(Boolean))].sort()
  return {
    files: names.filter((name) => fs.existsSync(f.at(name))).map((name) => [name, f.read(name), f.mode(name)]),
    staged: f.git("ls-files", "-s"),
    folder: f.mode("dir"),
    branch: [f.git("symbolic-ref", "HEAD"), f.git("rev-parse", "HEAD")],
  }
}
async function one(step: number, ran: boolean) {
  const f = chat()
  try {
    const { n } = await f.start()
    f.put("a.txt", "staged\n")
    f.git("add", "a.txt")
    f.put("a.txt", "agent\n", 0o600)
    f.put("b.txt", "b0\n", 0o755)
    f.put("dir/old.txt", "staged old\n")
    f.git("add", "dir/old.txt")
    f.put("dir/old.txt", "new\n")
    fs.chmodSync(f.at("dir"), 0o700)
    await f.end()
    const before = all(f)
    let runs = 0
    let what = ""
    const host = Object.create(far) as typeof far
    host.run = async (argv, opts) => {
      if (runs++ !== step) return far.run(argv, opts)
      what = argv.join(" ").replace(/\s+/g, " ").slice(0, 150)
      if (ran) await far.run(argv, opts)
      return LOST
    }
    const got = await f.back(n, {}, f.deps(), host).catch((err: unknown) => String(err).split("\n")[0] ?? "")
    const total = runs
    const wrong: string[] = []
    const same = (now: ReturnType<typeof all>) =>
      (Object.keys(before) as (keyof typeof before)[]).filter((key) => JSON.stringify(now[key]) !== JSON.stringify(before[key]))
    if (typeof got === "string") {
      const left = same(all(f))
      if (left.length > 0) wrong.push(`failed but changed ${left}`)
    } else {
      await f.undo(got.undo.n)
      const now = all(f)
      for (const key of same(now)) wrong.push(`undo lost ${key}: ${JSON.stringify(before[key])} -> ${JSON.stringify(now[key])}`)
    }
    return { total, what, got: typeof got === "string" ? got : "worked", wrong }
  } finally {
    f.clean()
  }
}
test("one answer lost, then the connection is back", { timeout: 1_800_000 }, async () => {
  const { total } = await one(-1, false)
  const bad: string[] = []
  for (const ran of [false, true])
    for (let step = 0; step < total; step++) {
      const { what, got, wrong } = await one(step, ran)
      if (wrong.length > 0) bad.push(`step ${step} ${ran ? "ran, answer lost" : "never ran"}: ${got} | ${what}\n     ${wrong.join("\n     ")}`)
    }
  console.log(`BLIP ${total} commands, ${bad.length} of ${total * 2} wrong`)
  for (const line of bad) console.log(`BLIP ${line}`)
  expect(bad).toEqual([])
})
