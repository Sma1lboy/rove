import { expect, test } from "bun:test"
import { packRows } from "../../rove-bridge/src/feeds/packed/pack.ts"
import type { TasksPayload } from "../../rove-bridge/src/transport/protocol.ts"
import { askRows } from "../src/relay/ask-rows.ts"

const rows = Array.from({ length: 300 }, (_, n) => ({
  id: `T-${n}`,
  title: `title ${n}`,
  workspace: `/work/tree-${n}`,
}))
const snapshot = { rev: 4, tasks: rows, attention: [] } as unknown as TasksPayload
const ARGS = { patches: true }

function client(reply: (args: Record<string, unknown>, push: (event: string, data: unknown) => void) => unknown) {
  const handlers = new Map<string, Set<(data: unknown) => void>>()
  const asked: Record<string, unknown>[] = []
  const push = (event: string, data: unknown) => {
    for (const handler of handlers.get(event) ?? []) handler(data)
  }
  const it = {
    on(event: string, handler: (data: unknown) => void) {
      const all = handlers.get(event) ?? new Set()
      handlers.set(event, all.add(handler))
      return () => void all.delete(handler)
    },
    request: async (_: string, args: Record<string, unknown> = {}) => {
      asked.push(args)
      return reply(args, push)
    },
  }
  return { it: it as never, asked, left: () => [...handlers.values()].reduce((n, all) => n + all.size, 0) }
}
const pack = () => packRows(snapshot)

test("changes that arrive while the list is packed or unpacked are in the list that comes out", async () => {
  const patch = (rev: number, title: string) => ({
    from: rev,
    rev: rev + 1,
    tasks: {
      upsert: [{ ...rows[0], title }],
      remove: ["T-1"],
      order: rows.map((r) => r.id).filter((id) => id !== "T-1"),
    },
  })
  const c = client(async (_, push) => {
    push("tasks.patch", patch(3, "too old"))
    push("tasks.patch", patch(4, "while packing"))
    const reply = await pack()
    queueMicrotask(() => push("tasks.patch", patch(5, "while unpacking")))
    return reply
  })
  const got = await askRows<TasksPayload>(c.it, "tasks.subscribe", ARGS)
  expect(got.rev).toBe(6)
  expect(got.tasks).toHaveLength(299)
  expect(got.tasks[0]?.title).toBe("while unpacking")
  expect(c.asked).toEqual([{ patches: true, packed: true }])
  expect(c.left()).toBe(0)
})

test("a computer that does not know packed lists answers as before", async () => {
  const c = client(() => snapshot)
  expect(await askRows<TasksPayload>(c.it, "tasks.subscribe", ARGS)).toEqual(snapshot)
})

test("a list that cannot be unpacked is asked for again as it is, and so are the next ones", async () => {
  const c = client(async (args) => {
    const reply = (await pack()) as { packed: { size: number } }
    return args.packed ? { ...reply, packed: { ...reply.packed, size: 100 } } : snapshot
  })
  expect(await askRows<TasksPayload>(c.it, "tasks.subscribe", ARGS)).toEqual(snapshot)
  await askRows<TasksPayload>(c.it, "tasks.subscribe", ARGS)
  expect(c.asked).toEqual([{ patches: true, packed: true }, ARGS, ARGS])
  expect(c.left()).toBe(0)
})
