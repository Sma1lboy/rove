// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, test, vi } from "vitest"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { NewSessionView } from "rove-web/src/new-session-page.tsx"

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
  await act(async () => root?.unmount())
  root = undefined
  localStorage.clear()
  sessionStorage.clear()
  vi.restoreAllMocks()
})

interface MockReply {
  readonly op: string
  readonly args: Record<string, unknown> | undefined
}

function setup(overrides: Record<string, (args?: Record<string, unknown>) => unknown> = {}) {
  const client = new BridgeClient("ws://test", "test")
  const calls: MockReply[] = []
  vi.spyOn(client, "onOpen").mockImplementation((fn) => {
    fn()
    return () => {}
  })
  vi.spyOn(client, "request").mockImplementation(async (op, args) => {
    calls.push({ op, args })
    const custom = overrides[op]
    if (custom) return custom(args) as never
    if (op === "repos.list") return { repos: ["/w/finda-app"] } as never
    if (op === "fs.subdirs") {
      const path = String(args?.path ?? "")
      if (path === "~/") return { base: "/w/", home: "/w", names: ["finda-app", "finda-kb-sync"], git: ["finda-app", "finda-kb-sync"], dir: "/w" } as never
      if (path === "/w/finda-kb-sync/")
        return { base: "/w/finda-kb-sync/", home: "/w", names: [], git: [], dir: "/w/finda-kb-sync" } as never
      return { base: "/w/", home: "/w", names: ["finda-app", "finda-kb-sync"], git: ["finda-app", "finda-kb-sync"], dir: "/w" } as never
    }
    if (op === "github.repos")
      return {
        repos: [{ nameWithOwner: "acme/extra-lib", description: "shared lib", isPrivate: false }],
      } as never
    if (op === "repo.probe")
      return { ok: true, repo: String(args?.path ?? ""), branches: ["main"], current: "main" } as never
    if (op === "engines.list") return { engines: [{ id: "claude", name: "Claude", ready: true }] } as never
    if (op === "machines.list") return { machines: [] } as never
    if (op === "voice.status") return { available: false } as never
    return {} as never
  })
  const model = new AppModel(client)
  return { model, calls }
}

const flush = () => act(async () => void (await Promise.resolve()))

function buttonByText(needle: string): HTMLButtonElement {
  const hit = [...document.querySelectorAll("button")].find((el) => el.textContent?.includes(needle))
  if (!hit) throw new Error(`missing button matching ${needle}`)
  return hit
}

function repoChip(): HTMLButtonElement {
  const hit = container.querySelector<HTMLButtonElement>('button[data-field="repo"]')
  if (!hit) throw new Error("missing repo chip")
  return hit
}

function click(el: Element, init: MouseEventInit = {}) {
  return act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }))
  })
}

function press(el: Element, key: string, init: KeyboardEventInit = {}) {
  return act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }))
  })
}

