import assert from "node:assert"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { TaskActivityState } from "@sma1lboy/rove-daemon/daemon/contracts/attention-contracts.ts"
import { heldBack } from "@sma1lboy/rove-daemon/daemon/handlers/session/handlers-queue.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { PromptQueue, type QueuedPrompt } from "@sma1lboy/rove-daemon/daemon/stores/prompt-queue.ts"
import { describe, expect, it, vi } from "vitest"

function harness(
  initial: TaskActivityState | undefined,
  opts: { landed?: () => boolean; atMenu?: () => boolean; gated?: boolean } = {},
) {
  const bus = new DaemonEventBus()
  let state = initial
  const pasted: string[] = []
  let gate = Promise.withResolvers<void>()
  let settles = 0
  const queue = new PromptQueue(
    bus,
    () => state,
    async (item: QueuedPrompt) => {
      const blocked = heldBack({ activity: { stateOf: () => state } as never, rowStatus: undefined }, item)
      if (blocked) return blocked
      if (opts.landed && !opts.landed()) return "no-engine"
      if (opts.atMenu?.()) return "awaiting-permission"
      pasted.push(item.text)
      return null
    },
    Date.now,
    () => {
      settles++
      return opts.gated ? gate.promise : Promise.resolve()
    },
  )
  const to = (next: TaskActivityState) => {
    state = next
    bus.publish("engine-state", { taskId: "t", tabId: "tab-1", state: next, at: 0 })
  }
  const quietly = (next: TaskActivityState) => {
    state = next
  }
  const release = () => {
    gate.resolve()
    gate = Promise.withResolvers<void>()
  }
  return { queue, pasted, to, quietly, release, attempts: () => settles }
}

