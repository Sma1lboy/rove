import fs from "node:fs"
import { afterEach, expect, test } from "vitest"
import { hosts, makeFixture } from "./fixture.ts"

const far = hosts[1]![1]
let open = 0
let most = 0
const host = Object.create(far) as typeof far
host.run = async (argv, opts) => {
  most = Math.max(most, ++open)
  try {
    return await far.run(argv, opts)
  } finally {
    open--
  }
}
const f = makeFixture(host)
afterEach(() => f.clean())

test(
  "going back in a long chat leaves room in the ten sessions an ssh server allows",
  {
    timeout: 120_000,
  },
  async () => {
    f.put("dir/old.txt", "old\n")
    const { n } = await f.start()
    for (let i = 0; i < 2; i++) {
      f.put("dir/old.txt", `turn ${i}\n`)
      fs.chmodSync(f.at("dir"), i % 2 ? 0o755 : 0o700)
      await f.end()
      await f.start()
    }
    fs.chmodSync(f.at("dir"), 0o700)
    await f.end()
    most = 0
    await f.plan(n)
    await f.back(n)
    expect([f.read("dir/old.txt"), f.mode("dir")]).toEqual(["old\n", "755"])
    expect(most).toBeLessThanOrEqual(4)
  },
)
