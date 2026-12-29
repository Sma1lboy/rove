// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test, vi } from "vitest"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { t } from "rove-web/src/i18n/index.ts"
import { StartComposer } from "rove-web/src/new-session/new-session-view.tsx"
import { AppModel } from "rove-web/src/model.ts"
import { useStore } from "rove-web/src/store.ts"
import { stopTurn } from "rove-web/src/terminal/composer/stop-turn.ts"
import { TermComposer } from "rove-web/src/terminal/composer/term-composer.tsx"
import { draftKey, getDraft, restoreDrafts, setDraft } from "rove-web/src/terminal/composer/term-drafts.ts"
import { deliver, leaveUnsent, outbox } from "rove-web/src/transcript/outbox-store.ts"
import { reclaimQueued } from "rove-web/src/transcript/queue/queue-list.tsx"
import { screenFacts } from "rove-web/src/transcript/screen-chat.ts"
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

const DIR = "/home/me/.rove/attachments"
const SHOT = `${DIR}/attach-20261228-28a46b43-image.png`
const SPEC = `${DIR}/attach-20261228-0c11d2e4-spec.pdf`
const LOG = `${DIR}/attach-20261228-77aa01fe-run.log`
const SENT = `match this\n\nimages[0]: ${SHOT}\npdf[1]: ${SPEC}\nfiles[2]: ${LOG}`

const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => {
    root?.unmount()
    toasts.set([])
    dialog.set(null)
    outbox.set({})
    screenFacts.set({})
  })
  root = undefined
  sessionStorage.clear()
  restoreDrafts()
  vi.restoreAllMocks()
})

type Handler = (op: string, args: Record<string, unknown>) => unknown

function start(handler: Handler = () => undefined, engine = "claude") {
  const sent: string[] = []
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation((async (op: string, args: Record<string, unknown> = {}) => {
    const reply = await handler(op, args)
    if (reply !== undefined) return reply
    if (op === "tab.send") {
      sent.push(String(args.prompt))
      return { delivered: true }
    }
    return op === "queue.cancel" ? { cancelled: true } : op === "attachment.get" ? { base64: "AAAA" } : {}
  }) as never)
  const model = new AppModel(client)
  model.tasks.set({
    tasks: [
      { id: "T1", label: "Fix login", branch: "main", repo: "/w/a", kind: "task", engine: { id: engine, protocol: engine } },
    ],
  } as never)
  return { model, sent }
}

const Dialogs = () => <>{useStore(dialog)}</>

async function mount(model: AppModel, tabId: string, chat = true) {
  root ??= createRoot(container)
  await act(async () =>
    root?.render(
      <>
        <TermComposer model={model} taskId="T1" tabId={tabId} chat={chat} />
        <Dialogs />
      </>,
    ),
  )
}

const box = () => document.querySelector("form[data-composer]") as HTMLFormElement
const words = () => box().querySelector("textarea")?.value
const tiles = () => [...box().querySelectorAll('[data-field="attachments"] li')].map((li) => li.getAttribute("title"))
const press = async (label: string) => {
  const button = [...document.querySelectorAll("button")].find(
    (b) =>
      !b.closest('[aria-hidden="true"], [inert]') &&
      (b.getAttribute("aria-label") === label || b.textContent?.trim() === label),
  )
  if (!button) throw new Error(`no ${label} button`)
  await act(async () => button.click())
}
const submit = () => act(async () => box().requestSubmit())

async function isBack() {
  await vi.waitFor(() => expect(words()).toBe("match this"))
  expect(tiles()).toEqual(["image.png", "spec.pdf", "run.log"])
}

async function backAsFiles(sent: string[]) {
  await isBack()
  await submit()
  await vi.waitFor(() => expect(sent.at(-1)).toBe(SENT))
  expect(tiles()).toEqual([])
}

const held = (tabId: string, text = SENT): Handler => {
  let waiting = true
  return (op) => {
    if (op === "queue.list") return { items: waiting ? [{ id: "q-1", tabId, text, waits: "engine" }] : [] }
    if (op !== "queue.cancel") return undefined
    waiting = false
    return { cancelled: true }
  }
}

for (const engine of ["claude", "codex", "antigravity"])
  for (const chat of [true, false])
    test(`Edit on a queued message brings its files back as files, ${engine}, ${chat ? "Chat" : "terminal"}`, async () => {
      const tab = `edit-${engine}-${chat}`
      const { model, sent } = start(held(tab), engine)
      await mount(model, tab, chat)
      await vi.waitFor(() => expect(document.querySelector('button[aria-label="Edit"]')).not.toBeNull())
      await press("Edit")
      await backAsFiles(sent)
    })

