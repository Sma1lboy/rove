import { afterEach, expect, test } from "bun:test"
import { Backlog, Receipts } from "../src/auth/spaces/receipts.ts"
import { cleanUpSpaces, spaceSetup } from "./space-harness.ts"

afterEach(cleanUpSpaces)

const MB = 1024 * 1024
const file = (n: number) => ({ version: 4, path: `${n}.js` })
const settled = async (work: Promise<unknown>) => {
  let done = false
  void work.then(() => {
    done = true
  })
  await Bun.sleep(5)
  return done
}

function counted(lateMs = 60_000) {
  const link = new Backlog(MB)
  let late = 0
  const guest = new Receipts(link, () => void late++, lateMs)
  return { link, guest, late: () => late }
}

test("no receipt: reading stops at the limit, and the guest is late once", async () => {
  const { guest, late } = counted(20)
  guest.sent(1, MB)
  expect(await settled(guest.room())).toBe(false)
  await Bun.sleep(40)
  expect(late()).toBe(1)
})

test("receipts that make no sense free nothing and end nothing", async () => {
  const { make, share, enter, answers, calls } = spaceSetup()
  make()
  answers["space.file"] = () => ({ size: 1, base64: "x".repeat(MB) })
  const guest = await enter(await share("view"), undefined, false)
  await guest.request("space.file", file(1))
  const next = guest.request("space.file", file(2))
  for (const id of [undefined, null, "1", -1, 1.5, 2, 99, Number.MAX_SAFE_INTEGER, {}, [1]])
    await guest.request("space.got", { id })
  expect(calls.filter(([name]) => name === "space.file")).toHaveLength(1)
  await guest.request("space.got", { id: 1 })
  expect((await next).ok).toBe(true)
})

test("more receipts than answers give no extra room", async () => {
  const { link, guest } = counted()
  guest.got(1)
  guest.sent(1, MB)
  for (let i = 0; i < 5; i++) guest.got(1)
  guest.sent(2, MB)
  expect(await settled(guest.room())).toBe(false)
  expect(await settled(link.room())).toBe(false)
  guest.got(2)
  expect(await settled(link.room())).toBe(true)
})

test("a guest who leaves gives back exactly what was on its way", async () => {
  const { link, guest, late } = counted(20)
  const other = new Receipts(link, () => {})
  guest.sent(1, MB / 2)
  guest.sent(1, MB / 4)
  guest.sent(2, MB / 4)
  expect(await settled(link.room())).toBe(false)
  guest.close()
  guest.close()
  guest.got(1)
  other.sent(1, MB - 1)
  expect(await settled(link.room())).toBe(true)
  other.sent(2, 1)
  expect(await settled(link.room())).toBe(false)
  await Bun.sleep(40)
  expect(late()).toBe(0)
})
