// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test, vi } from "vitest"
import { newBlocks } from "rove-web/src/blocks/block-model.ts"
import { setBlocks } from "rove-web/src/blocks/block-state.ts"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { deliverToSession } from "rove-web/src/browser/browser-deliver.ts"
import { IssueDrawer } from "rove-web/src/kanban/kanban-drawer.tsx"
import { AppModel } from "rove-web/src/model.ts"
import { useStore } from "rove-web/src/store.ts"
import { TermComposer } from "rove-web/src/terminal/composer/term-composer.tsx"
import { draftKey, getDraft, restoreDrafts, setDraft } from "rove-web/src/terminal/composer/term-drafts.ts"
import { useAttachments } from "rove-web/src/transcript/attachments.tsx"
import { PART_BYTES } from "rove-web/src/transcript/uploads/engine.ts"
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

async function dropFiles(tab: string, files: File[]) {
  const form = document.querySelector("form[data-composer]")
  const row = form?.querySelector('[data-tp-part="composer-row"]')
  if (!row) throw new Error("missing composer row")
  await act(async () => {
    row.dispatchEvent(
      Object.assign(new Event("drop", { bubbles: true, cancelable: true }), {
        dataTransfer: { types: ["Files"], files },
      }),
    )
  })
}

async function drop(tab: string, file: File) {
  await dropFiles(tab, [file])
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
  await vi.waitFor(() => expect(document.body.textContent).toContain("out of disk space"))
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
  await vi.waitFor(() => expect(document.body.textContent).toContain("out of disk space"))
  const retry = buttonByText("Retry")
  if (!retry) throw new Error("missing Retry button")
  await act(async () => retry.click())
  await vi.waitFor(() => expect(attempts).toBe(2))
  await vi.waitFor(() => {
    const area = document.querySelector("textarea") as HTMLTextAreaElement | null
    expect(area?.value).toContain("files[0]: /h/a/shot.txt")
  })
})

test("an uploading thumbnail shows its progress without opening it", async () => {
  const replies: (() => void)[] = []
  const model = start((op, args) => {
    if (op !== "attachment.part") return {}
    return new Promise((resolve) => {
      replies.push(() => resolve({ upload: args?.upload, bytes: PART_BYTES }))
    })
  })
  model.client.conn.set({ state: "open", hello: { protocol: 1, attachments: { resume: true, sha256: true } } as never, failures: 0 })
  const tab = "tab-progress"
  await mount(model, tab)
  await drop(tab, new File([new Uint8Array(3 * PART_BYTES)], "big.png"))
  await vi.waitFor(() => expect(replies).toHaveLength(1))
  await act(async () => replies[0]?.())
  await vi.waitFor(() => expect(document.body.textContent).toContain("Uploading 33%"))
  const thumb = document.querySelector('[data-field="attachments"] li')
  expect(thumb?.textContent).not.toContain("%")
  const bar = thumb?.querySelector('[role="progressbar"]')
  expect(bar?.getAttribute("aria-valuenow")).toBe("33")
  expect(bar?.getAttribute("aria-label")).toBe("big.png · Uploading 33%")
  await act(async () => buttonByText("Remove big.png")?.click())
})

test("an uploading image shows a spinner with the real percentage, and none while it is unknown", async () => {
  const replies: (() => void)[] = []
  const model = start((op, args) => {
    if (op === "attachment.put") return new Promise(() => {})
    if (op !== "attachment.part") return {}
    return new Promise((resolve) => {
      replies.push(() => resolve({ upload: args?.upload, bytes: PART_BYTES }))
    })
  })
  const tab = "tab-image-progress"
  await mount(model, tab)
  await drop(tab, new File(["hello"], "small.png", { type: "image/png" }))
  const thumbs = () => [...document.querySelectorAll('[data-field="attachments"] li')]
  const bar = (i: number) => thumbs()[i]?.querySelector('[role="progressbar"]')
  await vi.waitFor(() => expect(bar(0)).toBeTruthy())
  expect(thumbs()[0]?.textContent).not.toContain("%")
  expect(bar(0)?.getAttribute("aria-valuenow")).toBeNull()

  model.client.conn.set({ state: "open", hello: { protocol: 1, attachments: { resume: true, sha256: true } } as never, failures: 0 })
  await drop(tab, new File([new Uint8Array(3 * PART_BYTES)], "big.png", { type: "image/png" }))
  await vi.waitFor(() => expect(replies).toHaveLength(1))
  await act(async () => replies[0]?.())
  await vi.waitFor(() => expect(thumbs()[1]?.textContent).toContain("33%"))
  expect(bar(1)?.getAttribute("aria-valuenow")).toBe("33")
  expect(thumbs()[0]?.textContent).not.toContain("%")
  expect(document.querySelector("[data-attachment-status]")).toBeNull()
  for (const name of ["small.png", "big.png"]) await act(async () => buttonByText(`Remove ${name}`)?.click())
})

