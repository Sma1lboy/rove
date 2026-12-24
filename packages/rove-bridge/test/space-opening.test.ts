import { afterEach, describe, expect, test } from "bun:test"
import { SPACE, cleanUpSpaces, spaceSetup, until } from "./space-harness.ts"

afterEach(cleanUpSpaces)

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