describe("PromptQueue", () => {
  it("lets an idle tab take the prompt now", () => {
    const { queue } = harness("turn_complete")
    expect(queue.add({ taskId: "t", tabId: "tab-1", text: "now" })).toEqual({ queued: false })
    expect(queue.list()).toEqual([])
  })

  it("a prompt set aside is never sent, survives a restart, and goes in again once brought back", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-queue-aside-"))
    const path = join(dir, "queue.json")
    const pasted: string[] = []
    let state: TaskActivityState = "running"
    const open = () => {
      const bus = new DaemonEventBus()
      const deliver = async (item: QueuedPrompt) => {
        pasted.push(item.text)
        return null
      }
      const queue = new PromptQueue(
        bus,
        () => state,
        deliver,
        Date.now,
        async () => {},
        undefined,
        path,
      )
      const to = (next: TaskActivityState) => {
        state = next
        bus.publish("engine-state", { taskId: "t", tabId: "tab-1", state, at: 0 })
      }
      return { queue, to }
    }
    const first = open()
    first.queue.add({ taskId: "t", tabId: "tab-1", text: "mine" })
    first.queue.add({ taskId: "t", tabId: "tab-1", text: "a notice", notice: true })
    const [mine] = first.queue.setAside("t", "tab-1")

    state = "running"
    const second = open()
    expect(second.queue.rows().map((row) => [row.text, row.waits])).toEqual([
      ["mine", "aside"],
      ["a notice", "turn"],
    ])
    second.to("running")
    second.to("turn_complete")
    await vi.waitFor(() => expect(pasted).toEqual(["a notice"]))
    second.queue.bringBack([mine?.id ?? ""])
    second.to("running")
    second.to("turn_complete")
    await vi.waitFor(() => expect(pasted).toEqual(["a notice", "mine"]))
    rmSync(dir, { recursive: true, force: true })
  })

  it("holds a prompt for a running tab until its turn ends, then pastes it once", async () => {
    const { queue, pasted, to } = harness("running")
    expect(queue.add({ taskId: "t", tabId: "tab-1", text: "next" })).toMatchObject({ queued: true, position: 1 })
    to("running")
    expect(pasted).toEqual([])
    to("turn_complete")
    await vi.waitFor(() => expect(queue.list()).toEqual([]))
    to("idle")
    expect(pasted).toEqual(["next"])
  })

  it("sends the next prompt when the turn the last one started ends before its paste is confirmed", async () => {
    const bus = new DaemonEventBus()
    let state: TaskActivityState = "running"
    const pasted: string[] = []
    const confirmed = Promise.withResolvers<null>()
    const queue = new PromptQueue(
      bus,
      () => state,
      (item) => {
        pasted.push(item.text)
        return confirmed.promise
      },
      Date.now,
      async () => {},
    )
    const to = (next: TaskActivityState) => {
      state = next
      bus.publish("engine-state", { taskId: "t", tabId: "tab-1", state: next, at: 0 })
    }
    queue.add({ taskId: "t", tabId: "tab-1", text: "one" })
    to("turn_complete")
    await vi.waitFor(() => expect(pasted).toEqual(["one"]))
    to("running")
    queue.add({ taskId: "t", tabId: "tab-1", text: "two" })
    to("turn_complete")
    confirmed.resolve(null)
    await vi.waitFor(() => expect(pasted).toEqual(["one", "two"]))
  })

  it("never pastes into a permission menu; the turn has to end first", async () => {
    const { queue, pasted, to } = harness("running")
    queue.add({ taskId: "t", tabId: "tab-1", text: "after" })
    to("permission_needed")
    to("running")
    expect(pasted).toEqual([])
    to("turn_complete")
    await vi.waitFor(() => expect(pasted).toEqual(["after"]))
  })

  it("hands nothing over on a Stop that comes straight from a menu", async () => {
    const { queue, pasted, to, attempts } = harness("permission_needed")
    queue.add({ taskId: "t", tabId: "tab-1", text: "after" })
    to("turn_complete")
    expect(attempts()).toBe(0)
    expect(queue.list()).toMatchObject([{ text: "after" }])
    to("running")
    to("turn_complete")
    await vi.waitFor(() => expect(pasted).toEqual(["after"]))
  })

  it("does not paste when the tab is back at a menu by the time the turn end settles", async () => {
    const { queue, pasted, to, quietly, release } = harness("running", { gated: true })
    queue.add({ taskId: "t", tabId: "tab-1", text: "after" })
    to("turn_complete")
    quietly("permission_needed")
    release()
    await vi.waitFor(() => expect(queue.list()).toMatchObject([{ text: "after", lastError: "awaiting-permission" }]))
    expect(pasted).toEqual([])
    to("running")
    to("turn_complete")
    release()
    await vi.waitFor(() => expect(pasted).toEqual(["after"]))
  })

  it("a prompt refused by a menu the engine never reported goes in at the next rest, without a new turn", async () => {
    let atMenu = true
    const { queue, pasted, to } = harness("running", { atMenu: () => atMenu })
    queue.add({ taskId: "t", tabId: "tab-1", text: "after" })
    to("turn_complete")
    await vi.waitFor(() => expect(queue.list()).toMatchObject([{ lastError: "awaiting-permission" }]))
    atMenu = false
    await vi.waitFor(() => {
      to("turn_complete")
      expect(pasted).toEqual(["after"])
    })
  })

  it("hands over one prompt per turn, in order", async () => {
    const { queue, pasted, to } = harness("running")
    queue.add({ taskId: "t", tabId: "tab-1", text: "one" })
    expect(queue.add({ taskId: "t", tabId: "tab-1", text: "two" })).toMatchObject({ position: 2 })
    to("turn_complete")
    await vi.waitFor(() => expect(queue.list()).toHaveLength(1))
    expect(pasted).toEqual(["one"])
    to("running")
    to("turn_complete")
    await vi.waitFor(() => expect(pasted).toEqual(["one", "two"]))
  })

  it("queues behind held prompts even when the tab looks idle", () => {
    const { queue, pasted, quietly } = harness("running")
    queue.add({ taskId: "t", tabId: "tab-1", text: "one" })
    quietly("idle")
    expect(queue.add({ taskId: "t", tabId: "tab-1", text: "two" })).toMatchObject({ queued: true, position: 2 })
    expect(pasted).toEqual([])
  })

  it("keeps a prompt that did not land, with the reason, and drops a cancelled one", async () => {
    const { queue, pasted, to } = harness("running", { landed: () => false })
    const added = queue.add({ taskId: "t", tabId: "tab-1", text: "lost?" })
    to("turn_complete")
    await vi.waitFor(() => expect(queue.list()).toMatchObject([{ text: "lost?", lastError: "no-engine" }]))
    expect(pasted).toEqual([])
    assert(added.queued)
    expect(queue.cancel(added.item.id)).toEqual({ cancelled: true })
    expect(queue.list()).toEqual([])
  })

  it("edits a held prompt in place: same id, same place in line, new text pasted", async () => {
    const { queue, pasted, to } = harness("running")
    const first = queue.add({ taskId: "t", tabId: "tab-1", text: "one" })
    queue.add({ taskId: "t", tabId: "tab-1", text: "two" })
    assert(first.queued)
    expect(queue.edit(first.item.id, "one, fixed")).toMatchObject({ edited: true, item: { id: first.item.id } })
    expect(queue.list().map((i) => i.text)).toEqual(["one, fixed", "two"])
    to("turn_complete")
    await vi.waitFor(() => expect(pasted).toEqual(["one, fixed"]))
    expect(queue.edit(first.item.id, "too late")).toEqual({ edited: false, reason: "not-found" })
  })

  it("refuses to edit or take back a prompt whose paste has started, so a reply never claims what did not happen", async () => {
    const bus = new DaemonEventBus()
    const landing = Promise.withResolvers<string | null>()
    const pasted: string[] = []
    const queue = new PromptQueue(
      bus,
      () => "running",
      (item) => {
        pasted.push(item.text)
        return landing.promise
      },
      Date.now,
      () => Promise.resolve(),
    )
    const added = queue.add({ taskId: "t", tabId: "tab-1", text: "old" })
    assert(added.queued)
    bus.publish("engine-state", { taskId: "t", tabId: "tab-1", state: "turn_complete", at: 0 })
    await vi.waitFor(() => expect(pasted).toEqual(["old"]))
    expect(queue.edit(added.item.id, "new")).toEqual({ edited: false, reason: "pasting" })
    expect(queue.cancel(added.item.id)).toEqual({ cancelled: false, reason: "pasting" })
    expect(queue.list()).toHaveLength(1)
    landing.resolve(null)
    await vi.waitFor(() => expect(queue.list()).toEqual([]))
    expect(queue.cancel(added.item.id)).toEqual({ cancelled: false, reason: "not-found" })
  })

  it("never pastes a prompt taken back while its turn was settling", async () => {
    const { queue, pasted, to, release, attempts } = harness("running", { gated: true })
    const added = queue.add({ taskId: "t", tabId: "tab-1", text: "no longer" })
    queue.add({ taskId: "t", tabId: "tab-1", text: "still wanted" })
    assert(added.queued)
    to("turn_complete")
    await vi.waitFor(() => expect(attempts()).toBe(1))
    expect(queue.cancel(added.item.id)).toEqual({ cancelled: true })
    release()
    await vi.waitFor(() => expect(pasted).toEqual(["still wanted"]))
  })
})

