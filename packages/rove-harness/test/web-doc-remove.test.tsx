// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { removeDoc } from "rove-web/src/docs/doc-actions.tsx"
import { GoneDoc } from "rove-web/src/docs/doc-history.tsx"
import type { DocList } from "rove-web/src/docs/doc-source.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { remember, useRemembered } from "rove-web/src/lib/remembered.ts"
import { AppModel } from "rove-web/src/model.ts"
import { toasts } from "rove-web/src/ui.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => null, setItem() {}, removeItem() {} },
  })
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Element.prototype.scrollIntoView = () => {}
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const task = { id: "T", repo: "/work/payments-api", label: "Payments" } as TaskRow
const docA = {
  name: "a.md",
  path: "/work/payments-api/docs/a.md",
  size: 12,
  modifiedAt: new Date().toISOString(),
}
const docB = { ...docA, name: "b.md", path: "/work/payments-api/docs/b.md" }

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLDivElement

beforeEach(() => {
  locale.set("en")
  toasts.set([])
  container = document.body.appendChild(document.createElement("div"))
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  container.remove()
  toasts.set([])
  vi.restoreAllMocks()
})

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void }

function clientWith(handlers: Record<string, (args: Record<string, unknown>) => Promise<unknown>>) {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string, args: Record<string, unknown> = {}) => {
    const handler = handlers[op]
    return handler ? handler(args) : Promise.resolve({})
  }) as never)
  client.conn.set({ state: "open", hello: null, failures: 0 } as never)
  return client
}

test("a doc leaves the list on the click, comes back on refusal, and its undo puts it back before the reply", async () => {
  let server: DocList = { dir: "/work/payments-api/docs", docs: [docA, docB] }
  const removed: Pending[] = []
  const restored: Pending[] = []
  const client = clientWith({
    "doc.list": () => Promise.resolve(server),
    "doc.remove": () =>
      new Promise((resolve, reject) => {
        removed.push({
          resolve: (value) => {
            server = { ...server, docs: server.docs.filter((doc) => doc.name !== "a.md") }
            resolve(value)
          },
          reject,
        })
      }),
    "doc.restore": () =>
      new Promise((resolve, reject) => {
        restored.push({
          resolve: (value) => {
            server = { ...server, docs: [...server.docs, docA] }
            resolve(value)
          },
          reject,
        })
      }),
  })
  const model = new AppModel(client)
  remember(client, "doc.list", { taskId: "T" }, server)
  let listed: readonly string[] = []
  function Docs() {
    const list = useRemembered<DocList>(model, "doc.list", { taskId: "T" })
    listed = (list.value?.docs ?? []).map((doc) => doc.name)
    return null
  }
  root = createRoot(container)
  await act(async () => root?.render(<Docs />))
  await act(async () => flush())
  expect(listed).toEqual(["a.md", "b.md"])

  await act(async () => {
    removeDoc(model, task, "a.md", () => {})
    await Promise.resolve()
  })
  expect(listed).toEqual(["b.md"])

  await act(async () => {
    removed[0]?.reject(new Error("nope"))
    await flush()
  })
  await act(async () => flush())
  expect(listed).toEqual(["a.md", "b.md"])
  expect(toasts.get().map((one) => one.text).join()).toContain("nope")

  toasts.set([])
  await act(async () => {
    removeDoc(model, task, "a.md", () => {})
    await Promise.resolve()
  })
  expect(listed).toEqual(["b.md"])
  await act(async () => {
    removed[1]?.resolve({ trash: "a.md" })
    await flush()
  })
  await act(async () => flush())
  expect(listed).toEqual(["b.md"])
  const undo = toasts.get().find((one) => one.action?.label)?.action
  expect(undo).toBeDefined()

  await act(async () => {
    undo?.run?.()
    await Promise.resolve()
  })
  expect(listed).toEqual(["b.md", "a.md"])

  await act(async () => {
    restored[0]?.reject(new Error("gone"))
    await flush()
  })
  await act(async () => flush())
  expect(listed).toEqual(["b.md"])
  expect(toasts.get().map((one) => one.text).join()).toContain("gone")
})

test("restoring a deleted doc waits on its button and says why it failed", async () => {
  const pending: Pending[] = []
  let restored = 0
  const client = clientWith({
    "doc.history": () =>
      Promise.resolve({
        docs: [
          {
            name: "a.md",
            deleted: true,
            text: 2,
            latest: {
              id: 2,
              at: new Date().toISOString(),
              name: "a.md",
              action: "deleted",
              by: { kind: "person" },
              rev: null,
              size: 0,
            },
          },
        ],
      }),
    "doc.restoreVersion": () =>
      new Promise((resolve, reject) => {
        pending.push({ resolve, reject })
      }),
  })
  const model = new AppModel(client)
  root = createRoot(container)
  await act(async () =>
    root?.render(
      <GoneDoc
        model={model}
        task={task}
        name="a.md"
        onRestored={() => {
          restored++
        }}
      />,
    ),
  )
  await act(async () => flush())
  const button = [...container.querySelectorAll("button")].find((one) =>
    one.textContent?.includes("Restore"),
  ) as HTMLButtonElement | undefined
  expect(button).toBeDefined()
  expect(button?.getAttribute("aria-busy")).toBeNull()

  await act(async () => {
    button?.click()
    await Promise.resolve()
  })
  expect(pending.length).toBe(1)
  expect(button?.getAttribute("aria-busy")).toBe("true")
  await act(async () => {
    button?.click()
    await Promise.resolve()
  })
  expect(pending.length).toBe(1)

  await act(async () => {
    pending[0]?.reject(new BridgeRequestError("DOC_VERSION_GONE", "gone"))
    await flush()
  })
  await act(async () => flush())
  expect(restored).toBe(0)
  expect(button?.getAttribute("aria-busy")).toBeNull()
  expect(container.textContent).toContain("This version is no longer kept.")
})
