// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, test, vi } from "vitest"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { openTaskRow } from "rove-web/src/rail/rail-keys.ts"
import { TermComposer } from "rove-web/src/terminal/composer/term-composer.tsx"
import { draftKey } from "rove-web/src/terminal/composer/term-drafts.ts"
import { dialog, toast, toasts } from "rove-web/src/ui.ts"
import { ToastHost } from "rove-web/src/ui/controls/toaster.tsx"

const mediaState = vi.hoisted(() => ({
  coarse: false,
  narrow: false,
  narrowListeners: new Set<() => void>(),
}))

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
  window.matchMedia = ((query: string) => {
    const isNarrowQuery = query.includes("max-width")
    return {
      get matches() {
        return query.includes("pointer: coarse") ? mediaState.coarse : isNarrowQuery ? mediaState.narrow : false
      },
      addEventListener(_type: string, fn: () => void) {
        if (isNarrowQuery) mediaState.narrowListeners.add(fn)
      },
      removeEventListener(_type: string, fn: () => void) {
        if (isNarrowQuery) mediaState.narrowListeners.delete(fn)
      },
      addListener() {},
      removeListener() {},
    }
  }) as never
  Element.prototype.scrollIntoView = () => {}
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  dialog.set(null)
  toasts.set([])
  mediaState.coarse = false
  mediaState.narrow = false
  for (const fn of mediaState.narrowListeners) fn()
  localStorage.clear()
  sessionStorage.clear()
  vi.restoreAllMocks()
})

function makeModel(taskId = "T1") {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(() => new Promise(() => {}))
  const model = new AppModel(client)
  model.tasks.set({ tasks: [{ id: taskId, label: "Helper Bot" }], gates: [], attention: [] } as never)
  model.select(taskId, "tab-1")
  return model
}

describe("chat composer focus and toast placement", () => {
  test("re-selecting an already-open session from the sidebar moves focus into the composer, ignoring a hidden terminal", async () => {
    const model = makeModel("T1")
    root = createRoot(container)
    await act(async () =>
      root?.render(
        <div>
          <nav className="rail">
            <button type="button" data-row="T1">
              Helper Bot
            </button>
          </nav>
          <div style={{ visibility: "hidden" }}>
            <div className="split-leaf is-active">
              <div data-stream="T1::tab-1">
                <textarea className="xterm-helper-textarea" />
              </div>
            </div>
          </div>
          <TermComposer model={model} taskId="T1" tabId="tab-1" inPackage={{}} chat lead />
        </div>,
      ),
    )

    const railBtn = container.querySelector<HTMLButtonElement>(".rail button")
    const composer = container.querySelector<HTMLTextAreaElement>('[data-tp-part="composer-input"]')
    const hiddenStream = container.querySelector<HTMLElement>("[data-stream]")
    if (!railBtn || !composer || !hiddenStream) throw new Error("missing test elements")
    vi.spyOn(hiddenStream, "getClientRects").mockReturnValue([new DOMRect(0, 0, 400, 300)] as never)

    railBtn.focus()
    expect(document.activeElement).toBe(railBtn)

    await act(async () => openTaskRow(model, "T1"))
    expect(document.activeElement).toBe(composer)
  })

  test("re-selecting an already-open session does not steal focus from a dialog, touch screen, field, or visible terminal", async () => {
    const model = makeModel("T1")
    root = createRoot(container)
    await act(async () =>
      root?.render(
        <div>
          <nav className="rail">
            <button type="button" data-row="T1">
              Helper Bot
            </button>
          </nav>
          <input type="text" data-other-field />
          <div className="term-host">
            <textarea data-term-field />
          </div>
          <TermComposer model={model} taskId="T1" tabId="tab-1" inPackage={{}} chat lead />
        </div>,
      ),
    )

    const railBtn = container.querySelector<HTMLButtonElement>(".rail button")
    const otherField = container.querySelector<HTMLInputElement>("[data-other-field]")
    const termField = container.querySelector<HTMLTextAreaElement>("[data-term-field]")
    if (!railBtn || !otherField || !termField) throw new Error("missing test elements")

    otherField.focus()
    await act(async () => model.select("T1"))
    expect(document.activeElement).toBe(otherField)

    termField.focus()
    await act(async () => model.select("T1"))
    expect(document.activeElement).toBe(termField)

    railBtn.focus()
    dialog.set(<div />)
    await act(async () => model.select("T1"))
    expect(document.activeElement).toBe(railBtn)
    dialog.set(null)

    mediaState.coarse = true
    railBtn.focus()
    await act(async () => model.select("T1"))
    expect(document.activeElement).toBe(railBtn)
  })

  test("removing an attachment thumbnail returns focus to the composer input", async () => {
    const model = makeModel("T-PICTURE")
    const shot = {
      id: "att-1",
      name: "shot.png",
      size: 640,
      mime: "image/png",
      path: "/tmp/shot.png",
      kind: "image",
    }
    sessionStorage.setItem(`rove.web.attach.${draftKey("T-PICTURE", "tab-1")}`, JSON.stringify([shot]))

    root = createRoot(container)
    await act(async () =>
      root?.render(<TermComposer model={model} taskId="T-PICTURE" tabId="tab-1" inPackage={{}} chat lead />),
    )

    const removeBtn = container.querySelector<HTMLButtonElement>('[data-field="attachments"] button[aria-label^="Remove"]')
    const composer = container.querySelector<HTMLTextAreaElement>('[data-tp-part="composer-input"]')
    if (!removeBtn || !composer) throw new Error("missing attachment remove button or composer")

    removeBtn.focus()
    expect(document.activeElement).toBe(removeBtn)

    await act(async () => {
      removeBtn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
    })

    expect(container.querySelector('[data-field="attachments"]')).toBeNull()
    expect(document.activeElement).toBe(composer)
  })

  test("ToastHost anchors at bottom-right on desktop and top-center on narrow screens", async () => {
    root = createRoot(container)
    await act(async () => root?.render(<ToastHost />))
    await act(async () => toast("Held until this turn ends"))

    const desktopToaster = await vi.waitFor(() => {
      const el = container.querySelector<HTMLElement>("[data-sonner-toaster]")
      expect(el).not.toBeNull()
      return el
    })
    expect(desktopToaster?.getAttribute("data-y-position")).toBe("bottom")
    expect(desktopToaster?.getAttribute("data-x-position")).toBe("right")
    expect(desktopToaster?.style.getPropertyValue("--offset-bottom")).toBe("16px")
    expect(desktopToaster?.style.getPropertyValue("--offset-right")).toBe("16px")

    await act(async () => {
      mediaState.narrow = true
      for (const fn of mediaState.narrowListeners) fn()
    })

    const narrowToaster = container.querySelector<HTMLElement>("[data-sonner-toaster]")
    expect(narrowToaster).not.toBeNull()
    expect(narrowToaster?.getAttribute("data-y-position")).toBe("top")
    expect(narrowToaster?.getAttribute("data-x-position")).toBe("center")
    expect(narrowToaster?.style.getPropertyValue("--mobile-offset-top")).toBe("52px")
  })
})
