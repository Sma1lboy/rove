// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, test, vi } from "vitest"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { promptDraft } from "rove-web/src/new-session/new-session-draft.ts"
import { NewSessionView } from "rove-web/src/new-session/new-session-page.tsx"
import { followSelection } from "rove-web/src/shell/selection/follow-selection.ts"
import { restoreDrafts } from "rove-web/src/terminal/composer/term-drafts.ts"
import { newSession, toasts } from "rove-web/src/ui.ts"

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
  restoreDrafts()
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
    if (op === "task.tabs") return { tabs: [] } as never
    if (op === "voice.status") return { available: false } as never
    return {} as never
  })
  const model = new AppModel(client)
  return { model, calls }
}

const flush = () => act(async () => void (await Promise.resolve()))

function buttonByText(needle: string): HTMLElement {
  const hit = [...document.querySelectorAll<HTMLElement>('button, [role="option"]')].find((el) =>
    el.textContent?.includes(needle),
  )
  if (!hit) throw new Error(`missing button matching ${needle}`)
  return hit
}

function repoChip(): HTMLButtonElement {
  const hit = container.querySelector<HTMLButtonElement>('button[data-field="repo"]')
  if (!hit) throw new Error("missing repo chip")
  return hit
}

function lookInside(name: string): HTMLElement {
  const hit = document.querySelector<HTMLElement>(`button[aria-label="Look inside ${name}"]`)
  if (!hit) throw new Error(`missing arrow of ${name}`)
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
    await click(lookInside("finda-kb-sync"))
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
    await click(lookInside("finda-kb-sync"))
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

describe("After a folder is picked", () => {
  async function openBrowser(pointer: "fine" | "coarse" = "fine") {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) => ({ matches: query === `(pointer: ${pointer})`, addEventListener() {}, removeEventListener() {} }) as never,
    )
    const { model } = setup({
      "fs.subdirs": (args) =>
        /^\/w\/.+\/$/.test(String(args?.path))
          ? { base: args?.path, home: "/w", names: ["deep"], git: [], dir: String(args?.path).slice(0, -1) }
          : { base: "/w/", home: "/w", names: ["finda-kb-sync", "notes"], git: ["finda-kb-sync"], dir: "/w" },
    })
    root = createRoot(container)
    await act(async () => root?.render(<NewSessionView model={model} seed={{ ungrouped: true }} />))
    await flush()
    repoChip().focus()
    await click(repoChip())
    await flush()
  }
  const area = () => container.querySelector("textarea")

  test("a click on a git folder uses it at once; a plain folder opens, and so does a git folder's arrow", async () => {
    await openBrowser()
    await click(buttonByText("Open folder"))
    await flush()
    await click(buttonByText("notes/"))
    await flush()
    expect(buttonByText("deep/")).toBeTruthy()
    await click(buttonByText(".."))
    await flush()
    await click(buttonByText("finda-kb-sync/"))
    await flush()
    expect(repoChip().textContent).toBe("finda-kb-sync")
    expect(document.activeElement).toBe(area())
  })

  test("the right arrow looks inside a git folder without using it", async () => {
    await openBrowser()
    await click(buttonByText("Open folder"))
    await flush()
    const filter = document.querySelector<HTMLInputElement>('input[placeholder*="ilter"]')
    if (!filter) throw new Error("missing folder filter")
    await press(filter, "ArrowDown")
    await press(filter, "ArrowRight")
    await flush()
    expect(buttonByText('Use "finda-kb-sync"')).toBeTruthy()
    expect(repoChip().textContent).toBe("Choose folder")
  })

  test("a workspace from the list gives the typing back to the message, Escape gives it to the button", async () => {
    await openBrowser()
    await click(buttonByText("finda-app"))
    await flush()
    expect(document.activeElement).toBe(area())
    repoChip().focus()
    await click(repoChip())
    await flush()
    await press(document.activeElement ?? document.body, "Escape")
    await act(async () => new Promise((done) => setTimeout(done, 5)))
    expect(document.activeElement).toBe(repoChip())
  })

  test("on a touch screen it does not bring up the keyboard", async () => {
    await openBrowser("coarse")
    await click(buttonByText("finda-app"))
    await flush()
    expect(document.activeElement).not.toBe(area())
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

  test("the page hands over to the session once it exists; a failed first message is a toast and the text goes back to the draft", async () => {
    const { model, calls } = setup({
      "task.openCheckout": () => ({ taskId: "existing" }),
      "tab.new": () => {
        throw new BridgeRequestError("SESSION_FAILED", "Engine unavailable", { taskId: "existing" })
      },
    })
    const seed = { repo: "/w/finda-app", prompt: "Review checkout", worktree: false }
    newSession.set(seed)
    model.tasks.set({ tasks: [{ id: "existing", kind: "task", repo: "/w/finda-app", branch: "main" }] } as never)
    root = createRoot(container)
    await act(async () => root?.render(<NewSessionView model={model} seed={seed} />))
    await submitTwice()
    expect(calls.filter((c) => c.op === "task.openCheckout")).toHaveLength(1)
    expect(calls.filter((c) => c.op === "tab.new")).toHaveLength(1)
    expect(newSession.get()).toBeNull()
    expect(toasts.get().map((item) => item.text)).toContainEqual(expect.stringContaining("Engine unavailable"))
    expect(promptDraft()).toBe("Review checkout")
  })

  test("until the new session is in the list its page stays, so the session before it does not show in between", async () => {
    const { model } = setup({
      "task.openCheckout": () => ({ taskId: "fresh" }),
      "tab.new": () => new Promise(() => {}),
    })
    const before = { id: "before", kind: "task", repo: "/w/finda-app", branch: "main" }
    model.tasks.set({ tasks: [before] } as never)
    model.select("before")
    const off = followSelection(model)
    const seed = { repo: "/w/finda-app", prompt: "Review checkout", worktree: false }
    newSession.set(seed)
    root = createRoot(container)
    await act(async () => root?.render(<NewSessionView model={model} seed={seed} />))
    await submitTwice()
    expect(newSession.get()).toBe(seed)
    await act(async () => {
      model.tasks.set({ tasks: [before, { ...before, id: "fresh" }] } as never)
      model.selectWhenListed("fresh")
    })
    expect(newSession.get()).toBeNull()
    off()
  })

  test("a failed start leaves the prompt editable and focused again", async () => {
    const gate = Promise.withResolvers<never>()
    const { model } = setup({
      "task.spawn": () => gate.promise,
    })
    root = createRoot(container)
    await act(async () =>
      root?.render(<NewSessionView model={model} seed={{ repo: "/w/finda-app", prompt: "Try once" }} />),
    )
    await flush()
    const area = container.querySelector("textarea") as HTMLTextAreaElement
    const form = container.querySelector("form")
    if (!form) throw new Error("missing form")
    await act(async () => {
      const start = container.querySelector<HTMLButtonElement>('button[aria-label="Start session"]')
      if (!start) throw new Error("missing start button")
      start.focus()
      start.click()
    })
    expect(area.disabled).toBe(false)
    expect(area.readOnly).toBe(true)
    expect(form.hasAttribute("inert")).toBe(false)
    expect(document.activeElement).toBe(area)
    await act(async () => gate.reject(new Error("no engine")))
    await flush()
    expect(area.readOnly).toBe(false)
    expect(document.activeElement).toBe(area)
    expect(container.textContent).toContain("no engine")
  })

  test("starting on touch does not open the keyboard", async () => {
    const original = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes("coarse"),
      addEventListener() {},
      removeEventListener() {},
    })) as never
    try {
      const gate = Promise.withResolvers<never>()
      const { model } = setup({
        "task.spawn": () => gate.promise,
      })
      root = createRoot(container)
      await act(async () =>
        root?.render(<NewSessionView model={model} seed={{ repo: "/w/finda-app", prompt: "Try once" }} />),
      )
      await flush()
      const area = container.querySelector("textarea") as HTMLTextAreaElement
      const start = container.querySelector<HTMLButtonElement>('button[aria-label="Start session"]')
      if (!start) throw new Error("missing start button")
      await act(async () => {
        start.focus()
        start.click()
      })
      expect(area.readOnly).toBe(true)
      expect(document.activeElement).not.toBe(area)
      await act(async () => gate.reject(new Error("no engine")))
      await flush()
    } finally {
      window.matchMedia = original
    }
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

describe("An engine only the other computer has", () => {
  const seed = { machine: "deck", engineThere: true, repo: "/there/api", prompt: "go" }

  async function open(start: Parameters<typeof NewSessionView>[0]["seed"], listed = true) {
    const { model, calls } = setup({
      "machines.list": () => ({ machines: [{ alias: "deck", hostLabel: "deck", state: "online" }] }),
      "machines.repos": () =>
        listed
          ? { repos: [{ id: "root:1", primary: "/there/api", checkouts: ["/there/api"] }] }
          : new Promise(() => {}),
      "machines.engines": () =>
        listed
          ? {
              engines: [
                { id: "claude", name: "Claude", installed: true },
                { id: "helper", name: "Helper", installed: true },
              ],
            }
          : new Promise(() => {}),
      "task.spawn": () => ({ taskIds: ["T1"] }),
    })
    model.client.conn.set({ ...model.client.conn.get(), state: "open" })
    root = createRoot(container)
    await act(async () => root?.render(<NewSessionView model={model} seed={start} />))
    await flush()
    return calls
  }

  const engineChip = () => container.querySelector('button[data-field="engine"]') as HTMLButtonElement

  async function comeBackToTheTab(calls: readonly MockReply[]) {
    const before = calls.filter((c) => c.op === "engines.list").length
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")))
    await flush()
    expect(calls.filter((c) => c.op === "engines.list").length).toBeGreaterThan(before)
  }

  async function start(calls: readonly MockReply[]) {
    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    await flush()
    return calls.find((c) => c.op === "task.spawn")?.args
  }

  test("stays picked after leaving the tab and coming back, and is the one that starts", async () => {
    const calls = await open(seed)
    await click(engineChip())
    await click(buttonByText("Helper"))
    expect(engineChip().textContent).toContain("Helper")
    await comeBackToTheTab(calls)
    expect(engineChip().textContent).toContain("Helper")
    expect(await start(calls)).toMatchObject({ machine: "deck", engine: "helper" })
  })

  test("is kept when the form opens with it, and gives way once the agent runs here", async () => {
    const calls = await open({ ...seed, engine: "helper" })
    await comeBackToTheTab(calls)
    expect(engineChip().textContent).toContain("Helper")
    await click(buttonByText("Everything there"))
    await click(buttonByText("Agent here, files there"))
    expect(await start(calls)).toMatchObject({ machine: "deck", engine: "claude" })
  })

  test.each([true, false])("a retry there keeps its repo, base and engine (lists read: %s)", async (listed) => {
    const calls = await open({ ...seed, engine: "helper", baseBranch: "feat/x" }, listed)
    const kept = { machine: "deck", engine: "helper", repo: "/there/api", baseBranch: "feat/x" }
    expect(await start(calls)).toMatchObject(kept)
  })

  test("its base branch is not carried to a repo of this computer", async () => {
    const calls = await open({ ...seed, baseBranch: "feat/x" })
    await click(container.querySelector('button[data-field="machine"]') as HTMLButtonElement)
    await click(buttonByText("This machine"))
    await flush()
    const args = await start(calls)
    expect(args).toMatchObject({ repo: "/w/finda-app" })
    expect(args).not.toHaveProperty("baseBranch")
    expect(JSON.stringify(args)).not.toContain("feat/x")
  })
})