describe("NewSessionView multi-repo picker", () => {
  test("shift-clicking Use folder keeps the primary repo, appends the folder, and marks it picked", async () => {
    const { model } = setup()
    root = createRoot(container)
    await act(async () => root?.render(<NewSessionView model={model} seed={{ repo: "/w/finda-app" }} />))
    await flush()
    await click(repoChip())
    await flush()

    await click(buttonByText("Open folder"))
    await flush()
    await click(buttonByText("finda-kb-sync/"))
    await flush()

    const useButton = buttonByText('Use "finda-kb-sync"')
    await click(useButton, { shiftKey: true })
    await flush()

    expect(repoChip().textContent).toBe("finda-app +1")
    expect(useButton.getAttribute("aria-current")).toBe("true")

    await click(buttonByText("Back"))
    await flush()
    const addedRow = buttonByText("finda-kb-sync")
    expect(addedRow.getAttribute("aria-current")).toBe("true")

    await click(addedRow, { shiftKey: true })
    await flush()
    expect(repoChip().textContent).toBe("finda-app")
  })

  test("Shift+Enter on Use folder adds the folder without replacing primary; plain click replaces it", async () => {
    const { model } = setup()
    root = createRoot(container)
    await act(async () => root?.render(<NewSessionView model={model} seed={{ repo: "/w/finda-app" }} />))
    await flush()
    await click(repoChip())
    await flush()

    await click(buttonByText("Open folder"))
    await flush()
    await click(buttonByText("finda-kb-sync/"))
    await flush()

    const input = document.querySelector<HTMLInputElement>('input:not([type="file"])')
    if (!input) throw new Error("missing folder browser input")
    await press(input, "ArrowDown")
    await press(input, "Enter", { shiftKey: true })
    await flush()

    expect(repoChip().textContent).toBe("finda-app +1")

    await click(buttonByText('Use "finda-kb-sync"'))
    await flush()
    expect(repoChip().textContent).toBe("finda-kb-sync")
  })

  test("shift-clicking a GitHub repository appends it, and Start hands its clone to the daemon", async () => {
    const { model, calls } = setup({
      "task.spawn": () => ({ taskIds: [], pendingStartId: "L1" }),
    })
    root = createRoot(container)
    await act(async () =>
      root?.render(<NewSessionView model={model} seed={{ repo: "/w/finda-app", prompt: "wire lib" }} />),
    )
    await flush()
    await click(repoChip())
    await flush()

    const ghRow = buttonByText("acme/extra-lib")
    await click(ghRow, { shiftKey: true })
    await flush()

    expect(repoChip().textContent).toBe("finda-app +1")
    expect(ghRow.getAttribute("aria-current")).toBe("true")
    expect(buttonByText("Worktree").disabled).toBe(true)

    const form = container.querySelector("form")
    if (!form) throw new Error("missing form")
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    await flush()

    expect(calls.some((c) => c.op === "repo.clone")).toBe(false)
    expect(calls.find((c) => c.op === "task.spawn")?.args).toMatchObject({
      repo: "/w/finda-app",
      clones: ["acme/extra-lib"],
    })
  })

  test("attaching an image first keeps it rendered and pins the card into view when the mobile keyboard opens and text grows", async () => {
    const vvListeners = new Set<() => void>()
    const prevVV = window.visualViewport
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: {
        addEventListener: (type: string, fn: () => void) => type === "resize" && vvListeners.add(fn),
        removeEventListener: (type: string, fn: () => void) => type === "resize" && vvListeners.delete(fn),
      },
    })
    try {
      const { model } = setup({
        "attachment.put": () => ({ path: "/tmp/shot.png", kind: "image" }),
      })
      root = createRoot(container)
      await act(async () => root?.render(<NewSessionView model={model} seed={{ repo: "/w/finda-app", prompt: "" }} />))
      await flush()

      const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')
      if (!fileInput) throw new Error("missing file input")
      const shot = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "shot.png", { type: "image/png" })
      Object.defineProperty(fileInput, "files", { configurable: true, value: [shot] })
      await act(async () => {
        fileInput.dispatchEvent(new Event("change", { bubbles: true }))
      })
      await flush()
      await flush()

      expect(container.querySelectorAll('[data-field="attachments"] li')).toHaveLength(1)

      const scroller = container.firstElementChild as HTMLDivElement
      Object.defineProperty(scroller, "scrollHeight", { configurable: true, get: () => 400 })
      scroller.scrollTop = 0

      document.documentElement.setAttribute("data-keyboard", "")
      await act(async () => {
        for (const fn of vvListeners) fn()
      })
      expect(scroller.scrollTop).toBe(400)

      scroller.scrollTop = 0
      const ta = container.querySelector<HTMLTextAreaElement>("textarea")
      if (!ta) throw new Error("missing textarea")
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
      await act(async () => {
        setter?.call(ta, "first line\nsecond line\nthird line")
        ta.dispatchEvent(new Event("input", { bubbles: true }))
      })
      await flush()

      expect(container.querySelectorAll('[data-field="attachments"] li')).toHaveLength(1)
      expect(scroller.scrollTop).toBe(400)
    } finally {
      document.documentElement.removeAttribute("data-keyboard")
      Object.defineProperty(window, "visualViewport", { configurable: true, value: prevVV })
    }
  })
})

