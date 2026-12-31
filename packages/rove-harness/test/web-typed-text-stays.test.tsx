// @vitest-environment jsdom
import { type ReactNode, act } from "react"
import { createRoot } from "react-dom/client"
import { BotFile } from "rove-web/src/bots/bot-file.tsx"
import { RoleDialog } from "rove-web/src/bots/bot-roles.tsx"
import { openNewBot } from "rove-web/src/bots/bots-dialog.tsx"
import { ArtifactNotesBar } from "rove-web/src/artifacts/artifact-notes-bar.tsx"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { IssueDrawer } from "rove-web/src/kanban/kanban-drawer.tsx"
import { AppModel } from "rove-web/src/model.ts"
import { ForkComposer } from "rove-web/src/new-session/continue-chat-dialog.tsx"
import { RoutineComposer } from "rove-web/src/routines/routine-composer.tsx"
import { FeedbackSection } from "rove-web/src/settings/settings-feedback.tsx"
import { useStore } from "rove-web/src/store.ts"
import { TermComposer } from "rove-web/src/terminal/composer/term-composer.tsx"
import { draftKey, getDraft, restoreDrafts, setDraft } from "rove-web/src/terminal/composer/term-drafts.ts"
import { closeDialog, dialog, newSession, openNewSessionFrom, toasts } from "rove-web/src/ui.ts"
import { holdPage } from "rove-web/src/unsent/pages.ts"
import { afterEach, expect, test, vi } from "vitest"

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
  HTMLImageElement.prototype.decode = () => Promise.resolve()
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
    dialog.set(null)
    newSession.set(null)
    toasts.set([])
  })
  root = undefined
  sessionStorage.clear()
  restoreDrafts()
  vi.restoreAllMocks()
})

let fails = false
function start() {
  fails = false
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation((async (op: string) => {
    if (op === "bots.files") return { files: { "SOUL.md": "Be brief." } }
    if (op === "bots.engines" || op === "engines.list") return { engines: [] }
    if (fails) throw new Error("offline")
    return op === "feedback.send" ? { filed: true, url: "https://x.test/1", number: 1 } : {}
  }) as never)
  const model = new AppModel(client)
  model.tasks.set({ tasks: [{ id: "T1", label: "Fix login", branch: "main", repo: "/w/a", kind: "task" }] } as never)
  return model
}

const Dialogs = () => <>{useStore(dialog)}</>
const show = async (node: ReactNode) => {
  root ??= createRoot(container)
  await act(async () => root?.render(node))
}
const field = (at = "textarea") => document.querySelector(at) as HTMLTextAreaElement
const type = (text: string, at?: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field(at)), "value")?.set?.call(field(at), text)
    field(at).dispatchEvent(new Event("input", { bubbles: true }))
  })
const press = (key: string) =>
  act(async () => {
    field().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
  })
const click = (name: string) =>
  act(async () => {
    const button = [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
    )
    if (!button) throw new Error(`no ${name} button in ${document.body.textContent}`)
    button.click()
  })
const reload = async () => {
  await act(async () => root?.unmount())
  root = undefined
  restoreDrafts()
}

