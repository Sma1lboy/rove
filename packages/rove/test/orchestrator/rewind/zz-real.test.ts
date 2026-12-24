import { spawnSync } from "node:child_process"
import fs from "node:fs"
import { expect, test } from "vitest"
import { hosts, makeFixture } from "./fixture.ts"
import { ssh } from "./zz-ssh.ts"

const ROUNDS = 10
const cut = () => {
  const under = (pid: string): string[] => spawnSync("pgrep", ["-P", pid], { encoding: "utf8" }).stdout.split("\n").filter(Boolean)
  const sessions = under(fs.readFileSync("/tmp/far/pid", "utf8").trim())
  const kids = [...sessions, ...sessions.flatMap(under)]
  if (kids.length > 0) spawnSync("sudo", ["-n", "kill", "-KILL", ...kids])
}
test("the connection is cut while the staging area is copied, then is back", { timeout: 900_000 }, async () => {
  const bad: string[] = []
  let lost = 0
  for (let round = 0; round < ROUNDS; round++) {
    const f = makeFixture(hosts[0]![1])
    f.put("dir/old.txt", "old\n")
    f.git("add", "-A")
    f.git("commit", "-qm", "old")
    const { n } = await f.start()
    f.put("a.txt", "staged only\n")
    f.git("add", "a.txt")
    const blob = f.git("rev-parse", ":a.txt").trim()
    f.put("a.txt", "agent\n")
    await f.end()
    const state = async () => ({
      files: ["a.txt", "dir/old.txt"].map((name) => [name, f.read(name)]),
      staged: f.git("ls-files", "-s"),
      branch: f.git("symbolic-ref", "HEAD") + f.git("rev-parse", "HEAD"),
      records: (await f.list()).slice(0, 2).map((c) => [c.n, c.commit]),
    })
    const before = await state()
    let done = false
    const host = Object.create(ssh) as typeof ssh
    host.run = async (argv, opts) => {
      if (done || !/cp\W+-p\W.*rove-ckpt-index/s.test(argv.join(" "))) return ssh.run(argv, opts)
      done = true
      let answered = false
      const out = ssh.run(argv, opts).finally(() => {
        answered = true
      })
      while (!answered) {
        cut()
        await new Promise((next) => setTimeout(next, 1))
      }
      const result = await out
      if (result.exitCode === 255) lost++
      return result
    }
    const got = await f.back(n, {}, f.deps(), host).catch((err: unknown) => String(err).split("\n")[0] ?? "")
    while ((await ssh.run(["true"])).exitCode !== 0) await new Promise((next) => setTimeout(next, 50))
    if (typeof got !== "string") await f.undo(got.undo.n)
    const now = await state()
    const differ = (Object.keys(before) as (keyof typeof before)[]).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(now[key]))
    if (differ.length > 0) {
      const kept = spawnSync("git", ["cat-file", "-e", blob], { cwd: f.wt }).status === 0
      bad.push(`round ${round}: ${typeof got === "string" ? got : "said it worked"}; ${differ.map((key) => `${key} ${JSON.stringify(before[key])} -> ${JSON.stringify(now[key])}`).join("; ")}; staged text still in git's store: ${kept}`)
    }
    f.clean()
  }
  console.log(`REAL ${ROUNDS} rounds, answer lost in ${lost}, state differs in ${bad.length}`)
  for (const line of bad.slice(0, 3)) console.log(`REAL ${line}`)
  expect(bad).toEqual([])
})
