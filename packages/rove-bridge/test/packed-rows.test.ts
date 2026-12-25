import { afterEach, expect, test } from "bun:test"
import { type PackedRows, putTogether } from "../src/feeds/packed/rows.ts"
import type { TaskRow, TasksPayload } from "../src/transport/protocol.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

const row = (n: number) =>
  ({
    id: `T-${n}`,
    title: `private title ${n}`,
    label: `private label ${n}`,
    notes: n % 2 ? `private note ${n}` : undefined,
    branch: `private-branch-${n}`,
    baseRef: `private-base-${n}`,
    engine: n % 2 ? { id: "claude", name: `private engine ${n}` } : null,
    changes:
      n % 4
        ? { added: n, deleted: 1, head: `private head ${n}` }
        : { unreadable: true, ...(n % 8 ? {} : { noRepo: true }) },
    repo: "/work/payments-api",
    status: "running",
    activity: null,
    pr:
      n % 3
        ? null
        : {
            number: n,
            title: `private pull request ${n}`,
            baseRef: "private-base",
            lifecycle: "open",
            checkState: "ok",
            addedLater: `private field ${n}`,
          },
    addedLater: `private field ${n}`,
  }) as unknown as TaskRow

const inside = ({ packed }: PackedRows) => new TextDecoder().decode(Bun.gunzipSync(Buffer.from(packed.gz, "base64")))

test("a client that says it can unpack gets the rows compressed, with everything people wrote left outside", async () => {
  const h = start()
  const tasks = Array.from({ length: 200 }, (_, n) => row(n))
  h.setRows({ tasks, attention: [], gates: [], archived: tasks.slice(0, 100) })
  await h.feed.refresh()
  const c = await connect(h.url, AUTH)
  const as = async (op: string, args = {}) => (await c.call(op, args)).result
  for (const [op, args] of [
    ["tasks.subscribe", { patches: true, archived: "later" }],
    ["tasks.subscribe", {}],
    ["tasks.archived", {}],
  ] as const) {
    const plain = (await as(op, args)) as TasksPayload
    const reply = (await as(op, { ...args, packed: true })) as PackedRows & Record<string, unknown>
    const { packed, ...rest } = reply
    const text = inside(reply)
    expect(text).not.toContain("private")
    expect(Buffer.byteLength(text)).toBe(packed.size)
    expect({ ...rest, ...putTogether(JSON.parse(text), packed.words) } as unknown).toEqual(plain)
    expect(JSON.stringify(reply).length).toBeLessThan(JSON.stringify(plain).length / 1.3)
  }
})

test("a short list is sent as it is", async () => {
  const h = start()
  h.setRows({ tasks: [row(1)], attention: [], gates: [] })
  await h.feed.refresh()
  const c = await connect(h.url, AUTH)
  const reply = (await c.call("tasks.subscribe", { packed: true })).result as TasksPayload
  expect(reply.tasks[0]?.id).toBe("T-1")
})