describe("New session recovery", () => {
  async function submitTwice() {
    const form = container.querySelector("form")
    if (!form) throw new Error("missing form")
    await act(async () => {
      for (let i = 0; i < 2; i++) form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
  }

  test("retry reuses the created checkout, including uploaded files and the selected engine", async () => {
    const { model, calls } = setup({
      "task.openCheckout": () => ({ taskId: "existing" }),
      "tab.new": () => {
        throw new BridgeRequestError("SESSION_FAILED", "Engine unavailable", { taskId: "existing" })
      },
      "tab.send": () => ({ delivered: true }),
    })
    sessionStorage.setItem(
      "rove.web.newSession.attachments",
      JSON.stringify([{ id: "shot", name: "shot.png", path: "/tmp/shot.png", mime: "image/png", size: 10 }]),
    )
    root = createRoot(container)
    await act(async () =>
      root?.render(
        <NewSessionView model={model} seed={{ repo: "/w/finda-app", prompt: "Review checkout", worktree: false }} />,
      ),
    )
    await submitTwice()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Engine unavailable")
    expect(container.querySelector("textarea")?.value).toBe("Review checkout")
    expect(container.querySelectorAll('[data-field="attachments"] li')).toHaveLength(1)
    await click(buttonByText("Retry"))
    expect(calls.filter((c) => c.op === "task.openCheckout")).toHaveLength(1)
    expect(calls.filter((c) => c.op === "tab.new")).toHaveLength(1)
    expect(calls.find((c) => c.op === "task.openCheckout")?.args?.engine).toBe("claude")
    expect(calls.find((c) => c.op === "tab.send")?.args).toEqual({
      taskId: "existing",
      prompt: "Review checkout\n\nimages[0]: /tmp/shot.png",
    })
    expect(sessionStorage.getItem("rove.web.newSession.attachments")).toBe("[]")
  })

  test("failed worktree delivery sends the edited prompt to the existing session", async () => {
    const { model, calls } = setup({
      "task.spawn": () => {
        throw new BridgeRequestError("SESSION_FAILED", "Start failed", { taskId: "T1" })
      },
      "tab.send": () => ({ delivered: true }),
    })
    root = createRoot(container)
    await act(async () =>
      root?.render(<NewSessionView model={model} seed={{ repo: "/w/finda-app", prompt: "First" }} />),
    )
    const branch = () => container.querySelector('[data-field="branch"]')
    expect(branch()).not.toBeNull()
    await click(buttonByText("Worktree"))
    expect(branch()).toBeNull()
    await click(buttonByText("Worktree"))
    expect(branch()).not.toBeNull()
    await submitTwice()
    const area = container.querySelector("textarea")
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area, "Revised")
      area?.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await click(buttonByText("Retry"))
    expect(calls.filter((c) => c.op === "task.spawn")).toHaveLength(1)
    expect(calls.find((c) => c.op === "tab.send")?.args).toEqual({ taskId: "T1", prompt: "Revised" })
  })

  test("losing the reply to creation blocks another submit", async () => {
    const { model, calls } = setup({
      "task.openScratch": () => {
        throw new BridgeRequestError("NOT_CONNECTED", "connection lost")
      },
    })
    root = createRoot(container)
    await act(async () => root?.render(<NewSessionView model={model} seed={{ ungrouped: true, prompt: "Try once" }} />))
    await submitTwice()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Check Sessions")
    await submitTwice()
    expect(calls.filter((c) => c.op === "task.openScratch")).toHaveLength(1)
  })
})
