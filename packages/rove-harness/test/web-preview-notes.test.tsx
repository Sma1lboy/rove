// @vitest-environment jsdom
import { act, useRef } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import type { Note } from "rove-web/src/review/review-notes.ts"
import { usePreviewControls } from "rove-web/src/sessions/preview-controls.ts"
import { usePreviewData } from "rove-web/src/sessions/preview-data.ts"
import { type Preview, toasts } from "rove-web/src/ui.ts"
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

const note = (id: string, line: number): Note => ({
  id,
  filePath: "src/a.ts",
  line,
  body: `note ${id}`,
})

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

test("dropping notes hides them at once and puts them back only when the server refuses", async () => {
  const first = note("n1", 3)
  const second = note("n2", 7)
  let serverNotes: readonly Note[] = [first, second]
  const removals: { reject: (error: Error) => void; resolve: (value: unknown) => void }[] = []
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string, args: { id?: string }) => {
    if (op === "review.list") return Promise.resolve({ notes: serverNotes })
    if (op === "review.remove") {
      return new Promise((resolve, reject) => {
        removals.push({
          resolve: (value) => {
            serverNotes = serverNotes.filter((one) => one.id !== args.id)
            resolve(value)
          },
          reject,
        })
      })
    }
    return new Promise(() => {})
  }) as never)
  client.conn.set({ state: "open", hello: null, failures: 0 } as never)
  const model = new AppModel(client)
  const view = { taskId: "T", path: "src/a.ts", scope: "working" } as Preview

  let shown: readonly Note[] = []
  let drop: ((notes: readonly Note[]) => Promise<void>) | undefined
  function Probe() {
    const data = usePreviewData(model, view, true)
    const host = useRef<HTMLDivElement>(null)
    const controls = usePreviewControls({ model, view, data, touch: false, host, onClose: () => {} })
    shown = data.notes
    drop = controls.dropNotes
    return null
  }

  root = createRoot(container)
  await act(async () => root?.render(<Probe />))
  await act(async () => flush())
  expect(shown.map((one) => one.id)).toEqual(["n1", "n2"])

  let job: Promise<void> | undefined
  await act(async () => {
    job = drop?.([first])
    await Promise.resolve()
  })
  expect(shown.map((one) => one.id)).toEqual(["n2"])

  await act(async () => {
    removals[0]?.reject(new Error("nope"))
    await flush()
  })
  await act(async () => flush())
  await job
  expect(shown.map((one) => one.id)).toEqual(["n1", "n2"])
  expect(toasts.get().map((one) => one.text).join()).toContain("nope")

  await act(async () => {
    job = drop?.([first, second])
    await Promise.resolve()
  })
  expect(shown).toEqual([])
  await act(async () => {
    removals[1]?.resolve({ removed: true })
    await flush()
  })
  await act(async () => flush())
  removals[2]?.resolve({ removed: true })
  await act(async () => flush())
  await job
  expect(shown).toEqual([])
})
