// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { inviteBot } from "rove-web/src/bots/bot-group-dialog.tsx"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { useStore } from "rove-web/src/store.ts"
import { botGroupFocus, dialog } from "rove-web/src/ui.ts"
import { afterEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Object.assign(globalThis, { CSS: { supports: () => true } })
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const Layer = () => useStore(dialog)
const bot = (id: string) => ({ id, label: id, repo: `/h/.rove/bots/${id}`, connector: "bot" })
const group = (id: string, ids: string[]) => ({
  id,
  name: id,
  members: ids.map((one) => ({ id: one, taskId: one, name: one, handle: one })),
  seq: 0,
  updated: 7,
})

let root: ReturnType<typeof createRoot> | undefined
afterEach(async () => {
  await act(async () => root?.unmount())
  dialog.set(null)
  botGroupFocus.set(null)
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

async function open() {
  const bridge = new BridgeClient("ws://test", "test")
  const saves: { args: Record<string, unknown>; resolve: (v: unknown) => void; reject: (e: Error) => void }[] = []
  vi.spyOn(bridge, "request").mockImplementation(((op: string, args: Record<string, unknown> = {}) => {
    if (op === "bots.groups") return Promise.resolve({ groups: [group("One", ["A", "B"]), group("Two", ["B", "C"])] })
    return new Promise((resolve, reject) => op === "bots.groupSave" && saves.push({ args, resolve, reject }))
  }) as never)
  bridge.conn.set({ state: "open", hello: null, failures: 0 })
  const model = new AppModel(bridge)
  const tasks = ["A", "B", "C", "New"].map(bot)
  model.tasks.set({ tasks, gates: [], attention: [] } as never)
  const container = document.body.appendChild(document.createElement("div"))
  await act(async () => {
    root = createRoot(container)
    root.render(<Layer />)
    inviteBot(model, tasks[3] as never)
  })
  const row = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>("[data-invite-groups] button")].find((el) =>
      el.textContent?.includes(name),
    )
  await vi.waitFor(() => expect(row("Two")).toBeDefined())
  return { container, saves, row, press: (name: string) => act(async () => row(name)?.click()) }
}

test("pressing a group adds the bot to it and opens it, with no second button to press", async () => {
  const { container, saves, row, press } = await open()
  expect([...container.querySelectorAll("button")].map((el) => el.textContent)).not.toContain("Add to group")
  await press("Two")
  await press("One")
  expect(saves.map(({ args }) => args)).toEqual([
    {
      id: "Two",
      updated: 7,
      name: "Two",
      members: [
        { id: "B", taskId: "B" },
        { id: "C", taskId: "C" },
        { id: "New", taskId: "New" },
      ],
    },
  ])
  expect(row("Two")?.textContent).not.toContain("2/6")
  expect(row("One")?.textContent).toContain("2/6")
  await act(async () => saves[0]?.resolve(group("Two", ["B", "C", "New"])))
  expect(dialog.get()).toBeNull()
  expect(botGroupFocus.get()).toBe("Two")
})

test("a refused save keeps the list open, says so, and lets the group be pressed again", async () => {
  const { container, saves, press } = await open()
  await press("Two")
  await act(async () => saves[0]?.reject(new Error("no")))
  expect(container.textContent).toContain("Couldn’t save")
  await press("Two")
  expect(saves).toHaveLength(2)
})
