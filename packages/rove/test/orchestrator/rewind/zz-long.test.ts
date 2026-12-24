import fs from "node:fs"
import { afterEach, expect, test } from "vitest"
import { type Fixture, hosts, makeFixture } from "./fixture.ts"
import { seen, ssh } from "./zz-ssh.ts"

const label = process.env.LABEL ?? "?"
let all: Fixture[] = []
afterEach(() => {
  for (const f of all) f.clean()
})
async function chat(turns: number): Promise<{ f: Fixture; n: number }> {
  const f = makeFixture(hosts[0]![1])
  all.push(f)
  f.put("dir/old.txt", "old\n")
  const { n } = await f.start()
  for (let i = 0; i < turns; i++) {
    f.put("dir/old.txt", `turn ${i}\n`)
    await f.end()
    if (i < turns - 1) await f.start()
  }
  fs.chmodSync(f.at("dir"), 0o700)
  f.put("dir/old.txt", "last\n")
  await f.end()
  return { f, n }
}
test.each([
  [1, 15],
  [1, 60],
  [3, 5],
  [3, 15],
  [3, 60],
])("%i sessions with %i turns", { timeout: 1_200_000 }, async (sessions, turns) => {
  all = []
  const chats = await Promise.all(Array.from({ length: sessions }, () => chat(turns)))
  const count = (await chats[0]!.f.list()).length
  const failed: string[] = []
  const times: number[] = []
  let tried = 0
  Object.assign(seen, { most: 0, refused: 0, dropped: 0 })
  for (let round = 0; round < 5; round++) {
    const from = performance.now()
    await Promise.all(
      chats.map(async ({ f, n }, i) => {
        tried++
        const got = await f.back(n, {}, f.deps(), ssh).catch((err: unknown) => String(err).split("\n")[0] ?? "failed")
        if (typeof got === "string") {
          failed.push(`${i}: ${got.slice(0, 160)}`)
          if (f.read("dir/old.txt") !== "last\n") failed.push(`${i}: FILES CHANGED AFTER A FAILURE`)
          return
        }
        if (f.read("dir/old.txt") !== "old\n" || f.mode("dir") !== "755") failed.push(`${i}: WRONG FILES`)
        await f.undo(got.undo.n)
      }),
    )
    times.push(Math.round(performance.now() - from))
  }
  console.log(`LONG ${label} ${sessions} sessions, ${count} checkpoints each: went wrong ${failed.length} of ${tried}, most ssh at once ${seen.most}, sessions refused ${seen.refused}, commands lost ${seen.dropped}, ms per round ${times}`)
  for (const one of failed) console.log(`LONG   ${one}`)
  if (label === "after") expect([failed, seen.refused]).toEqual([[], 0])
})
