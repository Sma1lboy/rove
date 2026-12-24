import { expect, test } from "bun:test"
import { TaskFeed } from "../src/feeds/feed.ts"
import { steadyNumbers } from "../src/feeds/rows/steady-order.ts"
import { type TasksPatch, applyTasksPatch } from "../src/feeds/tasks-patch.ts"
import type { TaskRow, TasksPayload } from "../src/transport/protocol.ts"

const names = (count: number) => Array.from({ length: count }, (_, i) => `t${i}`)
const listed = (ids: readonly string[]) => ids.map((id, order) => ({ id, title: id, order }) as unknown as TaskRow)
const byOrder = (rows: readonly TaskRow[] = []) =>
  [...rows].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((row) => row.id)
const changedIn = (before: ReadonlyMap<string, number>, after: ReadonlyMap<string, number>) =>
  [...after].filter(([id, n]) => before.get(id) !== n).length

function watch(live: readonly string[], archived: readonly string[]) {
  const state = { live, archived }
  const read = async () =>
    ({ tasks: listed(state.live), archived: listed(state.archived), attention: [], gates: [] }) as TasksPayload
  const feed = new TaskFeed(read)
  const patches: (TasksPatch | null)[] = []
  feed.subscribe((_, patch) => patches.push(patch))
  return { state, feed, patches }
}

for (const count of [800, 3000])
  test(`with ${count} sessions, archiving, moving or adding one sends that one row`, async () => {
    const ids = names(count)
    const { state, feed, patches } = watch(ids, ["old"])
    let page = await feed.refresh()
    const step = async (live: readonly string[], archived: readonly string[]) => {
      Object.assign(state, { live, archived })
      const next = await feed.refresh()
      const patch = patches.at(-1)
      page = applyTasksPatch(page, patch as TasksPatch)
      expect(page.tasks).toEqual(next.tasks)
      expect(byOrder(page.tasks)).toEqual([...live])
      expect(byOrder(page.archived)).toEqual([...archived])
      return [patch?.tasks?.upsert.length ?? 0, patch?.archived?.upsert.length ?? 0]
    }
    const rest = ids.filter((id) => id !== "t5")
    expect(await step(rest, ["t5", "old"])).toEqual([0, 1])
    const last = rest.at(-1) as string
    const moved = [last, ...rest.slice(0, -1)]
    expect(await step(moved, ["t5", "old"])).toEqual([1, 0])
    expect(await step([...moved, "new"], ["t5", "old"])).toEqual([1, 0])
    expect(await step(["t5", ...moved, "new"], ["old"])).toEqual([1, 0])
  })

test("the numbers always rise with the list and stay whole, whatever is moved, added or removed", () => {
  let seed = 7
  const random = (below: number) => {
    seed = (seed * 48_271) % 2_147_483_647
    return seed % below
  }
  let ids = names(60)
  let numbers = steadyNumbers(ids, new Map())
  for (let round = 0; round < 3000; round++) {
    const next = [...ids]
    const kind = random(3)
    if (kind > 0) next.splice(random(next.length), 1)
    if (kind < 2) next.splice(random(next.length + 1), 0, kind === 1 ? `n${round}` : `m${round}`)
    if (kind === 0) next.splice(random(next.length + 1), 0, `k${round}`)
    if (next.length > 80) next.splice(0, 40)
    ids = next.length < 5 ? names(60) : next
    numbers = steadyNumbers(ids, numbers)
    const values = ids.map((id) => numbers.get(id) ?? -1)
    expect(values.every((n, i) => Number.isInteger(n) && n > (values[i - 1] ?? 0) && n < 2 ** 31)).toBe(true)
  }
})

test("adding again and again at one spot runs out of room without renumbering the whole list", () => {
  for (const at of [0, 400, 800]) {
    const ids = names(800)
    let numbers = steadyNumbers(ids, new Map())
    let renumbered = 0
    for (let i = 0; i < 1000; i++) {
      ids.splice(at === 800 ? ids.length : at, 0, `n${i}`)
      const next = steadyNumbers(ids, numbers)
      renumbered += changedIn(numbers, next)
      numbers = next
    }
    expect(renumbered / 1000).toBeLessThan(10)
  }
})
