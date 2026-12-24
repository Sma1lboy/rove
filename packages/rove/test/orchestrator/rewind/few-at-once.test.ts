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
const [first, second, third] = [makeFixture(host), makeFixture(host), makeFixture(host)]
afterEach(() => {
  for (const f of [first, second, third]) f.clean()
})

async function longChat(f: typeof first): Promise<number> {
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
  return n
}

test(
  "three sessions on one computer saving and going back leave room in the ten sessions its ssh server allows",
  {
    timeout: 120_000,
  },
  async () => {
    const [n, m] = await Promise.all([longChat(first), longChat(second)])
    third.put("new.txt", "new\n")
    most = 0
    await Promise.all([first.back(n), second.back(m), third.save()])
    for (const f of [first, second]) expect([f.read("dir/old.txt"), f.mode("dir")]).toEqual(["old\n", "755"])
    expect((await third.list()).length).toBe(1)
    expect(most).toBeLessThanOrEqual(4)
  },
)
