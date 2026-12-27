import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { AppModel } from "../src/model.ts"

const g = globalThis as Record<string, unknown>
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { language: "en-US", languages: ["en-US"], platform: "Linux", userAgent: "bun" },
})
g.window ??= globalThis
const memory = new Map<string, string>()
g.localStorage ??= {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
}
g.sessionStorage ??= g.localStorage
g.location ??= { hash: "", search: "", pathname: "/", origin: "http://localhost", href: "http://localhost/" }
const { tuiCopy } = await import("../src/i18n/index.ts")
const { createStore } = await import("../src/store.ts")
const { remember } = await import("../src/lib/remembered.ts")
const { MachinesPhone } = await import("../src/machines/machines-phone.tsx")
type Row = Parameters<typeof MachinesPhone>[0]["machines"][number]

const model = {
  client: { conn: createStore({ state: "open" }), request: async () => ({}) },
} as unknown as AppModel
const html = (machines: readonly Row[]) =>
  renderToStaticMarkup(
    <MachinesPhone
      model={model}
      machines={machines}
      tasks={[]}
      words={tuiCopy("tasks").machine}
      settled={false}
      onStart={() => {}}
      onOpen={() => {}}
    />,
  )
const buttons = (page: string) =>
  [...page.matchAll(/<button[^>]*>(.*?)<\/button>/gs)].map(([, inner]) => inner?.replace(/<[^>]+>/g, "|") ?? "")
const online: Row = { alias: "studio", hostLabel: "Studio", address: "me@studio", state: "online", version: "1.2.3" }

test("on a phone a working machine is one row with its version, and its actions wait behind it", () => {
  const [row, ...rest] = buttons(html([online]))
  expect(row).toContain("Studio")
  expect(row).toContain("v1.2.3")
  expect(rest[0]).toContain("Add a machine")
  for (const action of ["Rename", "Remove", "New session here", "Check again"])
    expect(buttons(html([online])).join()).not.toContain(action)
})

test("a machine that cannot be reached shows why and Check again without opening it", () => {
  const page = html([{ ...online, state: "offline", reason: "timeout" }])
  expect(page).toContain("SSH timed out")
  expect(buttons(page)[0]).toContain("Offline")
  expect(buttons(page)[1]).toContain("Check again")
})

test("a new sandbox is offered only when the computer can open one", () => {
  expect(html([online])).not.toContain("New E2B sandbox")
  expect(html([online])).not.toContain("New Daytona sandbox")
  remember(model, "machines.list", undefined, { machines: [online], sandboxes: ["e2b"] })
  expect(buttons(html([online])).at(-1)).toContain("New E2B sandbox")
  remember(model, "machines.list", undefined, { machines: [online], sandboxes: ["daytona"] })
  expect(buttons(html([online])).at(-1)).toContain("New Daytona sandbox")
})

test("a stopped sandbox says until when its files are kept and offers to start it, never that it hangs", () => {
  const page = html([
    {
      alias: "daytona-1",
      hostLabel: "daytona-1",
      state: "offline",
      version: null,
      reason: "sandbox-stopped",
      sandbox: true,
      sandboxProvider: "daytona",
      keptUntil: "2026-12-28T12:00:00.000Z",
    },
  ])
  expect(page).toMatch(/files are kept until Dec 28/)
  expect(page).not.toContain("does not answer")
  expect(buttons(page)[0]).toContain("Stopped")
  expect(buttons(page)[1]).toContain("Start sandbox")
})
