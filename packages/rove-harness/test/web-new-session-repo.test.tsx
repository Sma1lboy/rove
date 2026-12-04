// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, test, vi } from "vitest"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { NewSessionView } from "rove-web/src/new-session-view.tsx"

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
    if (op === "snippets.list") return { snippets: [] } as never
    if (op === "voice.status") return { available: false } as never
    return {} as never
  })
  const model = new AppModel(client)
  return { model, calls }
}

const flush = () => act(async () => void (await Promise.resolve()))

function buttonByText(needle: string): HTMLButtonElement {
  const hit = [...container.querySelectorAll("button")].find((el) => el.textContent?.includes(needle))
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
    await act(async () => root?.render(<NewSessionView model={model} seed={{ repo: "/w/finda-app", pickProject: true }} />))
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
    expect(useButton.textContent).toContain("✓")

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
    await act(async () => root?.render(<NewSessionView model={model} seed={{ repo: "/w/finda-app", pickProject: true }} />))
    await flush()

    await click(buttonByText("Open folder"))
    await flush()
    await click(buttonByText("finda-kb-sync/"))
    await flush()

    const input = container.querySelector<HTMLInputElement>('input:not([type="file"])')
    if (!input) throw new Error("missing folder browser input")
    await press(input, "ArrowDown")
    await press(input, "Enter", { shiftKey: true })
    await flush()

    expect(repoChip().textContent).toBe("finda-app +1")

    await click(buttonByText('Use "finda-kb-sync"'))
    await flush()
    expect(repoChip().textContent).toBe("finda-kb-sync")
  })

  test("shift-clicking a GitHub repository appends it and clones it as an extra repo on Start", async () => {
    const { model, calls } = setup({
      "repo.clone": () => ({ path: "/w/extra-lib" }),
      "task.spawn": () => ({ taskIds: ["T1"] }),
    })
    root = createRoot(container)
    await act(async () =>
      root?.render(<NewSessionView model={model} seed={{ repo: "/w/finda-app", prompt: "wire lib", pickProject: true }} />),
    )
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

    expect(calls.find((c) => c.op === "repo.clone")?.args).toEqual({ url: "acme/extra-lib" })
    expect(calls.find((c) => c.op === "task.spawn")?.args).toMatchObject({
      repo: "/w/finda-app",
      extraRepos: [{ repo: "/w/extra-lib" }],
    })
  })
})
