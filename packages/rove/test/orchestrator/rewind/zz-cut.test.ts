import { spawnSync } from "node:child_process"
import fs from "node:fs"
import { afterEach, expect, test } from "vitest"
import { makeFixture } from "./fixture.ts"
import { ssh } from "./zz-ssh.ts"

const f = makeFixture(ssh)
afterEach(() => f.clean())
const LOST = { stdout: "", stderr: "connection lost", exitCode: 255 }
const cut = () => {
  const mine = fs.readFileSync("/tmp/far/pid", "utf8").trim()
  const under = (pid: string): string[] =>
    spawnSync("pgrep", ["-P", pid], { encoding: "utf8" })
      .stdout.split("\n")
      .filter(Boolean)
  const sessions = under(mine)
  const kids = [...sessions, ...sessions.flatMap(under)]
  return kids.length > 0 ? spawnSync("sudo", ["-n", "kill", "-KILL", ...kids]).status : 1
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

test("a real connection cut during a rewind", { timeout: 3_000_000 }, async () => {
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
  let before = all()
  let lost = 0

  const cutAt = (step: number, wait: number, stays: boolean) => {
    let [runs, hit] = [0, 0]
    let dead = false
    const host = Object.create(ssh) as typeof ssh
    host.run = async (argv, opts) => {
      if (dead) return LOST
      const mine = runs++ === step
      trips.push(`${runs - 1}: ${argv.join(" ").slice(-160).replace(/\n/g, " ")}`)
      const out = ssh.run(argv, opts)
      if (mine) void out.then((result) => result.exitCode === 255 && lost++)
      if (mine)
        setTimeout(() => {
          dead = stays
          if (cut() === 0) hit++
        }, wait)
      return out
    }
    return { host, runs: () => runs, hit: () => hit }
  }
  const whole = cutAt(-1, 0, false)
  const { undo } = await f.back(n, {}, f.deps(), whole.host)
  let after = all()
  await f.undo(undo.n)
  expect([all(), after === before]).toEqual([before, false])

  const wrong: string[] = []
  const differ = (was: string, now: string) => {
    const [a, b] = [JSON.parse(was), JSON.parse(now)] as [unknown[], unknown[]]
    return ["files", "staged", "dir", "head"].flatMap((name, i) => (JSON.stringify(a[i]) === JSON.stringify(b[i]) ? [] : [`${name}: ${JSON.stringify(a[i])} -> ${JSON.stringify(b[i])}`])).join(" ;; ")
  }
  const trips: string[] = []
  const seen: Record<string, number> = {}
  let cuts = 0
  console.log(`START ${whole.runs()} trips`)
  for (const stays of [false, true])
    for (const wait of stays ? [2, 10] : [2, 5, 10, 20])
      for (let step = 0; step < whole.runs(); step++) {
        const at = `${stays ? "stays down" : "back at once"} ${wait}ms step ${step}`
        console.log(`AT ${at}`)
        const one = cutAt(step, wait, stays)
        const failed = await f.back(n, {}, f.deps(), one.host).then(
          () => "",
          (err: unknown) => String(err),
        )
        await new Promise((next) => setTimeout(next, 60))
        cuts += one.hit()
        while ((await ssh.run(["true"])).exitCode !== 0) await new Promise((next) => setTimeout(next, 50))
        await f.plan(n)
        const settled = all()
        const where = settled === after ? "after" : settled === before ? "before" : "MIXED"
        const kind = `${where}, ${failed ? "said it failed" : "said it worked"}`
        seen[kind] = (seen[kind] ?? 0) + 1
        const again = await f.back(n)
        const known = where === "after" ? !failed || again.already === true : where === "before" && failed !== ""
        if (!known || all() !== after || f.leftovers().some((name) => name.includes("rewind")))
          wrong.push(`${at}: ${kind} ${failed} leftovers ${f.leftovers()}`)
        await f.undo(again.undo.n)
        const undone = all()
        if (undone !== before) {
          wrong.push(`${at}: undo ${differ(before, undone)} ;; then ${kind} ;; list ${(await f.list()).slice(-4).map((c) => `${c.n}${c.kind ?? ""}`)} ;; trips ${trips.slice(-one.runs()).join(" || ")}`)
          before = undone
        }
      }
  console.log(`CUT trips ${whole.runs()} cuts that hit ${cuts} trips answered with a lost connection ${lost} ${JSON.stringify(seen)} wrong ${wrong.length}`)
  console.log(wrong.map((line) => `WRONG ${line}`).join("\n"))
  expect(wrong).toEqual([])
})