for (const [what, error, reason] of [
  ["wrong type", new BridgeRequestError("BAD_ARGS", "data is not a png file"), "The file doesn't match its type."],
  ["too large", new BridgeRequestError("TOO_LARGE", "attachment is larger than 500 MB"), "This file is too large."],
] as const)
  test(`a ${what} failure is a plain row without Retry and without a toast`, async () => {
    const model = start((op) => (op === "attachment.put" ? Promise.reject(error) : {}))
    const tab = `tab-${what.replaceAll(" ", "-")}`
    await mount(model, tab)
    await drop(tab, new File(["hello"], "holiday-photo.png"))
    await vi.waitFor(() => expect(document.body.textContent).toContain(reason))
    expect(toasts.get()).toEqual([])
    expect(buttonByText("Retry")).toBeUndefined()
    expect(buttonByText("Remove")).toBeDefined()
    const row = document.querySelector('[data-attachment-status] li[data-attachment-state="failed"]')
    expect(row?.textContent).toContain("holiday-photo.png")
    expect(row?.textContent).toContain(reason)
    expect(row?.textContent?.split(reason).length).toBe(2)
    expect(row?.className).not.toContain("rounded-control")
    expect(row?.className).not.toContain("border-hairline")
    const mark = document.querySelector('[data-field="attachments"] [role="img"]')
    expect(mark?.getAttribute("aria-label")).toBe(`holiday-photo.png · ${reason}`)
  })

test("one failed file among several keeps its own row and a long name", async () => {
  const longName = "family-picnic-at-the-lake-summer-2026-final-version.png"
  const model = start((op, args) => {
    if (op !== "attachment.put") return {}
    if (args?.name === longName) return Promise.reject(new BridgeRequestError("BAD_ARGS", "data is not a png file"))
    return { path: "/h/a/ok.png", kind: "image" }
  })
  const tab = "tab-mixed"
  await mount(model, tab)
  await dropFiles(tab, [new File(["long"], longName), new File(["short"], "holiday-photo.png")])
  await vi.waitFor(() => expect(document.querySelector('[data-attachment-state="failed"]')).not.toBeNull())
  expect(document.querySelectorAll('[data-field="attachments"] li')).toHaveLength(2)
  expect(document.querySelectorAll('[data-attachment-status] li')).toHaveLength(1)
  const failed = document.querySelector('[data-attachment-status] li[data-attachment-state="failed"]')
  expect(failed?.textContent).toContain(longName)
  expect(failed?.textContent).toContain("The file doesn't match its type.")
  expect(toasts.get()).toEqual([])
})

