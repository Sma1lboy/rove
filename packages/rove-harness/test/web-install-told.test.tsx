// @vitest-environment jsdom
import { act } from "react"
import { expect, test, vi } from "vitest"
import { BridgeRequestError } from "rove-web/src/bridge.ts"
import type { AppModel } from "rove-web/src/model.ts"
import { EnginesSection } from "rove-web/src/settings/settings-engines.tsx"
import { settingsDeep } from "rove-web/src/settings/settings-rail-state.ts"
import { EngineFailure } from "rove-web/src/terminal/failure/engine-failure.tsx"
import { container, kit, press, say, show } from "./first-steps-kit.tsx"

const screen = await vi.hoisted(async () => (await import("./first-steps-dom.ts")).screen)

const installButton = (row: Element | null) => row?.querySelector('button[aria-label^="Install "]')
const install = (row: Element | null) =>
  press(installButton(row)).then(() => press(container.querySelector("[data-field=install-back]") ?? container))
const statusOf = (row: Element | null) => row?.querySelector("[data-engine-installing]")?.textContent
const places = {
  "the list of engines": {
    view: (m: AppModel) => <EnginesSection model={m} />,
    row: () => container.querySelector('[data-setting-id="engines.item:claude"]'),
    open: () => container.querySelector('[data-setting-id="engines.item:claude"] button'),
  },
  "the engines not installed": {
    view: (m: AppModel) => <EnginesSection model={m} />,
    row: () => container.querySelector('[data-engine-absent="codex"]'),
    open: () => container.querySelector('[data-engine-absent="codex"] [data-engine-said] button'),
  },
  "a session that could not start": {
    view: (m: AppModel) => (
      <EngineFailure model={m} failure={{ cause: "notInstalled", engine: "Claude Code", vendor: "claude" }} />
    ),
    row: () => container.querySelector("[data-engine-failure]"),
    open: () => container.querySelector("[data-engine-said] button"),
  },
}

for (const [name, place] of Object.entries(places))
  test(`${name}: an installation is told in Rove's words, the installer's stay behind the details`, async () => {
    await show(place.view)
    await press(container.querySelector('[data-setting-id="engines.absent"] button') ?? container)
    await install(place.row())
    await say("Installing Claude Code native build latest...")
    expect(statusOf(place.row())).toBe("Installing…")
    const seen = [...(place.row()?.querySelectorAll("pre") ?? [])].filter((pre) => !pre.closest("[inert]"))
    expect(seen).toEqual([])
    await press(place.open())
    const said = [...(place.row()?.querySelectorAll("pre") ?? [])].find((pre) => !pre.closest("[inert]"))
    expect(said?.textContent).toContain("native build latest")
    await act(async () => {
      kit.held["engine.install"]?.reject(new BridgeRequestError("INSTALL_FAILED", "curl: could not resolve host"))
    })
    expect(place.row()?.textContent).toContain("curl: could not resolve host")
  })

test("on a phone the row tells the same and the sheet holds what the installer says", async () => {
  screen.narrow = true
  await show(places["the list of engines"].view)
  const row = places["the list of engines"].row
  await press(installButton(row()))
  expect(settingsDeep.get()?.title).toBe("Claude Code")
  await act(async () => settingsDeep.get()?.back())
  await say("Installing Claude Code native build latest...")
  expect(statusOf(row())).toBe("Installing…")
  expect(container.textContent).not.toContain("native build")
  await press(row()?.querySelector("button"))
  expect(document.body.textContent).toContain("native build")
})

test("an installer that goes quiet, or takes long, says so", async () => {
  vi.useFakeTimers()
  await show(places["the engines not installed"].view)
  const row = places["the engines not installed"].row
  await press(container.querySelector('[data-setting-id="engines.absent"] button'))
  await install(row())
  await say("Do you accept? [y/N]")
  await act(async () => vi.advanceTimersByTime(3 * 60_000))
  expect(statusOf(row())).toContain("printed nothing for 3 minutes")
  expect(statusOf(row())).toContain("waiting for an answer")
  await say("Downloading 40%")
  expect(statusOf(row())).toBe("Still installing, 3 minutes so far")
})

test("once installed the row says what is still missing, until the page is left", async () => {
  await show(places["the list of engines"].view)
  const row = places["the list of engines"].row
  await install(row())
  const finish = async (more: object) => {
    kit.engines = kit.engines.map((e) => (e.id === "claude" ? { ...e, binaryFound: true, ...more } : e))
    await act(async () => kit.held["engine.install"]?.resolve({ installed: true }))
  }
  await finish({ login: "no" })
  expect(installButton(row())).toBeNull()
  expect(statusOf(row())).toBe("Installed, not signed in yet")
  await act(async () => kit.root?.unmount())
  kit.engines = kit.engines.map((e) => (e.id === "claude" ? { ...e, login: "yes", hooks: "installed" } : e))
  await show(places["the list of engines"].view)
  expect(statusOf(row())).toBeUndefined()
  expect(row()?.textContent).toContain("Ready")
})
