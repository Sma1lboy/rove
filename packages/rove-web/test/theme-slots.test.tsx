import { afterEach, describe, expect, test } from "bun:test"
import type { ThemePackageManifest, ThemeSlotId } from "@sma1lboy/rove-core/theme/package/index.ts"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { SlotExtrasProvider, ThemeSlot } from "../src/theme-package/declarative.tsx"
import { PhoneBarData, PhoneSlot } from "../src/theme-package/phone-slots.tsx"
import { type ThemeSlotComponentProps, themePackageStore } from "../src/theme-package/runtime.ts"

const EMPTY = themePackageStore.get()
afterEach(() => themePackageStore.set(EMPTY))

type AnyComponent = (props: ThemeSlotComponentProps) => ReactNode

function activate(slots: ThemePackageManifest["slots"], components: Partial<Record<ThemeSlotId, AnyComponent>>): void {
  const pack = { id: "pack", manifest: { theme: {}, slots }, fingerprint: "1", hasComponents: true, bundleUrl: null }
  themePackageStore.set({
    ...EMPTY,
    loaded: true,
    activeId: "pack",
    activePack: pack,
    slotComponents: components as never,
  })
}

const row = {
  id: "T1",
  label: "first session",
  repo: "/code/rove",
  group: "working",
  engine: null,
  pr: null,
} as TaskRow

function model(): AppModel {
  return {
    tasks: createStore<TasksPayload | null>({ tasks: [row], attention: [] } as unknown as TasksPayload),
    selection: createStore({ taskId: "T1", tabId: null }),
    tabs: createStore({}),
    client: { request: () => new Promise(() => {}), on: () => () => {}, onOpen: () => () => {} },
  } as unknown as AppModel
}

/** Draws the keys it was handed, so a test reads what reached the component. */
const Keys: AnyComponent = ({ slot, data }) => (
  <i>
    {slot}:{Object.keys(data).sort().join(",")}
  </i>
)

const draw = (slot: ThemeSlotId, app: AppModel = model()): string =>
  renderToStaticMarkup(
    <SlotExtrasProvider model={app}>
      <ThemeSlot slot={slot} data={{} as never} fallback={<b>built-in</b>} />
    </SlotExtrasProvider>,
  )

describe("theme package slots", () => {
  test.each(["shell.topBar", "rail.header", "session.body", "session.footer", "panel.frame"] as const)(
    "a package component draws %s in place of the built-in one",
    (slot) => {
      activate({ [slot]: { component: "components/C.tsx" } }, { [slot]: Keys })
      expect(draw(slot)).toBe(`<i>${slot}:</i>`)
    },
  )

  test.each(["phone.row", "phone.groupHeader", "phone.listHeader", "package.view"] as const)(
    "a package component draws %s in place of the phone's own",
    (slot) => {
      activate({ [slot]: { component: "components/C.tsx" } }, { [slot]: Keys })
      expect(draw(slot)).toBe(`<i>${slot}:</i>`)
    },
  )

  test("the phone's bars reach a package with the pane and the ways to switch it, and stay Rove's own without one", () => {
    const bars = { pane: "session", view: "terminal", packageView: "feed" } as never
    const bar = (slot: "phone.topBar" | "phone.sessionHeader" | "phone.tabs") =>
      renderToStaticMarkup(
        <PhoneBarData value={bars}>
          <PhoneSlot slot={slot} fallback={<b>built-in</b>} />
        </PhoneBarData>,
      )
    expect(bar("phone.tabs")).toBe("<b>built-in</b>")
    const Pane: AnyComponent = ({ data }) => {
      const d = data as { pane: string; packageView: string }
      return (
        <i>
          {d.pane}/{d.packageView}
        </i>
      )
    }
    activate(
      { "phone.tabs": { component: "components/C.tsx" }, "phone.topBar": { component: "components/C.tsx" } },
      { "phone.tabs": Pane, "phone.topBar": Pane },
    )
    expect(bar("phone.tabs")).toBe("<i>session/feed</i>")
    expect(bar("phone.topBar")).toBe("<i>session/feed</i>")
    expect(bar("phone.sessionHeader")).toBe("<b>built-in</b>")
    // On a desktop there is no bar data: the phone slots draw nothing of the package's.
    expect(renderToStaticMarkup(<PhoneSlot slot="phone.tabs" fallback={<b>built-in</b>} />)).toBe("<b>built-in</b>")
  })

  test("with no package every slot draws the built-in UI", () => {
    expect(draw("session.body")).toBe("<b>built-in</b>")
  })

  test("a slot the package does not fill draws the built-in UI", () => {
    activate({ "rail.header": { component: "components/C.tsx" } }, { "rail.header": Keys })
    expect(draw("panel.frame")).toBe("<b>built-in</b>")
  })

  test("a component gets the data kinds its slot lists and no others", () => {
    activate(
      {
        "panel.frame": { component: "components/C.tsx", data: ["sessions", "usage"] },
        "session.body": { component: "components/C.tsx" },
      },
      { "panel.frame": Keys, "session.body": Keys },
    )
    expect(draw("panel.frame")).toBe("<i>panel.frame:sessions,usage</i>")
    expect(draw("session.body")).toBe("<i>session.body:</i>")
  })

  test("sessions carries the list's rows", () => {
    activate(
      { "shell.topBar": { component: "components/C.tsx", data: ["sessions"] } },
      {
        "shell.topBar": (({ data }) => (
          <i>{(data as { sessions?: { title: string }[] }).sessions?.[0]?.title}</i>
        )) as AnyComponent,
      },
    )
    expect(draw("shell.topBar")).toBe("<i>first session</i>")
  })

  test("an open decision reaches a slot that asks for decisions, with a way to answer it", () => {
    const asked: unknown[] = []
    const app = model()
    ;(app.tasks as { set(v: unknown): void }).set({
      tasks: [row],
      attention: [],
      gates: [
        { id: "g-1", taskId: "T1", question: "ship it?", options: [{ key: "y", label: "yes" }], status: "open" },
        { id: "g-2", taskId: "T1", question: "old", options: [], status: "answered" },
      ],
    })
    ;(app.client as { request: unknown }).request = (op: string, args: unknown) => {
      asked.push([op, args])
      return Promise.resolve({ delivered: true })
    }
    type Decision = { question: string; onAnswer(a: { option: string }): void }
    activate(
      { "session.footer": { component: "components/C.tsx", data: ["decisions"] } },
      {
        "session.footer": (({ data }) => {
          const all = (data as { decisions?: Decision[] }).decisions ?? []
          all[0]?.onAnswer({ option: "y" })
          return <i>{all.map((d) => d.question).join(",")}</i>
        }) as AnyComponent,
      },
    )
    expect(draw("session.footer", app)).toBe("<i>ship it?</i>")
    expect(asked).toEqual([["gate.answer", { gateId: "g-1", option: "y" }]])
  })

  test("a panel.section component still gets commits and sessions without asking", () => {
    activate({ "panel.section": { component: "components/C.tsx" } }, { "panel.section": Keys })
    expect(draw("panel.section")).toBe("<i>panel.section:commits,sessions</i>")
  })
})
