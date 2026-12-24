import { afterEach, describe, expect, test } from "bun:test"
import { chmodSync, readFileSync, statSync } from "node:fs"
import { dirname } from "node:path"
import { SPACE_LIMITS, type SpaceActor } from "@sma1lboy/rove-mod-sdk/contract"
import { AREA_OPS } from "../src/ops/index.ts"
import { OPS } from "../src/transport/protocol.ts"
import { SPACE, cleanUpSpaces, conflict, spaceSetup } from "./space-harness.ts"

afterEach(cleanUpSpaces)

const OWNER: SpaceActor = { role: "owner", by: { kind: "owner", id: "mac", name: "Mac" } }
const DAY = 24 * 60 * 60 * 1000
const put = (key: string, value: unknown = 1) => ({ space: SPACE, writes: [{ key, value }] })
async function until(done: () => boolean): Promise<void> {
  while (!done()) await Bun.sleep(5)
}

describe("what a guest of a space may do", () => {
  test("each role gets its own requests and nothing else the owner's page can ask", async () => {
    const { make, share, enter, calls } = spaceSetup()
    make()
    const owners = [
      ...OPS,
      ...Object.keys(AREA_OPS),
      "space.list",
      "space.versions",
      "space.restore",
      "space.allow",
      "space.check",
      "space.links",
      "space.links.list",
      "space.share",
      "space.unshare",
      "space.answer",
      "space.clearShared",
      "constructor",
      "__proto__",
    ].filter((op) => op !== "hello")
    const [viewing, operating] = [await enter(await share("view"), "Bo"), await enter(await share("operate"), "Ann")]
    calls.length = 0
    for (const op of owners)
      for (const guest of [viewing, operating])
        expect((await guest.request(op, { space: SPACE })).error?.code, op).toBe("FORBIDDEN")
    for (const op of ["space.write", "space.run"])
      expect((await viewing.request(op, { ...put("a"), job: "cut" })).error?.code, op).toBe("FORBIDDEN")
    expect(calls).toEqual([])
    expect((await operating.request("space.write", put("a"))).ok).toBe(true)
    expect((await operating.request("space.run", { job: "cut", params: { v: "1" } })).ok).toBe(true)
  })

  test("the link decides the space, the role and who it was, whatever the page sends", async () => {
    const { make, share, enter, calls } = spaceSetup()
    const links = make()
    const guest = await enter(await share("operate"), "  Ann\u202e \n Lee  ")
    const id = links.list(SPACE).links[0]?.id
    calls.length = 0
    const lie = { actor: OWNER, confirmed: true }
    await guest.request("space.write", { ...put("a"), ...lie })
    await guest.request("space.run", { job: "cut", params: {}, ...lie })
    await guest.request("space.file", { version: 4, path: "index.html", ...lie })
    const actor: SpaceActor = { role: "operate", by: { kind: "guest", id: `${id}#1`, name: "Ann Lee" } }
    expect(calls).toEqual([
      ["space.write", { space: SPACE, actor, writes: [{ key: "a", value: 1 }] }],
      ["space.run", { space: SPACE, actor, job: "cut", params: {} }],
      ["space.file", { space: SPACE, actor, version: 4, path: "index.html" }],
    ])
    expect((await guest.request("space.open", { space: "other/one" })).error?.code).toBe("SPACE_FORBIDDEN")
    expect((await guest.request("space.write", put("ext/npm"))).error?.code).toBe("SPACE_FORBIDDEN")
    expect(calls).toHaveLength(3)
  })

  test("somebody who comes back keeps their number, and nobody can take another's", async () => {
    const { make, share, enter } = spaceSetup()
    const links = make()
    const link = await share("operate")
    type Joined = { me: { id: string; name: string; role: string }; ticket: string }
    const join = async (args: Record<string, unknown>) =>
      (await (await enter(link)).request("space.join", args)).result as Joined
    const ann = await join({ name: "Ann" })
    const bo = await join({ name: "Bo" })
    expect([ann.me.id.split("#")[1], bo.me.id.split("#")[1]]).toEqual(["1", "2"])
    expect(await join({ name: "Anna", ticket: ann.ticket })).toMatchObject({ me: { id: ann.me.id, name: "Anna" } })
    const forged = await join({ name: "Mallory", ticket: `1.${bo.ticket.split(".")[1]}` })
    expect(forged.me.id.split("#")[1]).toBe("3")
    const guest = await enter(link, "Cy")
    const renamed = (await guest.request("space.join", { name: "Dee" })).result as Joined
    expect(renamed.me).toMatchObject({ id: expect.stringMatching(/#4$/), name: "Dee" })
    links.close()
    make().connected()
    expect((await join({ name: "Eve" })).me.id.split("#")[1]).toBe("5")
    const nobody = await enter(link)
    expect((await nobody.request("space.write", put("a"))).error?.code).toBe("SPACE_FORBIDDEN")
  })

  test("errors carry what the page needs, and never what went wrong inside this computer", async () => {
    const { make, share, enter, answers, calls } = spaceSetup()
    make()
    const guest = await enter(await share("operate"), "Ann")
    const rows = [{ key: "a", value: 2, rev: 7 }]
    answers["space.write"] = () => {
      throw conflict(rows)
    }
    expect((await guest.request("space.write", put("a"))).error).toMatchObject({ code: "SPACE_CONFLICT", rows })
    answers["space.write"] = () => {
      throw new Error("ENOENT /Users/me/.rove/data.db")
    }
    answers["space.run"] = () => ({ state: "confirm", text: "Run it?", mayAllow: true })
    expect((await guest.request("space.run", { job: "cut" })).error?.code).toBe("SPACE_FORBIDDEN")
    await guest.request("space.report", { version: 4, ok: false, errors: ["<script>"] })
    expect(calls.at(-1)).toMatchObject(["space.report", { ok: false, errors: [] }])
    const { error } = await guest.request("space.write", put("a"))
    expect(error?.code).toBe("INTERNAL")
    expect(JSON.stringify(error)).not.toContain("/Users")
  })
})

describe("what a guest of a space sees", () => {
  test("the good version, no errors from this computer, and changes from the moment it was opened", async () => {
    const { make, share, enter, info } = spaceSetup()
    const links = make()
    const link = await share("operate")
    const [ann, bo, idle] = [await enter(link, "Ann"), await enter(link, "Bo"), await enter(link)]
    for (const guest of [ann, bo]) {
      const opened = await guest.request("space.open", { space: SPACE })
      expect(opened.result).toMatchObject({
        info: { version: 4, good: 4 },
        sessions: [{ id: "t1" }],
        runs: [{ id: "r1" }],
      })
      expect(JSON.stringify(opened)).not.toContain("/Users")
    }
    await ann.request("space.write", put("a", "hi"))
    await until(() => bo.pushed.length === 1)
    expect(bo.pushed[0]).toMatchObject({
      event: "space.data",
      data: { space: SPACE, rev: 1, changes: [{ key: "a", value: "hi", by: { kind: "guest", name: "Ann" } }] },
    })
    const other = { ...info, space: "local.other/secret", title: "Secret" }
    links.hear({ channel: "spaces", said: { spaces: [other, info] } })
    links.hear({ channel: "space.data", said: { space: other.space, rev: 9, changes: [] } })
    links.hear({ channel: "space.sessions", said: { space: SPACE, sessions: [] } })
    const failed = {
      id: "r1",
      job: "cut",
      by: OWNER.by,
      state: "failed",
      at: 1,
      error: "no folder /Users/me/app",
    } as const
    links.hear({ channel: "space.runs", said: { space: SPACE, run: failed } })
    await until(() => bo.pushed.length === 4)
    expect(JSON.stringify(bo.pushed)).not.toMatch(/Secret|\/Users/)
    await bo.request("space.close")
    await ann.request("space.write", put("a", "later"))
    await bo.request("hello")
    expect(bo.pushed).toHaveLength(4)
    expect(idle.pushed).toEqual([])
  })

  test("a change made while the space is being opened comes after the answer", async () => {
    const { make, share, enter, answers } = spaceSetup()
    const links = make()
    const guest = await enter(await share("view"))
    const open = answers["space.open"]
    answers["space.open"] = (asked) => {
      const opened = open?.(asked)
      links.hear({ channel: "space.data", said: { space: SPACE, rev: 1, changes: [] } })
      return opened
    }
    const order: string[] = []
    guest.ws.addEventListener("message", (ev) => order.push(JSON.parse(String(ev.data)).event ?? "answer"))
    await guest.request("space.open", { space: SPACE })
    await until(() => order.length === 2)
    expect(order).toEqual(["answer", "space.data"])
  })
})

describe("opening and closing", () => {
  const change = (rev: number) => ({ channel: "space.data", said: { space: SPACE, rev, changes: [] } }) as const
  const revs = (pushed: { data: unknown }[]) => pushed.map(({ data }) => (data as { rev: number }).rev)

  test("a second open that fails loses no change and leaves the first one open", async () => {
    const { make, share, enter, answers } = spaceSetup()
    const links = make()
    const guest = await enter(await share("view"))
    await guest.request("space.open")
    const open = answers["space.open"]
    answers["space.open"] = () => {
      links.hear(change(1))
      throw new Error("busy")
    }
    expect((await guest.request("space.open")).ok).toBe(false)
    let asked = 0
    answers["space.open"] = (args) => {
      if (++asked === 2) throw new Error("busy")
      return open?.(args)
    }
    const both = await Promise.all([guest.request("space.open"), guest.request("space.open")])
    expect(both.map(({ ok }) => ok)).toEqual([true, false])
    await Bun.sleep(5)
    links.hear(change(2))
    await until(() => guest.pushed.length === 2)
    expect(revs(guest.pushed)).toEqual([1, 2])
  })

  test("with two opens on their way, a change waits for the second answer", async () => {
    const { make, share, enter, answers } = spaceSetup()
    const links = make()
    const guest = await enter(await share("view"))
    const [second, go] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
    const open = answers["space.open"]
    let asked = 0
    answers["space.open"] = async (args) => {
      if (++asked === 2) {
        second.resolve()
        await go.promise
      }
      return open?.(args)
    }
    const both = [guest.request("space.open"), guest.request("space.open")]
    await Promise.all([both[0], second.promise])
    await Bun.sleep(5)
    links.hear(change(1))
    await guest.request("hello")
    expect(guest.pushed).toEqual([])
    go.resolve()
    await both[1]
    await until(() => guest.pushed.length === 1)
  })

  test("closing while it opens leaves it closed", async () => {
    const { make, share, enter, answers } = spaceSetup()
    const links = make()
    const guest = await enter(await share("view"))
    const [asked, go] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
    const open = answers["space.open"]
    answers["space.open"] = async (args) => {
      asked.resolve()
      await go.promise
      return open?.(args)
    }
    const opening = guest.request("space.open")
    await asked.promise
    links.hear(change(1))
    await guest.request("space.close")
    go.resolve()
    await opening
    await Bun.sleep(5)
    links.hear(change(2))
    await guest.request("hello")
    expect(guest.pushed).toEqual([])
  })

  test("reads of one link go to the daemon one at a time, and each file of a version once", async () => {
    const { make, share, enter, answers, calls, clock } = spaceSetup()
    make()
    const [guest, other] = [await enter(await share("view")), await enter(await share("operate"))]
    let [now, most] = [0, 0]
    answers["space.file"] = async () => {
      most = Math.max(most, ++now)
      await Bun.sleep(1)
      now--
      return { size: 1, base64: "x".repeat(20 * 1024 * 1024) }
    }
    const files = await Promise.all(
      [1, 2, 3, 1, 2, 3].map((n) => guest.request("space.file", { version: 4, path: `${n}.js` })),
    )
    expect(files.every((answer) => answer.ok)).toBe(true)
    expect(most).toBe(1)
    expect(calls.filter(([name]) => name === "space.file")).toHaveLength(3)
    let read = 6
    for (; read < 50; read++) if (!(await guest.request("space.file", { version: 4, path: "1.js" })).ok) break
    expect(read).toBe(7)
    expect((await other.request("space.open")).ok).toBe(true)
    clock.now += 60_000
    expect((await guest.request("space.open")).ok).toBe(true)
  })
})

describe("how much a guest may write", () => {
  test("five a second each and twenty a link, over every connection and name; reading goes on", async () => {
    const { make, share, enter, clock } = spaceSetup()
    make()
    const link = await share("operate")
    const first = await enter(link)
    const { ticket } = (await first.request("space.join", { name: "Ann" })).result as { ticket: string }
    clock.now += 1000
    for (let i = 0; i < 5; i++) expect((await first.request("space.write", put("a", i))).ok).toBe(true)
    const again = await enter(link)
    await again.request("space.join", { name: "Somebody else", ticket })
    const refused = (await again.request("space.write", put("a", 9))).error
    expect(refused).toMatchObject({ code: "SPACE_SLOW_DOWN", retryMs: 1000 })
    expect((await again.request("space.run", { job: "cut" })).error?.code).toBe("SPACE_SLOW_DOWN")
    expect((await again.request("space.open", { space: SPACE })).ok).toBe(true)

    const others = await Promise.all(["Bo", "Cy", "Di", "Ed"].map((name) => enter(link, name)))
    const written = await Promise.all(
      others.flatMap((guest) => [1, 2, 3, 4, 5].map(() => guest.request("space.write", put("a")))),
    )
    expect(written.filter(({ ok }) => ok)).toHaveLength(15)
    clock.now += 1000
    expect((await again.request("space.write", put("a", 9))).ok).toBe(true)
  })

  test("3000 an hour and 20 MB a day for one link; the other link is counted apart", async () => {
    const { make, share, enter, clock, answers } = spaceSetup()
    make()
    answers["space.write"] = () => ({ rev: 1, changes: [] })
    const [link, other] = [await share("operate"), await share("view")]
    const guest = await enter(link, "Ann")
    clock.now += 1000
    let written = 0
    for (let i = 0; i < 700; i++) {
      const five = await Promise.all([0, 1, 2, 3, 4].map(() => guest.request("space.write", put("a"))))
      written += five.filter(({ ok }) => ok).length
      if (five.some(({ ok }) => !ok)) break
      clock.now += 1000
    }
    expect(written).toBe(SPACE_LIMITS.linkWritesPerHour)
    expect((await (await enter(other)).request("space.join", { name: "Bo" })).ok).toBe(true)

    clock.now += DAY
    const big = {
      space: SPACE,
      writes: Array.from({ length: 50 }, (_, i) => ({ key: `k${i}`, value: "x".repeat(30_000) })),
    }
    let batches = 0
    for (; batches < 20; batches++) {
      clock.now += 1000
      if (!(await guest.request("space.write", big)).ok) break
    }
    expect(batches).toBe(13)
  })

  test("every write of a batch counts toward the day, however small it is", async () => {
    const { make, share, enter, clock, answers } = spaceSetup()
    make()
    answers["space.write"] = () => ({ rev: 1, changes: [] })
    const guest = await enter(await share("operate"), "Ann")
    const small = { space: SPACE, writes: Array.from({ length: 100 }, (_, i) => ({ key: `k${i + 100}`, value: 1 })) }
    let batches = 0
    for (; batches < 2000; batches++) {
      if (batches % 5 === 0) clock.now += 1000
      if (!(await guest.request("space.write", small)).ok) break
    }
    expect(batches).toBe(Math.floor(SPACE_LIMITS.linkBytesPerDay / (100 * (4 + 1 + 200))))
  })

  test("a link gives out 300 new numbers an hour; those who were there still come back and write", async () => {
    const { make, share, enter, clock } = spaceSetup()
    make()
    const link = await share("operate")
    const join = async (args: Record<string, unknown>) => {
      const guest = await enter(link)
      const answer = await guest.request("space.join", args)
      guest.ws.close()
      return answer
    }
    const { ticket } = (await join({ name: "Ann" })).result as { ticket: string }
    let joined = 1
    for (; joined < 1000; joined++) if (!(await join({ name: "x" })).ok) break
    expect(joined).toBe(SPACE_LIMITS.linkJoinsPerHour)
    const back = await enter(link)
    expect((await back.request("space.join", { name: "Ann", ticket })).ok).toBe(true)
    expect((await back.request("space.write", put("a"))).ok).toBe(true)
    clock.now += 60 * 60 * 1000
    expect((await join({ name: "Bo" })).ok).toBe(true)
  })

  test("a ticket is worth nothing on another link", async () => {
    const { make, share, enter } = spaceSetup()
    make()
    const [view, operate] = [await share("view"), await share("operate")]
    const joined = async (link: URLSearchParams, args: Record<string, unknown>) =>
      (await (await enter(link)).request("space.join", args)).result as { me: { id: string }; ticket: string }
    const { ticket } = await joined(view, { name: "Ann" })
    await joined(operate, { name: "Bo" })
    expect((await joined(operate, { name: "Ann", ticket })).me.id).toEndWith("#2")
  })
})

describe("the links themselves", () => {
  test("a new link of a role replaces the old one, the daemon knows first, and the file holds no token", async () => {
    const { make, share, enter, told, path } = spaceSetup()
    const links = make()
    const old = await share("operate")
    const guest = await enter(old, "Ann")
    const view = await share("view")
    const link = await share("operate")
    expect(await guest.closed).toBe(4401)
    expect(told.map((live) => live.map(({ role }) => role))).toEqual([
      ["operate"],
      ["operate", "view"],
      ["view", "operate"],
    ])
    expect(links.live()).toEqual(told.at(-1) ?? [])
    expect(statSync(path).mode & 0o777).toBe(0o600)
    const text = readFileSync(path, "utf8")
    for (const url of [old, view, link]) expect(text).not.toContain(url.get("token") ?? "")
    expect(link.get("token")).toMatch(/^space-[\w-]{43}$/)
  })

  test("nothing is shared when the daemon does not take the link or the space is not there", async () => {
    const { make, ports, path } = spaceSetup({ tell: () => Promise.reject(new Error("no daemon")) })
    const links = make()
    await expect(links.share(SPACE, "operate")).rejects.toThrow("no daemon")
    await expect(links.share("local.board/none", "view")).rejects.toMatchObject({ code: "SPACE_NOT_FOUND" })
    expect(links.live()).toEqual([])
    expect(ports.size).toBe(0)
    expect(await Bun.file(path).exists()).toBe(false)
  })

  test("stopping cuts everyone at once, even while the daemon does not answer, and wins over a share on its way", async () => {
    const held = Promise.withResolvers<void>()
    let slow = false
    const { make, share, enter, path } = spaceSetup({ tell: () => (slow ? held.promise : Promise.resolve()) })
    const links = make()
    const [link, view] = [await share("operate"), await share("view")]
    const [guest, other] = [await enter(link, "Ann"), await enter(view)]
    slow = true
    const again = links.share(SPACE, "operate")
    const stopped = links.unshare(SPACE, "operate")
    expect(await guest.closed).toBe(4401)
    held.resolve()
    await again
    expect(await stopped).toEqual({ stopped: true })
    expect(links.live().map(({ role }) => role)).toEqual(["view"])
    expect(readFileSync(path, "utf8")).not.toContain('"operate"')
    expect((await other.request("hello")).ok).toBe(true)
    expect(await links.unshare(SPACE, "operate")).toEqual({ stopped: false })
  })

  test("a link stopped while the file cannot be saved is over; saving is tried again, and the owner is told", async () => {
    const { make, share, enter, path, told } = spaceSetup()
    const links = make()
    const guest = await enter(await share("operate"), "Ann")
    const before = readFileSync(path, "utf8")
    chmodSync(dirname(path), 0o500)
    try {
      await expect(links.unshare(SPACE, "operate")).rejects.toThrow()
      expect(await guest.closed).toBe(4401)
      expect(told.at(-1)).toEqual([])
      expect(readFileSync(path, "utf8")).toBe(before)
      await expect(links.unshare(SPACE, "operate")).rejects.toThrow()
    } finally {
      chmodSync(dirname(path), 0o700)
    }
    expect(await links.unshare(SPACE, "operate")).toEqual({ stopped: false })
    expect(readFileSync(path, "utf8")).toBe("[]\n")
  })

  test("a new link that cannot be saved leaves the old one as it was", async () => {
    const { make, share, enter, path, told, ports } = spaceSetup()
    const links = make()
    const guest = await enter(await share("operate"), "Ann")
    const [link] = links.live()
    chmodSync(dirname(path), 0o500)
    try {
      await expect(links.share(SPACE, "operate")).rejects.toThrow()
    } finally {
      chmodSync(dirname(path), 0o700)
    }
    expect(told.at(-1)).toEqual([link as NonNullable<typeof link>])
    expect(ports.size).toBe(1)
    expect((await guest.request("space.write", put("a"))).ok).toBe(true)
  })

  test("after a restart links open once the daemon knows them; after a daemon restart guests come back in", async () => {
    const { make, share, enter, ports } = spaceSetup()
    const before = make()
    const link = await share("view")
    before.close()
    ports.clear()
    const links = make()
    expect(links.live()).toHaveLength(1)
    expect(ports.size).toBe(0)
    links.connected()
    const guest = await enter(link)
    expect((await guest.request("space.open", { space: SPACE })).ok).toBe(true)
    links.connected()
    expect(await guest.closed).toBe(1012)
    expect((await (await enter(link)).request("space.open", { space: SPACE })).ok).toBe(true)
  })

  test("a link nobody opens for 30 days ends; one that is opened, or still open, goes on", async () => {
    const { make, share, enter, clock, told } = spaceSetup()
    const links = make()
    const [view, operate] = [await share("view"), await share("operate")]
    clock.now += 29 * DAY
    const guest = await enter(view)
    await guest.request("space.open", { space: SPACE })
    expect(links.list(SPACE).links.map(({ openedAt }) => openedAt)).toEqual([clock.now, null])
    clock.now += DAY
    expect(await enter(operate).then((late) => late.opened)).toBe(false)
    await links.sweep()
    expect(told.at(-1)?.map(({ role }) => role)).toEqual(["view"])
    expect(await enter(operate).then((late) => late.opened)).toBe(false)
    clock.now += 31 * DAY
    await links.sweep()
    expect((await guest.request("hello")).ok).toBe(true)
    guest.ws.close()
    await guest.closed
    clock.now += 31 * DAY
    links.close()
    expect(make().live()).toEqual([])
  })
})
