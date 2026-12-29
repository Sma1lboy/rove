import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../src/model.ts"

const g = globalThis as Record<string, unknown>
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { language: "en-US", languages: ["en-US"], platform: "Linux", userAgent: "bun" },
})
g.window ??= globalThis
g.CSS ??= { supports: () => true }
const memory = new Map<string, string>()
g.localStorage ??= {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
}
g.sessionStorage ??= g.localStorage
g.location ??= { hash: "", search: "", pathname: "/", origin: "http://localhost", href: "http://localhost/" }
const { sessionRowMenu } = await import("../src/rail/rail-row-handlers.ts")
const { PhoneFoldRow } = await import("@sma1lboy/rove-ui/phone.tsx")
const { sessionTabMenu } = await import("../src/rail/row-actions.tsx")

const task = {
  id: "t1",
  title: "t1",
  label: "t1",
  repo: "/w/app",
  kind: "task",
  branch: "fix/x",
  ownsBranch: true,
  hasPrompt: true,
  rank: 1,
  status: "in_progress",
} as TaskRow
const model = {
  tasks: { get: () => ({ tasks: [] }) },
  remote: { get: () => [] },
  tabs: { get: () => ({}) },
  selection: { get: () => ({ taskId: null, tabId: null }) },
  client: { request: async () => ({}) },
} as unknown as AppModel
const fold = { count: 6, collapsed: true, descendantIds: [] }
const labels = (items: readonly { label: string }[]) => items.map((item) => item.label)
type Item = { label: string; children?: readonly Item[] }
const every = (items: readonly Item[]): string[] => items.flatMap((item) => [item.label, ...every(item.children ?? [])])

test("a phone's long-press sheet keeps fold, pin, archive and More on top, with every other action under More", () => {
  const phone = sessionRowMenu(model, task, fold, () => {}, true)
  const desk = sessionRowMenu(model, task, fold, () => {}, false)
  expect(labels(phone)).toEqual(["Expand children", "Pin", "Archive", "More"])
  const more = phone.at(-1)?.children ?? []
  expect(more[0]?.label).toBe("Rename")
  expect(more.at(-1)).toMatchObject({ label: "Remove session", danger: true })
  expect(labels(more)).toEqual(
    expect.arrayContaining(["New session", "New shell", "Run again", "Open in editor", "Copy"]),
  )
  const all = every(phone)
  for (const label of every(desk)) expect([label, label.replace(/…$/, "")].some((l) => all.includes(l))).toBe(true)
  expect(labels(sessionRowMenu(model, task, undefined, () => {}, true))).toEqual(["Pin", "Archive", "More"])
})

test("the desktop menu keeps its first level", () => {
  const desk = labels(sessionRowMenu(model, task, fold, () => {}, false))
  expect(desk.slice(0, 3)).toEqual(["New session", "Continue in another engine…", "New shell"])
  expect(desk).toContain("Rename")
  expect(desk.slice(-3)).toEqual(["More", "Archive", "Remove session"])
})

test("the fold row is a button of its own that says whether it is open", () => {
  const html = renderToStaticMarkup(
    <PhoneFoldRow label="6 sub-sessions" a11y="Expand children" expanded={false} onToggle={() => {}} />,
  )
  expect(html).toMatch(/^<button[^>]*aria-label="Expand children"[^>]*aria-expanded="false"/)
  expect(html.match(/<button/g)).toHaveLength(1)
})

test("a phone's long-press on a session tab keeps close, pin, archive and More on top", () => {
  const tab = { id: "tab-1", title: "claude", engineName: "claude" } as TabRow
  const phone = sessionTabMenu(model, task, tab, true)
  expect(labels(phone)).toEqual(["Close tab", "Pin", "Archive", "More"])
  expect(phone.at(-1)?.children?.[0]?.label).toBe("Rename")
  const all = every(phone)
  for (const label of every(sessionTabMenu(model, task, tab, false)))
    expect([label, label.replace(/…$/, "")].some((l) => all.includes(l))).toBe(true)
  expect(labels(sessionTabMenu(model, task, tab, false))[0]).toBe("Close tab")
})