const card = { id: 7, title: "", status: "open", created: "2026-12-22", body: "" } as const
const FORMS: Record<string, { open: (model: AppModel) => void; submit?: string; reach?: () => Promise<void> }> = {
  routine: {
    open: (model) =>
      dialog.set(
        <RoutineComposer model={model} repos={["/w/a"]} tasks={[]} onSubmit={() => model.client.request("routine.create") as never} />,
      ),
  },
  "kanban card": {
    open: (model) =>
      dialog.set(
        <IssueDrawer
          model={model}
          repo="/w/a"
          issue={card}
          mode="create"
          engines={[]}
          defaultEngine="claude"
          onOutcome={() => model.client.request("issue.create") as never}
        />,
      ),
  },
  "new bot": {
    open: (model) => openNewBot(model),
    reach: () =>
      act(async () => {
        const row = [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Something else"))
        row?.click()
      }),
  },
  "bot role": {
    open: (model) =>
      dialog.set(<RoleDialog model={model} role={{ id: "r1", name: "Scout", purpose: "" }} onDone={closeDialog} />),
  },
}

for (const [name, form] of Object.entries(FORMS))
  test(`${name}: closing it asks nothing, and the text is back after closing and after a reload`, async () => {
    const model = start()
    const open = async () => {
      await show(<Dialogs />)
      await act(async () => form.open(model))
      await form.reach?.()
    }
    await open()
    await type("half a thought")
    await press("Escape")
    expect(dialog.get()).toBeNull()
    expect(document.querySelector("[data-discard-ask]")).toBeNull()
    await open()
    expect(field().value).toBe("half a thought")
    await reload()
    await act(async () => dialog.set(null))
    await open()
    expect(field().value).toBe("half a thought")
  })

test("a card that could not be saved keeps its text; once saved the form is empty again", async () => {
  const model = start()
  const open = async () => {
    await show(<Dialogs />)
    await act(async () => FORMS["kanban card"]?.open(model))
  }
  await open()
  await type("Parser", "dialog input")
  await type("half a thought")
  fails = true
  await click("Save")
  expect(document.body.textContent).toContain("offline")
  await act(async () => dialog.set(null))
  await open()
  expect(field().value).toBe("half a thought")
  fails = false
  await click("Save")
  expect(dialog.get()).toBeNull()
  await open()
  expect([field("dialog input").value, field().value]).toEqual(["", ""])
})

test("Cancel clears a routine and offers it back", async () => {
  const model = start()
  await show(<Dialogs />)
  await act(async () => FORMS.routine?.open(model))
  await type("half a thought")
  await click("Cancel")
  const undo = toasts.get().at(-1)?.action
  await act(async () => FORMS.routine?.open(model))
  expect(field().value).toBe("")
  await act(async () => dialog.set(null))
  await act(async () => undo?.run())
  expect(field().value).toBe("half a thought")
})

test("a fork's message returns after a reload, and only for its own session", async () => {
  const model = start()
  const open = async (id: string) => {
    openNewSessionFrom({ forkOf: id })
    const seed = newSession.get()
    if (!seed) throw new Error("no fork")
    await show(<ForkComposer key={id} model={model} taskId={id} seed={seed} />)
  }
  await open("T1")
  await type("try the other way")
  await press("Escape")
  expect(newSession.get()).toBeNull()
  await reload()
  await open("T2")
  expect(field().value).toBe("")
  await open("T1")
  expect(field().value).toBe("try the other way")
})

test("a file that fails to upload after Send stops the message instead of going missing", async () => {
  const model = start()
  let fail = () => {}
  const answer = vi.mocked(model.client.request).getMockImplementation() as (op: string) => Promise<unknown>
  vi.mocked(model.client.request).mockImplementation(((op: string) =>
    op === "attachment.put" ? new Promise((_, reject) => (fail = () => reject(new Error("disk full")))) : answer(op)) as never)
  openNewSessionFrom({ forkOf: "T1" })
  await show(<ForkComposer model={model} taskId="T1" seed={newSession.get() as never} />)
  await type("match this")
  const form = document.querySelector("form") as HTMLFormElement
  const file = new File(["x"], "shot.txt")
  await act(async () => {
    form.dispatchEvent(Object.assign(new Event("drop", { bubbles: true }), { dataTransfer: { files: [file] } }))
  })
  await vi.waitFor(() => expect(model.client.request).toHaveBeenCalledWith("attachment.put", expect.anything()))
  await act(async () => form.requestSubmit())
  await act(async () => fail())
  await vi.waitFor(() => expect(document.body.textContent).toContain("out of disk space"))
  expect(vi.mocked(model.client.request).mock.calls.map(([op]) => op)).not.toContain("tab.forkTask")
  expect(field().value).toBe("match this")
})

test("feedback stays until it is filed", async () => {
  const model = start()
  await show(<FeedbackSection model={model} />)
  await type("the list jumps")
  await reload()
  await show(<FeedbackSection model={model} />)
  expect(field().value).toBe("the list jumps")
  fails = true
  await click("File as-is")
  expect(field().value).toBe("the list jumps")
  fails = false
  await click("File as-is")
  expect(field().value).toBe("")
})

test("a bot file's edit is put away with Escape and picked up by Edit", async () => {
  const model = start()
  const bar = () => show(<BotFile model={model} taskId="B1" name="SOUL.md" busy={false} text="Be brief." />)
  await bar()
  await click("Edit SOUL.md")
  await type("Be brief. Be kind.")
  await press("Escape")
  expect(field()).toBeNull()
  await click("Edit SOUL.md")
  expect(field().value).toBe("Be brief. Be kind.")
  await reload()
  await bar()
  expect(field().value).toBe("Be brief. Be kind.")
})

test("editing one file note leaves a half-written new one alone", async () => {
  const model = start()
  const bar = () => show(<ArtifactNotesBar model={model} taskId="T1" path="a.html" />)
  await bar()
  await act(async () => (document.querySelector("[aria-expanded]") as HTMLElement).click())
  await type("first")
  await click("Add note")
  await type("half a thought")
  await click("Edit")
  expect(field().value).toBe("first")
  await type("first, fixed")
  await click("Save")
  expect(document.querySelector("li")?.textContent).toContain("first, fixed")
  expect(field().value).toBe("half a thought")
})

for (const works of [true, false])
  test(`a file still uploading in the chat's box holds a send from the terminal's box, and ${works ? "goes with it" : "a failure stops it"}`, async () => {
    const model = start()
    const sent: { prompt: string }[] = []
    let settle = () => {}
    const upload = () =>
      new Promise((done, fail) => {
        settle = () => (works ? done({ path: "/h/a/shot.txt", kind: "file" }) : fail(new Error("disk full")))
      })
    const answer = vi.mocked(model.client.request).getMockImplementation() as (op: string) => Promise<unknown>
    vi.mocked(model.client.request).mockImplementation((async (op: string, args: { prompt: string }) => {
      if (op === "attachment.put") return upload()
      if (op !== "tab.send") return answer(op)
      sent.push(args)
      return { delivered: true }
    }) as never)
    const tab = works ? "tab-1" : "tab-2"
    await show(
      <>
        <TermComposer model={model} taskId="T1" tabId={tab} chat />
        <TermComposer model={model} taskId="T1" tabId={tab} />
      </>,
    )
    const [chat, terminal] = [...document.querySelectorAll<HTMLFormElement>("form[data-composer]")]
    const dataTransfer = { types: ["Files"], files: [new File(["x"], "shot.txt")] }
    await act(async () => {
      const row = chat?.querySelector('[data-tp-part="composer-row"]')
      row?.dispatchEvent(Object.assign(new Event("drop", { bubbles: true, cancelable: true }), { dataTransfer }))
    })
    await vi.waitFor(() => expect(model.client.request).toHaveBeenCalledWith("attachment.put", expect.anything()))
    await act(async () => setDraft(draftKey("T1", tab), "match this"))
    await act(async () => terminal?.requestSubmit())
    expect(sent).toEqual([])
    await act(async () => settle())
    if (works) await vi.waitFor(() => expect(sent).toHaveLength(1))
    else {
      await vi.waitFor(() => expect(document.body.textContent).toContain("out of disk space"))
      expect(toasts.get().some((one) => one.text.includes("out of disk space"))).toBe(false)
    }
    expect(sent.map((args) => args.prompt)).toEqual(works ? ["match this\n\nfiles[0]: /h/a/shot.txt"] : [])
    await vi.waitFor(() => expect(getDraft(draftKey("T1", tab))).toBe(works ? "" : "match this"))
  })

for (const works of [true, false])
  test(`words typed in the chat while a picture still uploads stay in the box when it ${works ? "is up" : "fails"}`, async () => {
    const model = start()
    const sent: string[] = []
    let settle = () => {}
    const answer = vi.mocked(model.client.request).getMockImplementation() as (op: string) => Promise<unknown>
    vi.mocked(model.client.request).mockImplementation((async (op: string, args: { prompt: string }) => {
      if (op === "attachment.put")
        return new Promise((done, fail) => {
          settle = () => (works ? done({ path: "/h/a/shot.png", kind: "image" }) : fail(new Error("disk full")))
        })
      if (op !== "tab.send") return answer(op)
      sent.push(args.prompt)
      return { delivered: true }
    }) as never)
    const tab = works ? "tab-5" : "tab-6"
    const key = draftKey("T1", tab)
    await show(<TermComposer model={model} taskId="T1" tabId={tab} chat />)
    const chat = document.querySelector<HTMLFormElement>("form[data-composer]")
    const dataTransfer = { types: ["Files"], files: [new File(["x"], "shot.png", { type: "image/png" })] }
    await act(async () => {
      const row = chat?.querySelector('[data-tp-part="composer-row"]')
      row?.dispatchEvent(Object.assign(new Event("drop", { bubbles: true, cancelable: true }), { dataTransfer }))
    })
    await vi.waitFor(() => expect(model.client.request).toHaveBeenCalledWith("attachment.put", expect.anything()))
    await act(async () => setDraft(key, "Fix this page"))
    await act(async () => chat?.requestSubmit())
    expect(chat?.querySelector("textarea")?.value).toBe("")
    expect(document.body.textContent).toContain("Fix this page")
    await act(async () => setDraft(key, "and then the footer"))
    await act(async () => settle())
    const left = works ? "and then the footer" : "Fix this page\nand then the footer"
    await vi.waitFor(() => expect(chat?.querySelector("textarea")?.value).toBe(left))
    expect(sent).toEqual(works ? ["Fix this page\n\nimages[0]: /h/a/shot.png"] : [])
  })

for (const [how, tab] of [["removed", "tab-3"], ["sent", "tab-4"]] as const)
  test(`a file ${how} from one message box is not put back by a later send from another`, async () => {
    holdPage()
    const model = start()
    const sent: string[] = []
    const answer = vi.mocked(model.client.request).getMockImplementation() as (op: string) => Promise<unknown>
    vi.mocked(model.client.request).mockImplementation((async (op: string, args: { prompt: string }) => {
      if (op !== "tab.send") return answer(op)
      sent.push(args.prompt)
      return { delivered: true }
    }) as never)
    const kept = `rove.web.attach.${draftKey("T1", tab)}`
    const file = { id: "a", name: "shot.txt", mime: "text/plain", kind: "file", path: "/h/a/shot.txt" }
    sessionStorage.setItem(kept, JSON.stringify([file]))
    await show(
      <>
        <TermComposer model={model} taskId="T1" tabId={tab} />
        <TermComposer model={model} taskId="T1" tabId="tab-9" />
      </>,
    )
    const say = async (at: number, id: string, text: string) => {
      await act(async () => setDraft(draftKey("T1", id), text))
      await act(async () => document.querySelectorAll<HTMLFormElement>("form[data-composer]")[at]?.requestSubmit())
      await vi.waitFor(() => expect(getDraft(draftKey("T1", id))).toBe(""))
    }
    expect(document.querySelectorAll("form[data-composer] li")).toHaveLength(1)
    if (how === "removed") await click("Remove shot.txt")
    else await say(0, tab, "match this")
    expect(sessionStorage.getItem(kept)).toBe("[]")
    await say(1, "tab-9", "something else")
    expect(sent).toEqual([...(how === "sent" ? ["match this\n\nfiles[0]: /h/a/shot.txt"] : []), "something else"])
    expect(sessionStorage.getItem(kept)).toBe("[]")
  })
