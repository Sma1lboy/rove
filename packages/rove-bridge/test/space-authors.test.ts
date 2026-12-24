import { afterEach, expect, test } from "bun:test"
import type { SpaceBy, SpaceChange, SpaceSession } from "@sma1lboy/rove-mod-sdk/contract"
import { SPACE, cleanUpSpaces, conflict, spaceSetup, until } from "./space-harness.ts"

afterEach(cleanUpSpaces)

const by = {
  owner: { kind: "owner", id: "device-7", name: "Kitchen Mac" },
  shown: { kind: "agent", id: "t1", name: "Ship" },
  hidden: { kind: "agent", id: "t9", name: "Secret plan" },
  guest: { kind: "guest", id: "l1#2", name: "Bo" },
  mod: { kind: "mod", id: "local.board", name: "Board" },
} as const satisfies Record<string, SpaceBy>
const everyone = Object.values(by)
const nobody = (kind: SpaceBy["kind"]): SpaceBy => ({ kind, id: "", name: "" })
const forGuests = [nobody("owner"), by.shown, nobody("agent"), by.guest, by.mod]
const rows = everyone.map((who, i) => ({ key: `k${i}`, value: i, rev: i + 1, by: who, at: 1 }))
const changes: SpaceChange[] = [...rows, { key: "gone", removed: true, rev: 9, by: by.hidden, at: 1 }]
const session: SpaceSession = { id: "t1", title: "Ship", status: "idle", working: false }
const run = { id: "r1", job: "cut", by: by.owner, state: "started", at: 1 } as const
const authors = (said: unknown) => (said as { by: SpaceBy }[]).map((one) => one.by)

async function opened(data: unknown, sessions: SpaceSession[] = [session]) {
  const setup = spaceSetup()
  const links = setup.make()
  const { info } = setup
  setup.answers["space.open"] = () => ({ info, data, sessions, runs: [run, { ...run, by: by.hidden }], jobs: [] })
  const guest = await setup.enter(await setup.share("operate"), "Ann")
  const { result } = await guest.request("space.open")
  await Bun.sleep(5)
  return { ...setup, links, guest, result: result as { data: Record<string, unknown>; runs: unknown } }
}

test("opening a space: who wrote each row, and who pressed", async () => {
  const whole = await opened({ rev: 9, snapshot: { rev: 9, rows } })
  expect(authors((whole.result.data.snapshot as { rows: unknown }).rows)).toEqual(forGuests)
  expect(authors(whole.result.runs)).toEqual([nobody("owner"), nobody("agent")])
  const since = await opened({ rev: 9, changes })
  expect(authors(since.result.data.changes)).toEqual([...forGuests, nobody("agent")])
  expect(JSON.stringify([whole.result, since.result])).not.toMatch(/Kitchen|device-7|Secret|t9/)
})

test("changes and presses that come later, also when the shown sessions change", async () => {
  const { links, guest } = await opened({ rev: 0, changes: [] })
  const hear = () => links.hear({ channel: "space.data", said: { space: SPACE, rev: 9, changes } })
  hear()
  links.hear({ channel: "space.runs", said: { space: SPACE, run } })
  links.hear({ channel: "space.sessions", said: { space: SPACE, sessions: [] } })
  hear()
  await until(() => guest.pushed.length === 4)
  const [first, pressed, , last] = guest.pushed.map(({ data }) => data as Record<string, unknown>)
  expect(authors(first?.changes)).toEqual([...forGuests, nobody("agent")])
  expect(authors([pressed?.run])).toEqual([nobody("owner")])
  expect(authors(last?.changes)).toEqual([
    nobody("owner"),
    nobody("agent"),
    nobody("agent"),
    by.guest,
    by.mod,
    nobody("agent"),
  ])
})

test("a space that shows no sessions names no agent", async () => {
  const { result } = await opened({ rev: 9, snapshot: { rev: 9, rows } }, [])
  expect(JSON.stringify(result)).not.toMatch(/Ship|"t1"/)
})

test("the rows of a conflict, and what a press answers", async () => {
  const { guest, answers } = await opened({ rev: 0, changes: [] })
  answers["space.write"] = () => {
    throw conflict(rows)
  }
  const { error } = await guest.request("space.write", { writes: [{ key: "k0", value: 1, ifRev: 9 }] })
  expect(authors((error as unknown as { rows: unknown }).rows)).toEqual(forGuests)
  answers["space.run"] = () => ({ state: "started", run: { ...run, error: "the session did not start" } })
  const pressed = await guest.request("space.run", { job: "cut" })
  expect(JSON.stringify(pressed)).not.toContain("Kitchen")
  expect(pressed.result).toMatchObject({ run: { error: "the session did not start" } })
})

test("rows sent back with conflicts count toward what the link may read", async () => {
  const { guest, answers, clock } = await opened({ rev: 0, changes: [] })
  const big = [{ key: "k", value: "x".repeat(30 * 1024 * 1024), rev: 1, by: by.mod, at: 1 }]
  answers["space.write"] = () => {
    throw conflict(big)
  }
  const codes: (string | undefined)[] = []
  for (let i = 0; i < 6; i++) {
    clock.now += 1000
    codes.push((await guest.request("space.write", { writes: [{ key: "k", value: 1, ifRev: 9 }] })).error?.code)
  }
  expect(codes).toEqual([...Array(5).fill("SPACE_CONFLICT"), "SPACE_SLOW_DOWN"])
})

test("a guest whose opening takes too long to keep every change is told to come back", async () => {
  const { links, guest, answers } = await opened({ rev: 0, changes: [] })
  const asked = Promise.withResolvers<void>()
  answers["space.open"] = () => {
    asked.resolve()
    return new Promise(() => {})
  }
  void guest.request("space.open")
  await asked.promise
  for (let rev = 1; rev <= 1001; rev++) links.hear({ channel: "space.data", said: { space: SPACE, rev, changes: [] } })
  expect(await guest.closed).toBe(1012)
})

test("a press names its session only when the space shows it", async () => {
  const { links, guest, answers } = await opened({ rev: 0, changes: [] })
  const said = (session: string) => ({ ...run, session })
  for (const id of ["t1", "t9"]) links.hear({ channel: "space.runs", said: { space: SPACE, run: said(id) } })
  await until(() => guest.pushed.length === 2)
  answers["space.run"] = () => ({ state: "started", run: said("t9") })
  const { result } = await guest.request("space.run", { job: "cut" })
  const runs = [...guest.pushed.map(({ data }) => data), result] as { run: { session?: string } }[]
  expect(runs.map(({ run: { session } }) => session)).toEqual(["t1", undefined, undefined])
})

test("a large change only tells guests to open again, and the opening brings it with a receipt", async () => {
  const { links, guest } = await opened({ rev: 0, changes: [] })
  const change = (size: number) => [{ key: "k", value: "x".repeat(size), rev: 1, by: by.hidden, at: 1 }]
  for (const size of [60_000, 70_000])
    links.hear({ channel: "space.data", said: { space: SPACE, rev: 1, changes: change(size) } })
  await until(() => guest.pushed.length === 2)
  expect(guest.pushed.map(({ event }) => event)).toEqual(["space.data", "space.again"])
  expect(guest.pushed[1]?.data).toEqual({})
})
