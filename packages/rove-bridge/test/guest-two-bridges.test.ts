import { afterEach, expect, test } from "bun:test"
import { mkdirSync } from "node:fs"
import { cleanUp, connect, parts, setup } from "./guest-harness.ts"

afterEach(cleanUp)

const titles = { t1: "Fix login", t2: "Other" }

test("a link stopped in one client is cut in the client that made it, and stays stopped", async () => {
  const { make, ports } = setup(titles)
  const web = make()
  const link = parts((await web.share("t1")).link)
  const port = ports.get(link.get("code") ?? "") ?? 0
  const guest = connect(port, link.get("token") ?? "")
  expect(await guest.opened).toBe(true)

  const desktop = make()
  expect(desktop.stop("t1")).toBe(true)
  expect(await connect(port, link.get("token") ?? "").opened).toBe(false)
  expect(await guest.closed).toBe(4401)

  await web.share("t2")
  expect(
    make()
      .list()
      .map((share) => share.taskId),
  ).toEqual(["t2"])
})

test("links made in two clients are both kept, and each client lists both", async () => {
  const { make } = setup(titles)
  const [web, desktop] = [make(), make()]
  await web.share("t1")
  await desktop.share("t2")
  for (const client of [web, desktop, make()]) expect(client.list().map((share) => share.taskId)).toEqual(["t1", "t2"])
})

test("a new link made in another client ends the old one and is not ended with it", async () => {
  const { make, ports } = setup(titles)
  const [web, desktop] = [make(), make()]
  const old = parts((await web.share("t1")).link)
  const guest = connect(ports.get(old.get("code") ?? "") ?? 0, old.get("token") ?? "")
  expect(await guest.opened).toBe(true)

  const fresh = parts((await desktop.share("t1")).link)
  expect(await guest.closed).toBe(4401)
  expect(web.list()).toHaveLength(1)
  const next = connect(ports.get(fresh.get("code") ?? "") ?? 0, fresh.get("token") ?? "")
  expect(await next.opened).toBe(true)
})

test("stopping cuts the guest even when the file cannot be changed", async () => {
  const { make, path, ports } = setup(titles)
  const web = make()
  const link = parts((await web.share("t1")).link)
  const guest = connect(ports.get(link.get("code") ?? "") ?? 0, link.get("token") ?? "")
  expect(await guest.opened).toBe(true)
  mkdirSync(`${path}.lock`)
  expect(() => web.stop("t1")).toThrow()
  expect(await guest.closed).toBe(4401)
})
