// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test, vi } from "vitest"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { IssueDrawer } from "rove-web/src/kanban/kanban-drawer.tsx"
import { AppModel } from "rove-web/src/model.ts"
import { useStore } from "rove-web/src/store.ts"
import { TermComposer } from "rove-web/src/terminal/composer/term-composer.tsx"
import { draftKey, getDraft, restoreDrafts, setDraft } from "rove-web/src/terminal/composer/term-drafts.ts"
import { dialog, toasts } from "rove-web/src/ui.ts"

vi.hoisted(() => {
  for (const name of ["localStorage", "sessionStorage"]) {
    const values = new Map<string, string>()
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
        clear: () => values.clear(),
      },
    })
  }
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
  Element.prototype.scrollIntoView = () => {}
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } })
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => {
    root?.unmount()
    toasts.set([])
    dialog.set(null)
  })
  root = undefined
  document.body.innerHTML = ""
  document.body.append(container)
  sessionStorage.clear()
  restoreDrafts()
  vi.restoreAllMocks()
})

type Handler = (op: string, args?: Record<string, unknown>) => unknown

function start(handler: Handler = () => ({})) {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation((async (op: string, args?: Record<string, unknown>) => {
    const custom = handler(op, args)
    if (op === "tab.send") return { delivered: true, ...(custom as object) }
    return custom
  }) as never)
  const model = new AppModel(client)
  model.tasks.set({
    tasks: [{ id: "T1", label: "Fix login", branch: "main", repo: "/w/a", kind: "task" }],
  } as never)
  return model
}

async function mount(model: AppModel, tab: string) {
  root ??= createRoot(container)
  await act(async () => root?.render(<TermComposer model={model} taskId="T1" tabId={tab} />))
}

async function drop(tab: string, file: File) {
  const form = document.querySelector("form[data-composer]")
  const row = form?.querySelector('[data-tp-part="composer-row"]')
  if (!row) throw new Error("missing composer row")
  await act(async () => {
    row.dispatchEvent(
      Object.assign(new Event("drop", { bubbles: true, cancelable: true }), {
        dataTransfer: { types: ["Files"], files: [file] },
      }),
    )
  })
}

const buttonByText = (text: string) =>
  [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === text || b.getAttribute("aria-label") === text,
  ) as HTMLButtonElement | undefined

test("a network failure keeps the file and waits, then continues when the net returns", async () => {
  let attempts = 0
  let release = () => {}
  const model = start((op) => {
    if (op !== "attachment.put") return {}
    attempts++
    if (attempts === 1) return Promise.reject(new BridgeRequestError("NOT_CONNECTED", "lost"))
    return new Promise((resolve) => {
      release = () => resolve({ path: "/h/a/shot.txt", kind: "file" })
    })
  })
  const tab = "tab-wait"
  await mount(model, tab)
  await drop(tab, new File(["hello"], "shot.txt"))
  await vi.waitFor(() => expect(document.body.textContent).toContain("Waiting for network"))
  expect(document.querySelectorAll('[data-field="attachments"] li')).toHaveLength(1)
  await act(async () => window.dispatchEvent(new Event("online")))
  await vi.waitFor(() => expect(attempts).toBe(2))
  await act(async () => release())
  await vi.waitFor(() => expect(document.querySelector("[data-attachment-status]")).toBeNull())
  expect(document.querySelectorAll('[data-field="attachments"] li')).toHaveLength(1)
  expect(document.body.textContent).not.toContain("Waiting for network")
})

test("a file that cannot be saved stays with its reason and Retry works without picking it again", async () => {
  let attempts = 0
  const model = start((op) => {
    if (op !== "attachment.put") return {}
    attempts++
    if (attempts === 1) return Promise.reject(new Error("disk full"))
    return { path: "/h/a/shot.txt", kind: "file" }
  })
  const tab = "tab-fail"
  await mount(model, tab)
  await drop(tab, new File(["hello"], "shot.txt"))
  await vi.waitFor(() => expect(document.body.textContent).toContain("this computer is out of disk space"))
  expect(document.querySelectorAll('[data-field="attachments"] li')).toHaveLength(1)
  const retry = buttonByText("Retry")
  if (!retry) throw new Error("missing Retry button")
  await act(async () => retry.click())
  await vi.waitFor(() => expect(attempts).toBe(2))
  await vi.waitFor(() => expect(document.querySelector("[data-attachment-status]")).toBeNull())
  expect(document.querySelectorAll('[data-field="attachments"] li')).toHaveLength(1)
})

