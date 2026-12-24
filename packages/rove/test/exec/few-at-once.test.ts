import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { fewAtOnce } from "@sma1lboy/rove-core/exec/few-at-once.ts"
import { expect, test } from "vitest"

const OK = { stdout: "", stderr: "", exitCode: 0 }

function computer(answer: (argv: readonly string[]) => Promise<typeof OK> = async () => OK) {
  const seen = { open: 0, most: 0, ran: 0 }
  const host = {
    isRemote: true,
    run: async (argv: readonly string[]) => {
      seen.ran++
      seen.most = Math.max(seen.most, ++seen.open)
      try {
        await new Promise((next) => setImmediate(next))
        return await answer(argv)
      } finally {
        seen.open--
      }
    },
  } as unknown as ExecHost
  return { host, seen }
}
const many = (host: ExecHost, count: number) =>
  Array.from({ length: count }, (_, i) => fewAtOnce(host).run(["echo", `${i}`]))

test("everyone asking the same computer shares its four places", async () => {
  const { host, seen } = computer()
  await Promise.all([...many(host, 12), ...many(host, 12), ...many(host, 12)])
  expect(seen).toEqual({ open: 0, most: 4, ran: 36 })
})

test("a busy computer does not hold up another one", async () => {
  let release = () => {}
  const stuck = new Promise<typeof OK>((done) => {
    release = () => done(OK)
  })
  const [busy, free] = [computer(() => stuck), computer()]
  const waiting = many(busy.host, 6)
  await Promise.all(many(free.host, 6))
  expect([busy.seen.ran, free.seen.ran]).toEqual([4, 6])
  release()
  await Promise.all(waiting)
  expect(busy.seen.ran).toBe(6)
})

test("a command that fails gives its place back", async () => {
  const { host, seen } = computer(async ([, n]) => {
    if (Number(n) < 8) throw new Error("connection lost")
    return OK
  })
  const done = await Promise.allSettled(many(host, 12))
  expect(done.map((one) => one.status)).toEqual([...Array(8).fill("rejected"), ...Array(4).fill("fulfilled")])
  expect(seen).toEqual({ open: 0, most: 4, ran: 12 })
})
