import { afterAll, expect, mock, test } from "bun:test"
import type { BridgeClient } from "../src/bridge.ts"

class Node {
  readonly children: Node[] = []
  parent: Node | null = null
  readonly dataset: Record<string, string> = {}
  readonly style: Record<string, string> = {}
  className = ""
  readonly classes = new Set<string>()
  readonly classList = { add: (c: string) => this.classes.add(c), remove: (c: string) => this.classes.delete(c) }
  append(child: Node): void {
    child.remove()
    child.parent = this
    this.children.push(child)
  }
  dispatchEvent(): boolean {
    return true
  }
  remove(): void {
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1)
    this.parent = null
  }
}

const saved = { window: globalThis.window, document: globalThis.document }
Object.assign(globalThis, {
  window: { setTimeout: () => 0, clearTimeout: () => {} },
  document: { body: new Node(), createElement: () => new Node() },
})
afterAll(() => void Object.assign(globalThis, saved))

mock.module("../src/terminal/ghostty/term-mount-ghostty.ts", () => ({
  mountGhosttyTerminal: async (o: { taskId: string; tabId: string; el: Node }) => {
    if (o.taskId === "fails") throw new Error("Failed to fetch")
    o.el.dataset.of = o.taskId
    return {
      stream: `${o.taskId}::${o.tabId}`,
      term: { rows: 24, blur() {}, focus() {}, refresh() {} },
      wake() {},
      rest() {},
      snapshot: () => "",
      dispose() {},
    }
  },
}))

const { leaseTerminal } = await import("../src/terminal/term-pool.ts")

const client = {} as BridgeClient
const binding = {
  setNotice() {},
  onScrolled() {},
  onFocusChange() {},
  onExit() {},
  copyText: async () => true,
  pasteImage: async () => {},
}

function lease(taskId: string, shown: boolean) {
  const host = new Node()
  const leased = leaseTerminal(
    {
      client,
      host: host as unknown as HTMLElement,
      taskId,
      tabId: "tab-1",
      engine: "ghostty",
      focusOnMount: () => false,
      shown: () => shown,
    },
    binding,
  )
  return { host, leased }
}

const coverIn = (host: Node) => host.children.find((box) => box.classes.has("is-leaving"))?.dataset.of

test("a reused terminal that sat hidden under a chat never covers the next session", async () => {
  ;(await lease("A", true).leased).release()
  ;(await lease("A", false).leased).release()
  const next = lease("C", true)
  await next.leased
  expect(coverIn(next.host)).toBeUndefined()
  ;(await lease("A", true).leased).release()
  const after = lease("D", true)
  await after.leased
  expect(coverIn(after.host)).toBe("A")
})

test("a terminal that cannot load uncovers its session, so the message shows", async () => {
  ;(await lease("E", true).leased).release()
  const broken = lease("fails", true)
  expect(coverIn(broken.host)).toBe("E")
  await expect(broken.leased).rejects.toThrow("Failed to fetch")
  expect(coverIn(broken.host)).toBeUndefined()
})