describe("heldBack", () => {
  const item = { id: "q-1", taskId: "t", tabId: "tab-1", text: "x", expectReport: false, at: 0 }
  const ctx = (state: TaskActivityState | undefined, kind?: string) =>
    ({
      activity: { stateOf: () => state },
      rowStatus: { list: () => ({ tasks: { t: { tabs: { "tab-1": { kind } } } } }) },
    }) as never

  it("refuses a menu by either signal send refuses on, and a running turn", () => {
    expect(heldBack(ctx("permission_needed"), item)).toBe("awaiting-permission")
    expect(heldBack(ctx("turn_complete", "needs-input"), item)).toBe("awaiting-permission")
    expect(heldBack(ctx("running"), item)).toBe("busy")
    expect(heldBack(ctx("turn_complete", "idle"), item)).toBeNull()
  })
})

describe("a prompt queue across restarts", () => {
  const file = () => join(mkdtempSync(join(tmpdir(), "rove-prompt-queue-")), "prompt-queue.json")

  function boot(
    path: string,
    state: TaskActivityState | undefined,
    land?: (item: QueuedPrompt) => Promise<string | null>,
    turnOpen?: () => boolean,
  ) {
    const bus = new DaemonEventBus()
    let now = state
    const pasted: string[] = []
    const queue = new PromptQueue(
      bus,
      () => now,
      async (item) => {
        pasted.push(item.text)
        return land ? await land(item) : null
      },
      Date.now,
      async () => {},
      undefined,
      path,
      turnOpen,
    )
    const to = (next: TaskActivityState) => {
      now = next
      bus.publish("engine-state", { taskId: "t", tabId: "tab-1", state: next, at: 0 })
    }
    return { queue, pasted, to }
  }
  const put = (queue: PromptQueue, text: string) => queue.add({ taskId: "t", tabId: "tab-1", text })
  const waits = (queue: PromptQueue) => queue.rows("t").map((row) => [row.text, row.waits])

  it("keeps waiting prompts in order and sends them even when the turn ended while Rove was down", async () => {
    const path = file()
    const before = boot(path, "running")
    put(before.queue, "one")
    put(before.queue, "two")
    await before.queue.close()

    const after = boot(path, undefined)
    expect(after.queue.list().map((item) => item.text)).toEqual(["one", "two"])
    after.to("idle")
    await vi.waitFor(() => expect(after.pasted).toEqual(["one"]))
    after.to("running")
    const third = put(after.queue, "three")
    assert(third.queued)
    expect(third.item.id).toBe("q-3")
    after.to("turn_complete")
    await vi.waitFor(() => expect(after.pasted).toEqual(["one", "two"]))
  })

  it("does not bring back a prompt that was sent or taken back", async () => {
    const path = file()
    const before = boot(path, "running")
    put(before.queue, "sent")
    const gone = put(before.queue, "taken back")
    assert(gone.queued)
    before.queue.cancel(gone.item.id)
    before.to("turn_complete")
    await vi.waitFor(() => expect(before.queue.list()).toEqual([]))
    expect(boot(path, "running").queue.list()).toEqual([])
  })

  it("never sends again a prompt that was going in when Rove stopped, and lets the next one through", async () => {
    const path = file()
    const before = boot(path, "running", () => new Promise(() => {}))
    put(before.queue, "cut off")
    put(before.queue, "next")
    before.to("turn_complete")
    await vi.waitFor(() => expect(before.pasted).toEqual(["cut off"]))

    const after = boot(path, "running")
    expect(after.queue.list()).toMatchObject([{ text: "cut off", unsure: true }, { text: "next" }])
    after.to("turn_complete")
    await vi.waitFor(() => expect(after.queue.list()).toMatchObject([{ text: "cut off" }]))
    after.to("running")
    after.to("turn_complete")
    expect(after.pasted).toEqual(["next"])
    const [left] = after.queue.list()
    assert(left)
    expect(after.queue.edit(left.id, "again")).toEqual({ edited: false, reason: "unsure" })
    expect(after.queue.cancel(left.id)).toEqual({ cancelled: true })
    expect(boot(path, "running").queue.list()).toEqual([])
  })

  it("waits for a paste under way when Rove stops, so it is not left in doubt", async () => {
    const path = file()
    const landing = Promise.withResolvers<null>()
    const before = boot(path, "running", () => landing.promise)
    put(before.queue, "going in")
    before.to("turn_complete")
    await vi.waitFor(() => expect(before.pasted).toEqual(["going in"]))
    const closed = before.queue.close()
    landing.resolve(null)
    await closed
    expect(boot(path, "running").queue.list()).toEqual([])
  })

  it("sends a waiting prompt when its engine stops and comes back", async () => {
    const { queue, pasted, to } = boot(file(), "running")
    put(queue, "after the crash")
    to("dead")
    to("idle")
    await vi.waitFor(() => expect(pasted).toEqual(["after the crash"]))
  })

  it("tries again at the next rest when the engine was not there to take it", async () => {
    let up = false
    const { queue, pasted, to } = boot(file(), "running", async () => (up ? null : "no-engine"))
    put(queue, "keep trying")
    to("turn_complete")
    await vi.waitFor(() => expect(queue.list()).toMatchObject([{ lastError: "no-engine" }]))
    up = true
    to("idle")
    await vi.waitFor(() => expect(queue.list()).toEqual([]))
    expect(pasted).toEqual(["keep trying", "keep trying"])
  })

  it("refuses a prompt it cannot save instead of saying it is queued", () => {
    const path = file()
    const { queue } = boot(path, "running")
    rmSync(join(path, ".."), { recursive: true })
    writeFileSync(join(path, ".."), "")
    expect(() => put(queue, "lost")).toThrow()
    expect(queue.list()).toEqual([])
  })

  it("after a restart takes only a known rest for rest: not an unreadable state, an open turn or an open question", async () => {
    const path = file()
    const before = boot(path, "running")
    put(before.queue, "next")
    await before.queue.close()
    let open = false
    const later = boot(path, undefined, undefined, () => open)
    const see = (status?: "idle") => later.queue.look([{ taskId: "t", tabId: "tab-1", engine: "claude", status }])
    see()
    expect(waits(later.queue)).toEqual([["next", "rest"]])
    open = true
    see("idle")
    later.to("idle")
    await new Promise((resolve) => setImmediate(resolve))
    expect(later.pasted).toEqual([])
    open = false
    see("idle")
    await vi.waitFor(() => expect(later.pasted).toEqual(["next"]))
  })

  it("a question open when Rove stopped is not taken as answered because the session is quiet afterwards", () => {
    const path = file()
    const before = boot(path, "running")
    put(before.queue, "next")
    before.to("permission_needed")
    const after = boot(path, undefined)
    expect(waits(after.queue)).toEqual([["next", "answer"]])
    after.to("idle")
    expect(after.queue.restUnconfirmed("t", "tab-1")).toBe(true)
  })

  it("says what each prompt is waiting for", () => {
    const { queue, to } = boot(file(), "running")
    put(queue, "first")
    put(queue, "second")
    expect(waits(queue)).toEqual([
      ["first", "turn"],
      ["second", "line"],
    ])
    to("permission_needed")
    expect(waits(queue)[0]).toEqual(["first", "answer"])
    to("rate_limited")
    expect(waits(queue)[0]).toEqual(["first", "limit"])
    to("dead")
    expect(waits(queue)[0]).toEqual(["first", "engine"])
  })
})
