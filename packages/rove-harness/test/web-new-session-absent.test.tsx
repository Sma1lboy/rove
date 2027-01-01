// @vitest-environment jsdom
import { act, useState } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeAll, expect, test, vi } from "vitest"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { useEngineSets } from "rove-web/src/engine-pick/engine-set.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { BarEngineChip, useEngineCompare } from "rove-web/src/new-session/new-session-engines.tsx"
import { installAt } from "rove-web/src/settings/engines/install-page.tsx"
import { dialog } from "rove-web/src/ui.ts"

vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: query.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} }) as never
  Element.prototype.scrollIntoView = () => {}
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
})

const container = document.createElement("div")
let root: ReturnType<typeof createRoot> | undefined
const CLAUDE = { id: "claude", name: "Claude", ready: true, installed: true }
const PI = { id: "pi", name: "Pi", ready: true, installed: true }
let choose: (id: string) => void = () => {}
const ALL = [CLAUDE, PI, { id: "codex", name: "Codex", installed: false, installable: true }, { id: "cursor", name: "Cursor", installed: false }]

function Chip(props: { model: AppModel; onEngine: (id: string) => void }) {
  const [engine, setEngine] = useState("claude")
  choose = setEngine
  const sets = useEngineSets([CLAUDE, PI], engine)
  const compare = useEngineCompare({ engine, setEngine: props.onEngine }, false)
  return <BarEngineChip model={props.model} engines={[CLAUDE, PI]} sets={sets} onEngine={props.onEngine} compare={compare} />
}
const press = async (el: Element | null | undefined) => {
  expect(el, document.body.textContent ?? "").toBeTruthy()
  await act(async () => (el as HTMLElement).click())
}
const row = (name: string) =>
  [...document.querySelectorAll("[data-engine-panel] [role=option], [data-engine-panel] button")].find(
    (el) => el.textContent?.trim().endsWith(name),
  )

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeAll(async () => void (await import("rove-web/src/shell/lazy-settings.tsx")), 120_000)
afterEach(async () => {
  await act(async () => root?.unmount())
  container.remove()
  dialog.set(null)
  installAt.set(null)
  vi.restoreAllMocks()
})

async function installCodex() {
  locale.set("en")
  document.body.append(container)
  const asked: string[] = []
  let installed: ((value: unknown) => void) | undefined
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string, args: unknown) => {
    asked.push(`${op} ${JSON.stringify(args ?? null)}`)
    if (op === "engine.install") return new Promise((resolve) => (installed = resolve))
    if (op === "engines.list") return Promise.resolve({ engines: ALL })
    return Promise.resolve({})
  }) as never)
  const chosen = vi.fn()
  root = createRoot(container)
  await act(async () => root?.render(<Chip model={new AppModel(client)} onEngine={chosen} />))
  await act(async () => {})
  await press(container.querySelector("[data-field=engine]"))
  expect(row("Codex")).toBeUndefined()
  const more = document.querySelector("[data-field=engines-absent]")
  expect(more?.textContent).toBe("Install another agent")
  await press(more)
  expect(row("Cursor")).toBeUndefined()
  await press(row("Codex"))
  expect(asked).toContain('engine.install {"id":"codex"}')
  expect(installAt.get()).toBe("codex")
  expect(chosen).not.toHaveBeenCalled()
  return { chosen, done: () => act(async () => installed?.({ installed: true })) }
}

test("New session lists the agents that can be installed behind one row; picking one installs it and then it is the chosen agent", async () => {
  const { chosen, done } = await installCodex()
  await done()
  expect(chosen).toHaveBeenCalledWith("codex")
})

test("an agent chosen while another installs stays chosen when the install is done", async () => {
  const { chosen, done } = await installCodex()
  await act(async () => choose("pi"))
  await done()
  expect(chosen).not.toHaveBeenCalled()
})
