/** @jsxImportSource @opentui/react */
import { expect, test } from "bun:test"
import type { TabStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import type { HeldItem, HeldQueue } from "../../src/tui-react/workspace/queued/held-queue"
import { QueuedLine } from "../../src/tui-react/workspace/queued/queued-line"
import { type RenderHandle, act, isolateHome, renderComponent, settle, waitForFrameText } from "./harness"

isolateHome()

const item = (n: number, waits: HeldItem["waits"], extra: Partial<HeldItem> = {}): HeldItem => ({
  id: `q-${n}`,
  taskId: "T1",
  tabId: "tab-1",
  text: `message ${n}`,
  expectReport: false,
  at: n,
  waits,
  ...extra,
})
const status = (kind: TabStatus["kind"], queue?: string): TabStatus => ({
  kind,
  since: 0,
  alive: true,
  restored: false,
  tracked: true,
  ...(queue === undefined ? {} : { queue }),
})

function fake(items: readonly HeldItem[]) {
  const calls: string[] = []
  const state = { items, down: false, reads: 0 }
  const queue: HeldQueue = {
    list: async () => {
      state.reads++
      if (state.down) throw new Error("offline")
      return { items: state.items }
    },
    edit: async (id, text) => {
      calls.push(`edit ${id} ${text}`)
      return { edited: true }
    },
    cancel: async (id) => {
      calls.push(`cancel ${id}`)
      state.items = state.items.filter((held) => held.id !== id)
      return { cancelled: true }
    },
    send: async (id) => {
      calls.push(`send ${id}`)
      return { sending: true }
    },
  }
  return { queue, state, calls }
}

const mount = (queue: HeldQueue, now: TabStatus | undefined) =>
  renderComponent(<QueuedLine taskId="T1" tabId="tab-1" queue={queue} status={now} pollMs={20} />, {
    width: 100,
    height: 30,
    providers: { dialog: true, kv: true, notifications: true },
  })

async function until(check: () => boolean | Promise<boolean>) {
  const deadline = Date.now() + 3_000
  while (!(await check())) {
    if (Date.now() >= deadline) throw new Error("condition not met within 3000ms")
    await settle(20)
  }
}

async function click({ frame, mockMouse }: RenderHandle, label: string) {
  const rows = (await waitForFrameText(frame, label)).split("\n")
  const y = rows.findIndex((row) => row.includes(label))
  await act(async () => {
    await mockMouse.click((rows[y] ?? "").indexOf(label) + 1, y)
  })
}

test("the line counts what waits, says what the next one waits for, and keeps a doubtful one apart", async () => {
  const other = { ...item(9, "turn"), tabId: "tab-2" }
  const { queue } = fake([item(1, "unsure"), item(2, "answer"), item(3, "line"), other])
  const line = await mount(queue, status("needs-input", "a"))
  const seen = await waitForFrameText(line.frame, "2 queued · next waits for your answer")
  expect(seen).toContain("1 to check: may have arrived")
})

test("a message is taken back from the list, and another is edited in place", async () => {
  const { queue, calls } = fake([item(1, "turn"), item(2, "line")])
  const line = await mount(queue, status("running", "a"))
  await click(line, "[Show]")
  await click(line, "message 1")
  await click(line, "Take back")
  await waitForFrameText(line.frame, "1 queued")
  expect(calls).toEqual(["cancel q-1"])

  await click(line, "[Show]")
  await click(line, "Edit")
  await waitForFrameText(line.frame, "Edit queued message")
  await act(async () => {
    await line.mockInput.typeText("!")
  })
  await click(line, "[ Save ]")
  await until(() => calls.length === 2)
  expect(calls[1]).toStartWith("edit q-2 ")
  expect(calls[1]).toContain("!")
})

test("one that may have arrived can only be cleared, and Rove's own notice is only shown", async () => {
  const doubtful = await mount(fake([item(1, "unsure")]).queue, status("idle", "a"))
  await click(doubtful, "[Show]")
  const asked = await waitForFrameText(doubtful.frame, "Rove was cut off")
  expect(asked).toContain("Clear")
  expect(asked).not.toContain("Edit")

  const notice = await mount(fake([item(1, "turn", { notice: true })]).queue, status("running", "a"))
  await click(notice, "[Show]")
  const shown = await waitForFrameText(notice.frame, "message 1")
  expect(shown).not.toContain("Take back")
  expect(shown).not.toContain("Edit")
})

test("one behind a quiet turn says why it waits and can be sent, also when another session wrote it", async () => {
  const { queue, calls } = fake([item(1, "quiet", { notice: true })])
  const line = await mount(queue, status("idle", "a"))
  await waitForFrameText(line.frame, "1 queued · session is quiet, turn not reported over")
  await click(line, "[Show]")
  await waitForFrameText(line.frame, "The turn was never reported over")
  await click(line, "Send now")
  await until(() => calls.length === 1)
  expect(calls).toEqual(["send q-1"])
})

test("what a rewind took out of the queue is counted apart and can be cleared", async () => {
  const { queue, calls } = fake([item(1, "aside")])
  const line = await mount(queue, status("idle", "a"))
  expect(await waitForFrameText(line.frame, "1 not sent")).not.toContain("queued")
  await click(line, "[Show]")
  await waitForFrameText(line.frame, "message 1")
  await click(line, "Clear")
  await until(() => calls.length === 1)
  expect(calls).toEqual(["cancel q-1"])
})

test("a queue that cannot be read says so, and comes back by itself", async () => {
  const { queue, state } = fake([item(1, "turn")])
  state.down = true
  const line = await mount(queue, undefined)
  await waitForFrameText(line.frame, "Can't read queued messages")
  state.down = false
  await waitForFrameText(line.frame, "1 queued · next goes in when this turn ends")
})

test("only a daemon that does not announce its queue is asked again and again, and only during a turn", async () => {
  const reads = async (now: TabStatus) => {
    const { queue, state } = fake([])
    await mount(queue, now)
    await act(async () => settle(200))
    return state.reads
  }
  expect(await reads(status("running", ""))).toBe(0)
  expect(await reads(status("idle"))).toBe(1)
  expect(await reads(status("running"))).toBeGreaterThan(2)
})

test("an engine change is quiet while it waits its turn, says what holds it up, and a failed one leaves the line", async () => {
  const restart = { model: "opus" }
  const { queue, state, calls } = fake([item(1, "turn", { restart }), item(2, "line")])
  const line = await mount(queue, status("running"))
  expect(await waitForFrameText(line.frame, "1 queued")).not.toContain("2 queued")
  state.items = [item(1, "commands", { restart, lastError: "commands" })]
  await until(async () => (await line.frame()).includes("switch waits for running commands"))
  state.items = [item(1, "unsure", { restart, lastError: "CANNOT_RESUME" }), item(2, "turn")]
  await until(() => calls.length > 0)
  expect(calls).toEqual(["cancel q-1"])
  expect(await waitForFrameText(line.frame, "1 queued")).not.toContain("to check")
})
