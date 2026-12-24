import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { AppModel } from "../src/model.ts"
import { paneExit } from "../src/split/split-view.tsx"
import { createStore } from "../src/store.ts"
import { InterruptedNotice } from "../src/terminal/composer/interrupted-notice.tsx"
import { EngineFailure, type StartFailure } from "../src/terminal/failure/engine-failure.tsx"
import { TermNotice } from "../src/terminal/term-notice.tsx"

const failure: StartFailure = { cause: "signIn", engine: "Claude", fix: "claude auth login" }
const tab = { id: "tab-1", kind: "engine", engineAlive: false, exit: { code: 1, signal: null, failure } }

function model(remote: readonly { id: string }[] = [], attention: readonly unknown[] = []): AppModel {
  return {
    tasks: createStore({ tasks: [{ id: "T1" }], attention }),
    tabs: createStore({ T1: [tab] }),
    remote: createStore(remote),
    selection: createStore({ taskId: "T1", tabId: "tab-1" }),
  } as unknown as AppModel
}
const note = (html: string) => {
  const [, said] = html.split("data-engine-failure=")
  return said?.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|")
}

test("the terminal, a chat and a cut-off turn say the same sentence with the same buttons", () => {
  const cut = { taskId: "T1", tabId: "tab-1", state: "dead", interrupted: { reason: "engine_exit", stoppedAt: 1 } }
  const terminal = renderToStaticMarkup(
    <TermNotice
      notice={{ kind: "none" }}
      engineExit={{ code: 1, since: 1, failure }}
      model={model()}
      taskId="T1"
      tabId="tab-1"
      revive={{ busy: false, error: null }}
      onReopen={() => {}}
    />,
  )
  const chat = renderToStaticMarkup(<InterruptedNotice model={model()} taskId="T1" tabId="tab-1" chat />)
  const stopped = renderToStaticMarkup(
    <InterruptedNotice model={model([], [cut])} taskId="T1" tabId="tab-1" chat={false} />,
  )
  expect(note(terminal)).toContain("Claude is not signed in.|Sign in|Retry|")
  expect(note(chat)).toBe(note(terminal))
  expect(note(stopped)).toBe(note(terminal))
})

test("an engine that was stopped offers its conversation back everywhere, not the engine settings", () => {
  const stopped: StartFailure = { cause: "stopped", engine: "Claude" }
  const dead = model()
  dead.tabs.set({ T1: [{ ...tab, exit: { code: 143, signal: null, failure: stopped } }] } as never)
  const at = { model: dead, taskId: "T1", tabId: "tab-1" }
  const revive = { busy: false, error: null }
  const exits = [
    <TermNotice
      key="engine"
      {...at}
      notice={{ kind: "none" }}
      engineExit={{ code: 143, since: 1, failure: stopped }}
      revive={revive}
      onReopen={() => {}}
    />,
    <TermNotice key="pty" {...at} notice={{ kind: "notLive" }} engineExit={null} revive={revive} onReopen={() => {}} />,
    <InterruptedNotice key="chat" {...at} chat />,
  ]
  for (const card of exits)
    expect(note(renderToStaticMarkup(card))).toMatch(
      /stopped from outside; it did not fail on its own\.\|Resume conversation\|Continue in another engine…\|$/,
    )
})

test("a session whose engine runs on another computer is not offered a sign-in shell on this one", () => {
  const at = { taskId: "T1", tabId: "tab-1" }
  const html = renderToStaticMarkup(<EngineFailure model={model([{ id: "T1" }])} failure={failure} at={at} />)
  expect(html).toContain("not signed in")
  expect(html).not.toContain("Sign in<")
})

test("a known failure shows without waiting for the daemon to call the tab dead; an unexplained exit waits", () => {
  const row = (cause: StartFailure["cause"], engineAlive = false) =>
    ({ ...tab, alive: true, engineAlive, exit: { code: 1, signal: null, failure: { ...failure, cause } } }) as never
  expect(paneExit(row("signIn"), null)?.failure?.cause).toBe("signIn")
  expect(paneExit(row("signIn", true), null)).toBeNull()
  expect(paneExit(row("unknown"), null)).toBeNull()
  expect(paneExit(row("unknown"), 5)?.since).toBe(5)
})
