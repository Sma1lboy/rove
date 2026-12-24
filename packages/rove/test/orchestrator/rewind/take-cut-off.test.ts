import fs from "node:fs"
import path from "node:path"
import { LocalExecHost, RemoteExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { takeCheckpoint } from "@sma1lboy/rove-core/orchestrator/worktree/checkpoint.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { type Fixture, TASK, hosts, makeFixture } from "./fixture.ts"

vi.setConfig({ testTimeout: 120_000 })
const LOST = { stdout: "", stderr: "connection lost", exitCode: 255 }
const far = hosts[1]?.[1] as RemoteExecHost
const local = new LocalExecHost()
let f: Fixture
beforeEach(() => {
  f = makeFixture(far)
})
afterEach(() => f.clean())

const mine = () => [f.read("a.txt"), f.read("new.txt"), f.git("ls-files", "-s"), f.git("status", "--porcelain")]
const change = (n: number) => {
  f.put("a.txt", `staged ${n}\n`)
  f.git("add", "a.txt")
  f.put("a.txt", `agent ${n}\n`)
  f.put("new.txt", `agent ${n}\n`)
}

function cutAtGit(last: number) {
  const bin = path.join(f.top, "bin")
  const [count, dead] = [path.join(f.top, "count"), path.join(f.top, "dead")]
  fs.mkdirSync(bin, { recursive: true })
  fs.rmSync(dead, { force: true })
  fs.writeFileSync(count, "")
  const real = process.env.PATH ?? ""
  const shim = `#!/bin/sh
printf x >> "${count}"
if [ -e "${dead}" ] || [ "$(wc -c < "${count}")" -gt ${last} ]; then : > "${dead}"; exit 255; fi
PATH='${real}' exec git "$@"
`
  fs.writeFileSync(path.join(bin, "git"), shim, { mode: 0o755 })
  const host = new RemoteExecHost(
    { host: "h", user: "u", auth: { kind: "key" }, controlPath: "/nowhere" },
    () => LOST,
    async (argv) => {
      if (fs.existsSync(dead)) return LOST
      const out = await local.run(["sh", "-c", argv.at(-1) ?? ""], { cwd: "/", env: { PATH: `${bin}:${real}` } })
      return fs.existsSync(dead) ? { ...LOST, stdout: out.stdout.slice(0, out.stdout.length / 2) } : out
    },
  )
  return { host, count: () => fs.statSync(count).size }
}

const take = (host: RemoteExecHost) => takeCheckpoint(f.deps(), host, f.wt, TASK, {})

test("cut off at any Git command, a checkpoint is saved whole or not at all, and the next one works", async () => {
  change(0)
  const whole = cutAtGit(Number.MAX_SAFE_INTEGER)
  await take(whole.host)
  const steps = whole.count()
  expect(steps).toBeGreaterThan(10)

  const wrong: string[] = []
  for (let step = 0; step < steps; step++) {
    change(step + 1)
    const before = JSON.stringify(mine())
    const had = (await f.list()).length
    const failed = await take(cutAtGit(step).host).then(
      () => false,
      () => true,
    )
    const listed = await f.list()
    if (!failed && listed.length !== had + 1) wrong.push(`${step}: said it was saved, but it was not`)
    if (listed.length > had + 1) wrong.push(`${step}: saved more than once`)
    if (JSON.stringify(mine()) !== before) wrong.push(`${step}: the work or the staging area changed`)
    for (const { commit, notes } of listed.slice(had)) {
      const text = f.git("show", `${commit}:a.txt`, `${notes}:staged/a.txt`)
      if (text !== `agent ${step + 1}\nstaged ${step + 1}\n`) wrong.push(`${step}: half saved: ${text}`)
      f.git("cat-file", "-e", `${notes}:there`)
    }
    const { checkpoint } = await take(far)
    if (f.git("show", `${checkpoint.commit}:a.txt`) !== `agent ${step + 1}\n`) wrong.push(`${step}: next one`)
  }
  expect(wrong).toEqual([])
})