test("a send waits for the file, and removing the file lets the text go without it", async () => {
  const sent: string[] = []
  let started = false
  let release = () => {}
  const model = start((op, args) => {
    if (op === "attachment.put") {
      started = true
      return new Promise((resolve) => {
        release = () => resolve({ path: "/h/a/shot.txt", kind: "file" })
      })
    }
    if (op === "tab.send") {
      sent.push(String(args?.prompt))
      return {}
    }
    return {}
  })
  const tab = "tab-send-wait"
  await mount(model, tab)
  await drop(tab, new File(["hello"], "shot.txt"))
  await vi.waitFor(() => expect(started).toBe(true))
  await act(async () => setDraft(draftKey("T1", tab), "look at this"))
  const form = document.querySelector("form[data-composer]") as HTMLFormElement
  await act(async () => form.requestSubmit())
  expect(sent).toEqual([])
  await act(async () => release())
  await vi.waitFor(() => expect(sent).toEqual(["look at this\n\nfiles[0]: /h/a/shot.txt"]))
  expect(getDraft(draftKey("T1", tab))).toBe("")
})

test("removing a waiting file before send lets the message go without waiting longer", async () => {
  const sent: string[] = []
  let started = false
  const model = start((op, args) => {
    if (op === "attachment.put") {
      started = true
      return new Promise(() => {})
    }
    if (op === "tab.send") {
      sent.push(String(args?.prompt))
      return {}
    }
    return {}
  })
  const tab = "tab-send-remove"
  await mount(model, tab)
  await drop(tab, new File(["hello"], "shot.txt"))
  await vi.waitFor(() => expect(started).toBe(true))
  await act(async () => setDraft(draftKey("T1", tab), "only words"))
  const form = document.querySelector("form[data-composer]") as HTMLFormElement
  await act(async () => form.requestSubmit())
  expect(sent).toEqual([])
  const remove = buttonByText("Remove shot.txt")
  if (!remove) throw new Error("missing Remove button")
  await act(async () => remove.click())
  await vi.waitFor(() => expect(sent).toEqual(["only words"]))
})

test("a kanban card keeps a failed file and inserts the path after Retry", async () => {
  let attempts = 0
  const model = start((op) => {
    if (op !== "attachment.put") return {}
    attempts++
    if (attempts === 1) return Promise.reject(new Error("disk full"))
    return { path: "/h/a/shot.txt", kind: "file" }
  })
  const Dialogs = () => <>{useStore(dialog)}</>
  root ??= createRoot(container)
  await act(async () => root?.render(<Dialogs />))
  const card = { id: 7, title: "Parser", status: "open", created: "2026-12-22", body: "" } as const
  await act(async () =>
    dialog.set(
      <IssueDrawer
        model={model}
        repo="/w/a"
        issue={card}
        mode="create"
        engines={[]}
        defaultEngine="claude"
        onOutcome={() => Promise.resolve()}
      />,
    ),
  )
  const dialogRoot = container.querySelector(".contents") ?? container.firstElementChild
  if (!dialogRoot) throw new Error("missing kanban drawer")
  await act(async () => {
    dialogRoot.dispatchEvent(
      Object.assign(new Event("drop", { bubbles: true, cancelable: true }), {
        dataTransfer: { types: ["Files"], files: [new File(["hello"], "shot.txt")] },
      }),
    )
  })
  await vi.waitFor(() => expect(document.body.textContent).toContain("this computer is out of disk space"))
  const retry = buttonByText("Retry")
  if (!retry) throw new Error("missing Retry button")
  await act(async () => retry.click())
  await vi.waitFor(() => expect(attempts).toBe(2))
  await vi.waitFor(() => {
    const area = document.querySelector("textarea") as HTMLTextAreaElement | null
    expect(area?.value).toContain("files[0]: /h/a/shot.txt")
  })
})

test("a pending file whose bytes were not kept after reload says it must be picked again", async () => {
  sessionStorage.setItem(
    "rove.web.attach.T1/tab-reload.pending",
    JSON.stringify([
      { id: "p1", name: "shot.png", size: 10, mime: "image/png", status: "uploading", uploadId: "abcdef0123456789", offset: 0 },
    ]),
  )
  const model = start()
  await mount(model, "tab-reload")
  await vi.waitFor(() => expect(document.body.textContent).toContain("needs to be picked again"))
  expect(document.querySelectorAll('[data-field="attachments"] li')).toHaveLength(1)
  expect(document.body.textContent).toContain("shot.png")
})
