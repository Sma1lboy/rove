// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BrowserImportWizard } from "rove-web/src/browser/browser-import-wizard.tsx"
import type { DesktopBrowserSource } from "rove-web/src/browser/desktop-browser.ts"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { RewindDialog } from "rove-web/src/transcript/rewind/rewind-dialog.tsx"
import { BrowserSettingsSection } from "rove-web/src/settings/settings-browser.tsx"
import { dialog, toasts } from "rove-web/src/ui.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

vi.hoisted(() => {
  for (const name of ["localStorage", "sessionStorage"])
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: { getItem: () => null, setItem() {}, removeItem() {} },
    })
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver, CSS: { escape: String } })
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot>
beforeEach(() => {
  locale.set("en")
  toasts.set([])
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  dialog.set(null)
  Reflect.deleteProperty(window, "roveDesktop")
})
const press = (label: string) =>
  act(async () => [...document.querySelectorAll("button")].find((one) => one.textContent === label)?.click())
const said = () => toasts.get().map((one) => one.text)

describe("cookie import", () => {
  const source = (id: "chrome" | "firefox", name: string): DesktopBrowserSource => ({
    id,
    name,
    engine: id === "chrome" ? "chromium" : "firefox",
    profiles: [{ id: "Default", name: "Default" }],
    status: "ready",
    running: false,
  })
  const ok = (imported: number, skipped = 0) => ({ ok: true, imported, skipped, domains: ["github.com"] })
  const locked = { ok: false, code: "BROWSER_LOCKED", message: "locked" }

  async function wizard(...replies: (object | Promise<object>)[]) {
    const importBrowserCookies = vi.fn(async () => replies.shift())
    Reflect.set(window, "roveDesktop", { browser: { importBrowserCookies } })
    const sources = [source("chrome", "Chrome"), source("firefox", "Firefox")]
    const initialSelection = sources.map(({ id }) => ({ sourceId: id }))
    const closed = vi.fn()
    await act(async () =>
      root.render(<BrowserImportWizard sources={sources} initialSelection={initialSelection} onClose={closed} />),
    )
    await press("Import from 2 browsers")
    expect(importBrowserCookies).toHaveBeenCalled()
    return closed
  }

  test("when everything came in, one notice says so and the wizard closes", async () => {
    const closed = await wizard(ok(3), ok(4))
    expect(closed).toHaveBeenCalledTimes(1)
    expect(said()).toEqual(["Imported 7 cookies from Chrome, Firefox"])
  })

  test.each([
    ["a browser failed", [ok(3), locked], "Imported 3 cookies with issues"],
    ["some cookies were skipped", [ok(3), ok(4, 2)], "Imported 7 cookies"],
    ["nothing came in", [ok(0), ok(0)], "No matching cookies imported"],
  ])("when %s, the last step says it and no notice does", async (_, replies, title) => {
    const closed = await wizard(...replies)
    expect(closed).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain(title)
    expect(said()).toEqual([])
  })

  test("a retry that brings in the rest closes the wizard with the whole count", async () => {
    const closed = await wizard(ok(3), locked, ok(5))
    await press("Retry failed")
    expect(closed).toHaveBeenCalledTimes(1)
    expect(said()).toEqual(["Imported 8 cookies from Chrome, Firefox"])
  })

  test("a wizard closed while importing still gives the result, and closes nothing opened since", async () => {
    let finish = (_: object) => {}
    const closed = await wizard(ok(3), new Promise<object>((done) => (finish = done)))
    await act(async () => root.render(null))
    await act(async () => finish(locked))
    expect(closed).not.toHaveBeenCalled()
    expect(said()).toEqual(["Imported 3 cookies from Chrome"])
  })
})

describe("focus after a cookie import in Settings", () => {
  const profile = [{ id: "Default", name: "Default" }]
  const chrome = { id: "chrome", name: "Chrome", engine: "chromium", profiles: profile, status: "ready", running: false }

  async function imported(skipped: number) {
    const listed = { ok: true, sources: [chrome] }
    let lists = 0
    const browser = {
      listBrowserSources: () => (lists++ === 0 ? Promise.resolve(listed) : new Promise(() => {})),
      importBrowserCookies: async () => ({ ok: true, imported: 3, skipped, domains: ["github.com"] }),
    }
    Reflect.set(window, "roveDesktop", { browser })
    await act(async () => root.render(<BrowserSettingsSection />))
    const opener = [...document.querySelectorAll("button")].find((one) => one.textContent === "Import")
    opener?.focus()
    await act(async () => opener?.click())
    const submit = document.querySelector<HTMLElement>("dialog button[type=submit]")
    submit?.focus()
    await act(async () => submit?.click())
    return opener
  }
  const settled = () => act(() => new Promise<void>((done) => setTimeout(done, 20)))

  test("goes back to Import when the wizard closes by itself, while the page still reads again", async () => {
    const opener = await imported(0)
    await settled()
    expect(document.querySelector("dialog")).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  test("goes back to Import after Done", async () => {
    const opener = await imported(2)
    await press("Done")
    await settled()
    expect(document.querySelector("dialog")).toBeNull()
    expect(document.activeElement).toBe(opener)
  })
})

describe("going back to a message", () => {
  const goBack = async (reply: object) => {
    const client = new BridgeClient("ws://test", "test")
    const done = vi.fn()
    vi.spyOn(client, "request").mockImplementation((async (op: string) => {
      if (op === "chat.rewindPreview")
        return { running: false, commands: false, conversation: { available: true }, files: { available: false, reason: "NO_SNAPSHOT" } }
      return op === "chat.rewind" ? { files: [], queued: [], ...reply } : {}
    }) as never)
    const entry = { ref: "u1", text: "fix it", role: "user", at: "2026-12-29T00:00:00Z", index: 0 }
    await act(async () =>
      root.render(
        <RewindDialog model={new AppModel(client)} taskId="t" tabId="tab-1" entry={entry as never} onDone={done} />,
      ),
    )
    await press("Go back to here")
    await act(() => new Promise<void>((drawn) => requestAnimationFrame(() => drawn())))
    expect(done).toHaveBeenCalledTimes(1)
  }

  test("the row in the chat says it, so no notice does", async () => {
    await goBack({})
    expect(said()).toEqual([])
  })

  test("a notice names files that were set aside", async () => {
    await goBack({ aside: ["/w/.rove-aside/notes.md"] })
    expect(said()).toHaveLength(1)
    expect(said()[0]).toContain("notes.md")
  })
})
