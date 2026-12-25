// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test, vi } from "vitest"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { MachinesDialog } from "rove-web/src/machines/machines-dialog.tsx"
import { AppModel } from "rove-web/src/model.ts"
import { menu, newSession } from "rove-web/src/ui.ts"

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
  newSession.set(null)
  vi.restoreAllMocks()
})

const TARGET = "me@studio"
const KEY = "256 SHA256:abc studio (ED25519)"
const STUDIO = { alias: "studio", hostLabel: "studio", address: TARGET, state: "online", version: "1.0.0", reason: null }

function setup(replies: Record<string, (args: Record<string, unknown>) => unknown>) {
  const client = new BridgeClient("ws://test", "test")
  client.conn.set({ ...client.conn.get(), state: "open" })
  const calls: Record<string, unknown>[] = []
  vi.spyOn(client, "request").mockImplementation(async (op, args) => {
    if (op.startsWith("machines.") && !["machines.list", "machines.hosts"].includes(op)) calls.push({ op, ...args })
    return (replies[op]?.(args ?? {}) ?? {}) as never
  })
  return { model: new AppModel(client), calls }
}

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))))

async function show(model: AppModel) {
  root = createRoot(container)
  await act(async () => root?.render(<MachinesDialog model={model} />))
  await settle()
}

async function press(name: string) {
  const hit = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (el) => el.textContent === name || el.getAttribute("aria-label") === name,
  )
  if (!hit) throw new Error(`no button "${name}" in: ${document.body.textContent}`)
  await act(async () => hit.click())
  await settle()
}

test("from no machines: pick an ssh host, trust the key that was shown, install Rove, then start a session there", async () => {
  const steps = [
    { step: "host-key", target: TARGET, fingerprints: [KEY] },
    { step: "failed", target: TARGET, reason: "no-rove", fix: { id: "install-rove", runs: "curl rove | sh" } },
    { step: "added", alias: "studio", version: "1.0.0" },
  ]
  let machines: object[] = []
  const { model, calls } = setup({
    "machines.list": () => ({ machines }),
    "machines.hosts": () => ({ hosts: [{ host: "studio", address: "10.0.0.4" }] }),
    "machines.add": () => {
      const step = steps.shift()
      if (step?.step === "added") machines = [STUDIO]
      return step
    },
  })
  await show(model)

  await press("studio")
  expect(document.body.textContent).toContain(KEY)
  await press("Trust and connect")
  expect(document.body.textContent).toContain("Rove is not installed there")
  expect(document.body.textContent).toContain("curl rove | sh")
  await press(`Install Rove on ${TARGET}`)
  expect(document.body.textContent).toContain("studio is ready.")
  expect(calls).toEqual([
    { op: "machines.add", target: "studio" },
    { op: "machines.add", target: "studio", trust: [KEY] },
    { op: "machines.add", target: "studio", fix: "install-rove" },
  ])

  await press("New session here")
  expect(newSession.get()?.machine).toBe("studio")
})

test("an offline machine is checked again in place, and a changed key offers no way to trust it", async () => {
  const { model, calls } = setup({
    "machines.list": () => ({ machines: [{ ...STUDIO, state: "offline", reason: "timeout" }] }),
    "machines.add": () => ({ step: "failed", target: TARGET, reason: "host-key-changed" }),
  })
  await show(model)
  await press("Check again")
  expect(calls).toEqual([{ op: "machines.add", machine: "studio" }])
  expect(document.body.textContent).toContain("Its SSH key changed")
  expect(document.body.textContent).not.toContain("Trust and connect")
})

test("removing a machine waits for the second button", async () => {
  let machines: object[] = [STUDIO]
  const { model, calls } = setup({
    "machines.list": () => ({ machines }),
    "machines.remove": () => {
      machines = []
      return { ok: true }
    },
  })
  await show(model)
  await press("More for studio")
  await act(async () => menu.get()?.items.find((item) => item.label === "Remove")?.run?.())
  expect(calls).toEqual([])
  expect(document.body.textContent).toContain("Nothing on studio is deleted")
  const buttons = [...document.querySelectorAll<HTMLButtonElement>("button")].filter((el) => el.textContent === "Remove")
  await act(async () => buttons.at(-1)?.click())
  await settle()
  expect(calls).toEqual([{ op: "machines.remove", machine: "studio" }])
  expect(document.body.textContent).toContain("Add another computer here")
})