test("Edit on a message that did not arrive brings its files back as files", async () => {
  const { model, sent } = start()
  await mount(model, "unsent", false)
  await act(async () => void leaveUnsent("T1", "unsent", { text: SENT, at: Date.now(), failed: "Not sent" }))
  await press("Edit")
  await backAsFiles(sent)
})

test("the messages of a stopped terminal come back with their files", async () => {
  const { model, sent } = start(held("reclaim"))
  await reclaimQueued(model, "T1", "reclaim")
  await mount(model, "reclaim")
  await backAsFiles(sent)
})

test("a send refused because the question changed comes back with its files", async () => {
  const { model } = start((op) => {
    if (op === "tab.send") throw new BridgeRequestError("QUESTION_CHANGED", "moved")
    return undefined
  })
  await deliver(model, "T1", "moved", SENT, false).catch(() => {})
  await mount(model, "moved")
  await isBack()
})

for (const [name, screen] of [
  ["as it was sent", SENT.replace("attachments/", "attachments/\n")],
  ["with the picture as the engine names it", "[Image #1] match this"],
] as const)
  test(`Stop brings back the message ${name}, with its files`, async () => {
    const said = name === "as it was sent" ? SENT : `match this\n\nimages[0]: ${SHOT}`
    const { model } = start()
    const at = "T1/stopped"
    const facts = (draft: string) => screenFacts.set({ [at]: { mode: undefined, working: false, draft, queued: 0 } })
    facts(screen)
    const step = (ms: number) => {
      if (ms >= 5_000) return new Promise(() => {})
      return Promise.resolve()
    }
    vi.mocked(model.client.request).mockImplementation((async (op: string) => {
      if (op === "term.input") facts("")
      return op === "attachment.get" ? { base64: "AAAA" } : {}
    }) as never)
    await stopTurn(model, "T1", "stopped", said, step)
    await mount(model, "stopped")
    expect(words()).toBe("match this")
    expect(tiles()[0]).toBe("image.png")
  })

test("Retry as a new session opens the first message with its files as files", async () => {
  const { model } = start()
  root ??= createRoot(container)
  const seed = { retryOf: { id: "T1", label: "Fix login" }, repo: "/w/a", prompt: SENT, worktree: true }
  await act(async () => root?.render(<StartComposer model={model} seed={seed} />))
  expect(container.querySelector("textarea")?.value).toBe("match this")
  expect(container.querySelectorAll('[data-field="attachments"] li')).toHaveLength(3)
})

test("a file can be removed or added before the message goes again, and the numbers follow", async () => {
  const added = `${DIR}/attach-20261228-55ee01aa-new.png`
  const { model, sent } = start((op, args) =>
    op === "attachment.put" ? { path: added, kind: "image" } : held("change")(op, args),
  )
  await mount(model, "change")
  await vi.waitFor(() => expect(document.querySelector('button[aria-label="Edit"]')).not.toBeNull())
  await press("Edit")
  await press("Remove image.png")
  const row = box().querySelector('[data-tp-part="composer-row"]')
  await act(async () => {
    row?.dispatchEvent(
      Object.assign(new Event("drop", { bubbles: true, cancelable: true }), {
        dataTransfer: { types: ["Files"], files: [new File(["x"], "new.png", { type: "image/png" })] },
      }),
    )
  })
  await submit()
  await vi.waitFor(() =>
    expect(sent).toEqual([`match this\n\npdf[0]: ${SPEC}\nfiles[1]: ${LOG}\nimages[2]: ${added}`]),
  )
})