test("an upload keeps going in its own session when the composer switches or closes", async () => {
  let started = false
  let release = () => {}
  const calls: Record<string, unknown>[] = []
  const sent: string[] = []
  const model = start((op, args) => {
    if (op === "attachment.put") {
      calls.push(args ?? {})
      started = true
      return new Promise((resolve) => {
        release = () => resolve({ path: "/h/a/from-t1.txt", kind: "file" })
      })
    }
    if (op === "tab.send") {
      sent.push(String(args?.prompt))
      return {}
    }
    return {}
  })
  model.tasks.set({
    tasks: [
      { id: "T1", label: "One", branch: "main", repo: "/w/a", kind: "task" },
      { id: "T2", label: "Two", branch: "main", repo: "/w/a", kind: "task" },
    ],
  } as never)
  root ??= createRoot(container)
  const show = (taskId: string, tabId: string) =>
    act(async () => root?.render(<TermComposer key={`${taskId}/${tabId}`} model={model} taskId={taskId} tabId={tabId} />))
  await show("T1", "tab-1")
  await drop("tab-1", new File(["hello"], "from-t1.txt"))
  await vi.waitFor(() => expect(started).toBe(true))
  await show("T2", "tab-2")
  expect(document.querySelectorAll('[data-field="attachments"] li')).toHaveLength(0)
  await act(async () => setDraft(draftKey("T2", "tab-2"), "to t2"))
  const form2 = document.querySelector("form[data-composer]") as HTMLFormElement
  await act(async () => form2.requestSubmit())
  await vi.waitFor(() => expect(sent).toEqual(["to t2"]))
  await act(async () => root?.render(<div />))
  expect(calls[0]?.task).toBe("T1")
  await act(async () => release())
  await show("T1", "tab-1")
  await vi.waitFor(() => expect(document.querySelector("[data-attachment-status]")).toBeNull())
  expect(document.querySelectorAll('[data-field="attachments"] li')).toHaveLength(1)
  await act(async () => setDraft(draftKey("T1", "tab-1"), "to t1"))
  const form1 = document.querySelector("form[data-composer]") as HTMLFormElement
  await act(async () => form1.requestSubmit())
  await vi.waitFor(() => expect(sent.at(-1)).toBe("to t1\n\nfiles[0]: /h/a/from-t1.txt"))
})

test("closing and reopening the new-session box keeps its running upload", async () => {
  let calls = 0
  let release = () => {}
  const model = start((op) => {
    if (op !== "attachment.put") return {}
    calls++
    return new Promise((resolve) => {
      release = () => resolve({ path: "/h/a/keep.txt", kind: "file" })
    })
  })
  let attach: ((files: Iterable<File>) => void) | undefined
  const Box = () => {
    const files = useAttachments(model, "rove.web.newSession.attachments")
    attach = files.attach
    return (
      <ul data-field="attachments">
        {files.attachments.map((a) => (
          <li key={a.id} data-state={a.status}>
            {a.name}
            {a.error ? ` ${a.error}` : ""}
          </li>
        ))}
      </ul>
    )
  }
  root ??= createRoot(container)
  await act(async () => root?.render(<Box />))
  await act(async () => attach?.([new File(["hello"], "keep.txt")]))
  await vi.waitFor(() => expect(calls).toBe(1))
  await act(async () => root?.render(<div />))
  await act(async () => root?.render(<Box />))
  expect(document.querySelector('[data-field="attachments"] li')?.getAttribute("data-state")).toBe("uploading")
  expect(document.body.textContent).not.toContain("picked again")
  await act(async () => release())
  await vi.waitFor(() =>
    expect(document.querySelector('[data-field="attachments"] li')?.getAttribute("data-state")).toBeNull(),
  )
  expect(calls).toBe(1)
  expect(document.querySelector('[data-field="attachments"] li')?.textContent).toBe("keep.txt")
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

for (const mounted of [true, false])
  test(`a picture added from the Browser is an attachment, not its path, with the message box ${mounted ? "open" : "opened later"}`, async () => {
    let puts = 0
    let release = () => {}
    const sent: string[] = []
    const model = start((op, args) => {
      if (op === "tab.send") sent.push(String(args?.prompt))
      if (op !== "attachment.put") return {}
      puts++
      return new Promise((resolve) => {
        release = () => resolve({ path: "/h/a/page.png", kind: "image" })
      })
    })
    const tab = `tab-browser-${mounted}`
    setBlocks("T1", newBlocks([`chat:${tab}`]), false)
    if (mounted) await mount(model, tab)
    const files = [new File(["png"], "page.png", { type: "image/png" })]
    await act(async () => {
      expect(await deliverToSession(model, "T1", { text: "Picked <h1>", files, tabId: tab })).toBe("sent")
    })
    if (!mounted) await mount(model, tab)
    expect(document.querySelectorAll('[data-field="attachments"] li')).toHaveLength(1)
    await vi.waitFor(() => expect(puts).toBe(1))
    expect(getDraft(draftKey("T1", tab)).trim()).toBe("Picked <h1>")
    await act(async () => (document.querySelector("form[data-composer]") as HTMLFormElement).requestSubmit())
    expect(sent).toEqual([])
    await act(async () => release())
    await vi.waitFor(() => expect(sent).toEqual(["Picked <h1>\n\nimages[0]: /h/a/page.png"]))
    expect(puts).toBe(1)
  })
