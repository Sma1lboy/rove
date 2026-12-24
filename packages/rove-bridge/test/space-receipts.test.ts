import { afterEach, expect, test } from "bun:test"
import { Backlog, Receipts } from "../src/auth/spaces/receipts.ts"
import { cleanUpSpaces, spaceSetup, until } from "./space-harness.ts"

afterEach(cleanUpSpaces)

const MB = 1024 * 1024
const file = (n: number) => ({ version: 4, path: `${n}.js` })
const free = async (backlog: { room(): Promise<void> }) => {
  let done = false
  void backlog.room().then(() => {
    done = true
  })
  await Bun.sleep(2)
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
  expect(await free(guest)).toBe(false)
  await until(() => late() === 1)
  await Bun.sleep(30)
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
  expect(await free(guest)).toBe(false)
  expect(await free(link)).toBe(false)
  guest.got(2)
  expect(await free(link)).toBe(true)
})

test("a guest who leaves gives back exactly what was on its way", async () => {
  const { link, guest, late } = counted(600)
  const other = new Receipts(link, () => {})
  guest.sent(1, MB / 2)
  guest.sent(2, MB / 2)
  expect(await free(link)).toBe(false)
  guest.close()
  guest.close()
  guest.got(1)
  other.sent(1, MB - 1)
  expect(await free(link)).toBe(true)
  other.sent(2, 1)
  expect(await free(link)).toBe(false)
  other.close()
  await Bun.sleep(700)
  expect(late()).toBe(0)
})

test("receipts for small answers do not put off the one that is missing", async () => {
  const { guest, late } = counted(60)
  guest.sent(1, 1024)
  for (let id = 2; id < 8; id++) {
    guest.sent(id, 1)
    await Bun.sleep(15)
    guest.got(id)
  }
  expect(late()).toBe(1)
})

test("a large answer has longer to arrive", async () => {
  const { guest, late } = counted(40)
  guest.sent(1, 16 * MB)
  await Bun.sleep(80)
  expect(late()).toBe(0)
  await until(() => late() === 1)
})

test("others on the link wait a sixth of the time for a silent guest, who still cannot read more", async () => {
  const { link, guest, late } = counted(300)
  guest.sent(1, MB)
  expect(await free(link)).toBe(false)
  await link.room()
  expect(late()).toBe(0)
  expect(await free(guest)).toBe(false)
  guest.got(1)
  expect(await free(guest)).toBe(true)
  const other = new Receipts(link, () => {})
  other.sent(1, MB - 1)
  expect(await free(link)).toBe(true)
  other.sent(2, 1)
  expect(await free(link)).toBe(false)
  other.close()
})

test("an id can be used again only after its receipt, and any number the page may send can be one", async () => {
  const { make, share, enter, answers } = spaceSetup()
  make()
  answers["space.file"] = () => ({ size: 1, base64: "x" })
  const guest = await enter(await share("view"), undefined, false)
  const answered: { id: number; ok: boolean }[] = []
  guest.ws.addEventListener("message", (ev) => answered.push(JSON.parse(String(ev.data))))
  const send = (id: number, op: string, args: object) => guest.ws.send(JSON.stringify({ id, op, args }))
  send(-5, "space.file", file(1))
  send(-5, "space.file", file(1))
  await until(() => answered.length === 2)
  send(9, "space.got", { id: -5 })
  await until(() => answered.length === 3)
  send(-5, "space.file", file(1))
  await until(() => answered.length === 4)
  expect(answered.map(({ ok }) => ok)).toEqual([true, false, true, true])
})