test("pressing the picture opens it, and a picture that is gone says so and still goes with the message", async () => {
  let gone = false
  const openQueue = held("open", `look\n\nimages[0]: ${SHOT}`)
  const goneQueue = held("gone", `look\n\nimages[0]: ${SHOT}`)
  const { model, sent } = start((op, args) => {
    if (op === "attachment.get" && gone) throw new BridgeRequestError("NOT_FOUND", "no such attachment")
    return (gone ? goneQueue : openQueue)(op, args)
  })
  await mount(model, "open")
  await vi.waitFor(() => expect(document.querySelector('button[aria-label="Edit"]')).not.toBeNull())
  await press("Edit")
  await press("Open image.png")
  await vi.waitFor(() => expect(dialog.get()).not.toBeNull())
  await act(async () => dialog.set(null))

  gone = true
  await mount(model, "gone")
  await vi.waitFor(() => expect(document.querySelector('button[aria-label="Edit"]')).not.toBeNull())
  await press("Edit")
  await vi.waitFor(() => expect(box().textContent).toContain("This image is no longer on the computer."))
  expect(words()).toBe("look")
  await submit()
  await vi.waitFor(() => expect(sent).toEqual([`look\n\nimages[0]: ${SHOT}`]))
})

test("editing a queued message the server no longer has says so and leaves the box empty", async () => {
  let queued = true
  const { model } = start((op) => {
    if (op === "queue.list")
      return { items: queued ? [{ id: "q-gone", tabId: "gone-edit", text: SENT, waits: "engine" }] : [] }
    if (op === "queue.cancel") {
      queued = false
      return { cancelled: false, reason: "not-found" }
    }
    return undefined
  })
  await mount(model, "gone-edit", false)
  await vi.waitFor(() => expect(document.querySelector('button[aria-label="Edit"]')).not.toBeNull())
  await press("Edit")
  await vi.waitFor(() => expect(toasts.get().map((item) => item.text)).toContain(t("chatbar.queueGone")))
  expect(words() ?? "").toBe("")
  await vi.waitFor(() => expect(document.querySelector('button[aria-label="Edit"]')).toBeNull())
})

const DESK_PDF = "/Users/me/Desktop/the spec.pdf"
const DESK_SHOT = "/Users/me/Desktop/shot.png"
for (const [name, tab, refs, files] of [
  ["a picture and a PDF from the desktop", "desk-both", `images[0]: ${SHOT}\npdf[1]: ${DESK_PDF}`, ["image.png", "the spec.pdf"]],
  ["only a PDF from the desktop", "desk-pdf", `pdf[0]: ${DESK_PDF}`, ["the spec.pdf"]],
  ["a picture Rove could not copy", "desk-shot", `images[0]: ${DESK_SHOT}`, ["shot.png"]],
] as const)
  test(`a message the terminal app sent with ${name} comes back with its files`, async () => {
    const text = `look at\nimages[4]: ${DESK_SHOT}\nfirst\n\n${refs}`
    const { model, sent } = start((op, args) => {
      if (op === "attachment.get" && args.path === DESK_SHOT)
        throw new BridgeRequestError("BAD_ARGS", "path is not a stored attachment")
      return held(tab, text)(op, args)
    })
    await mount(model, tab)
    await vi.waitFor(() => expect(document.querySelector('button[aria-label="Edit"]')).not.toBeNull())
    await press("Edit")
    expect(words()).toBe(`look at\nimages[4]: ${DESK_SHOT}\nfirst`)
    expect(tiles()).toEqual([...files])
    expect(document.querySelector('button[aria-label="Open shot.png"]')).toBeNull()
    await submit()
    await vi.waitFor(() => expect(sent).toEqual([text]))
  })

test("typed words that only look like an attachment stay in the text", async () => {
  const typed = `the log says\nimages[0]: ${SHOT}\nwhy?\n\nimages[1]: /tmp/shot.png\nfiles[0]: notes.md`
  const { model, sent } = start(held("typed", typed))
  await mount(model, "typed")
  await vi.waitFor(() => expect(document.querySelector('button[aria-label="Edit"]')).not.toBeNull())
  await press("Edit")
  expect(words()).toBe(typed)
  expect(tiles()).toEqual([])
  await submit()
  await vi.waitFor(() => expect(sent).toEqual([typed]))
})

test("a message that comes back ahead of a half-typed one keeps its files first", async () => {
  const other = `${DIR}/attach-20261228-55ee01aa-new.png`
  const { model } = start(held("order"))
  setDraft(draftKey("T1", "order"), "half typed")
  sessionStorage.setItem(
    "rove.web.attach.T1/order",
    JSON.stringify([{ id: "1", name: "new.png", mime: "", path: other, kind: "image" }]),
  )
  await reclaimQueued(model, "T1", "order")
  await mount(model, "order")
  expect(getDraft(draftKey("T1", "order"))).toBe("match this\nhalf typed")
  expect(tiles()).toEqual(["image.png", "spec.pdf", "run.log", "new.png"])
})
