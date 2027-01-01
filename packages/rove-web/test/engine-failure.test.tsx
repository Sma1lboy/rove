import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { AppModel } from "../src/model.ts"
import { fixShell } from "../src/new-session/new-session-shell.ts"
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

test("an engine that waits at its own first screens offers its terminal, in the words a failed start uses", () => {
  const card = (cause: "signIn" | "setup") =>
    note(
      renderToStaticMarkup(
        <EngineFailure
          model={model([{ id: "T1" }])}
          failure={{ cause, engine: "Claude" }}
          at={{ taskId: "T1", tabId: "tab-1" }}
          onFix={() => {}}
        />,
      ),
    )
  expect(card("signIn")).toContain("Claude is not signed in.|Sign in|Continue in another engine…|")
  expect(card("setup")).toContain("Claude asks something before it starts.|Answer in the terminal|")
})

test("a known failure shows without waiting for the daemon to call the tab dead; an unexplained exit waits", () => {
  const row = (cause: StartFailure["cause"], engineAlive = false) =>
    ({ ...tab, alive: true, engineAlive, exit: { code: 1, signal: null, failure: { ...failure, cause } } }) as never
  expect(paneExit(row("signIn"), null)?.failure?.cause).toBe("signIn")
  expect(paneExit(row("signIn", true), null)).toBeNull()
  expect(paneExit(row("unknown"), null)).toBeNull()
  expect(paneExit(row("unknown"), 5)?.since).toBe(5)
})

test("Sign in on a session's card runs under that session, and every shell it opens is named after its command", async () => {
  const sent: [string, unknown][] = []
  const request = async <T,>(op: string, args?: Record<string, unknown>): Promise<T> => {
    sent.push([op, args])
    return (op === "tab.new" && args?.taskId === "T1" ? { tabId: "tab-1", taskId: "C1" } : { taskId: "S1" }) as T
  }
  expect(await fixShell(request, request, "claude auth login", "T1")).toBe("C1")
  expect(sent).toEqual([
    ["tab.new", { taskId: "T1", kind: "shell", type: "claude auth login" }],
    ["task.rename", { taskId: "C1", title: "claude auth login" }],
  ])
  sent.length = 0
  expect(await fixShell(request, request, "claude auth login")).toBe("S1")
  expect(sent[0]).toEqual(["task.openScratch", { shell: true, title: "claude auth login" }])
})

test("a session out of quota mid-turn offers the same next steps in its chat as in its terminal", () => {
  const limited = model()
  limited.tasks.set({
    tasks: [{ id: "T1", tabStatus: { "tab-1": { kind: "attention", reason: "rate_limited", since: 5 } } }],
    attention: [],
  } as never)
  limited.tabs.set({ T1: [{ id: "tab-1", kind: "engine", engineAlive: true }] } as never)
  const words = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|")
  const terminal = renderToStaticMarkup(
    <TermNotice
      notice={{ kind: "none" }}
      engineExit={null}
      model={limited}
      taskId="T1"
      tabId="tab-1"
      revive={{ busy: false, error: null }}
      usageLimit
    />,
  )
  const chat = renderToStaticMarkup(<InterruptedNotice model={limited} taskId="T1" tabId="tab-1" chat />)
  expect(words(terminal)).toBe("|Usage limit reached|Continue in another engine…|Resume now|Dismiss|")
  expect(words(chat)).toBe(words(terminal))
})
