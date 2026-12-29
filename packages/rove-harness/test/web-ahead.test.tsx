// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { ahead, remember, useRemembered } from "rove-web/src/lib/remembered.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

type List = { readonly rows: readonly { readonly id: string; readonly v: string }[] }
type Read = { resolve: (value: unknown) => void; reject: (err: unknown) => void }

const initial: List = { rows: [{ id: "1", v: "a" }] }
const setB = (now: List): List => ({ rows: now.rows.map((row) => (row.id === "1" ? { ...row, v: "B" } : row)) })
const setC = (now: List): List => ({ rows: now.rows.map((row) => (row.id === "1" ? { ...row, v: "C" } : row)) })

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLDivElement
let reads: Read[]

beforeEach(() => {
  reads = []
  container = document.body.appendChild(document.createElement("div"))
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

function client() {
  const bridge = new BridgeClient("ws://test", "test")
  bridge.conn.set({ state: "open", hello: null, failures: 0 } as never)
  vi.spyOn(bridge, "request").mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        reads.push({ resolve, reject })
      }) as never,
  )
  return bridge
}

const Probe = ({ bridge, id }: { bridge: BridgeClient; id: number }) => {
  const read = useRemembered<List>(bridge, "test.list", { id })
  return <span>{read.value?.rows.map((row) => row.v).join(",") ?? "none"}</span>
}

async function mount(bridge: BridgeClient, id = 1) {
  remember(bridge, "test.list", { id }, initial)
  root = createRoot(container)
  await act(async () => root?.render(<Probe bridge={bridge} id={id} />))
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
  return container.textContent
}

const show = () => container.textContent

const flush = async (rounds = 6) => {
  await act(async () => {
    for (let i = 0; i < rounds; i++) await Promise.resolve()
  })
}

test("a change draws before the send finishes", async () => {
  const bridge = client()
  await mount(bridge, 1)
  expect(show()).toBe("a")
  await act(async () => {
    void ahead(bridge, "test.list", { id: 1 }, setB, () => new Promise<void>(() => {}))
  })
  expect(show()).toBe("B")
})

test("an older read remembered during the send does not cover the change", async () => {
  const bridge = client()
  await mount(bridge, 2)
  await act(async () => {
    void ahead(bridge, "test.list", { id: 2 }, setB, () => new Promise<void>(() => {}))
  })
  expect(show()).toBe("B")
  await act(async () => {
    reads[0]?.resolve({ rows: [{ id: "1", v: "old" }] })
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(show()).toBe("B")
})

test("a failed send rolls back and rejects", async () => {
  const bridge = client()
  await mount(bridge, 3)
  let pending: Promise<void> | undefined
  let fail: ((err: Error) => void) | undefined
  await act(async () => {
    pending = ahead(bridge, "test.list", { id: 3 }, setB, () => new Promise<void>((_, reject) => (fail = reject)))
  })
  expect(show()).toBe("B")
  let error: unknown
  await act(async () => {
    fail?.(new Error("no"))
    await pending?.catch((err: unknown) => {
      error = err
    })
  })
  expect((error as Error).message).toBe("no")
  expect(show()).toBe("a")
})

test("an earlier failure keeps a later overlapping change", async () => {
  const bridge = client()
  await mount(bridge, 4)
  let rejectFirst: ((err: Error) => void) | undefined
  let resolveSecond: (() => void) | undefined
  let first: Promise<void> | undefined
  let second: Promise<void> | undefined
  await act(async () => {
    first = ahead(bridge, "test.list", { id: 4 }, setB, () => new Promise<void>((_, reject) => (rejectFirst = reject)))
    second = ahead(bridge, "test.list", { id: 4 }, setC, () => new Promise<void>((resolve) => (resolveSecond = resolve)))
  })
  expect(show()).toBe("C")
  await act(async () => {
    rejectFirst?.(new Error("first"))
    await first?.catch(() => {})
  })
  expect(show()).toBe("C")
  await act(async () => {
    resolveSecond?.()
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(show()).toBe("C")
})

test("an older read that lands after the send does not flash the old value", async () => {
  const bridge = client()
  await mount(bridge, 5)
  expect(reads).toHaveLength(1)
  let finishSend: (() => void) | undefined
  let pending: Promise<void> | undefined
  await act(async () => {
    pending = ahead(bridge, "test.list", { id: 5 }, setB, () => new Promise<void>((resolve) => (finishSend = resolve)))
  })
  expect(show()).toBe("B")
  await act(async () => {
    finishSend?.()
    await Promise.resolve()
    await Promise.resolve()
  })
  // The send finished, but the read started before it is still in flight.
  await act(async () => {
    reads[0]?.resolve({ rows: [{ id: "1", v: "old" }] })
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(show()).toBe("B")
  expect(reads.length).toBeGreaterThanOrEqual(2)
  await act(async () => {
    reads[1]?.resolve({ rows: [{ id: "1", v: "B" }] })
    await pending
  })
  await flush()
  expect(show()).toBe("B")
})
