import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test"
import type { HeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
import type { TurnPhase, TurnProgress } from "@sma1lboy/rove-core/engine/headless/turn-progress.ts"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { locale } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { headlessLive, liveKey, turnProgress } from "../src/transcript/headless-live.ts"
import { labelTool, stepBrief, withoutName } from "../src/transcript/live/step-brief.ts"
import { listedPlan, runningTurn } from "../src/transcript/live/turn.ts"
import { EMPTY, type RawMessage, addPage, visibleEntries } from "../src/transcript/transcript-data.ts"
import { EntryView } from "../src/transcript/transcript-entry-view.tsx"
import { useLiveChat } from "../src/transcript/transcript-live.tsx"
import { ToolRow } from "../src/transcript/transcript-parts.tsx"
import { CLAUDE_TURN, CODEX_TURN, at, until } from "./fixtures/live-steps.ts"

const was = locale.get()
const realWindow = globalThis.window
beforeEach(() => locale.set("en"))
afterEach(() => {
  locale.set(was)
  setSystemTime()
  headlessLive.set({})
  turnProgress.set({})
  Reflect.set(globalThis, "window", realWindow)
})

const task = { id: "T", label: "T", repo: "/work/course", rowStatus: { kind: "running", since: 0 } } as TaskRow
const model = {
  tasks: createStore({ tasks: [task], gates: [] }),
  tabs: createStore({ T: [{ id: "tab-1", kind: "engine", engineAlive: true }] }),
  selection: createStore({ taskId: "T", tabId: "tab-1" }),
  client: { on: () => () => {}, onOpen: () => () => {}, request: () => new Promise(() => {}) },
} as unknown as AppModel

function Chat({ messages }: { messages: readonly RawMessage[] }) {
  const transcript = addPage(EMPTY, messages, 0)
  const entries = visibleEntries(transcript)
  const chat = useLiveChat({ model, task, active: true, entries, transcript })
  return (
    <>
      {entries.map((entry) => (
        <EntryView
          taskId="T1"
          key={entry.index}
          {...transcript}
          model={model}
          entry={entry}
          live={chat.live}
          tail={chat.tails.get(entry.index) ?? 0}
          show={{}}
          flash={false}
          locale="en"
          acts={{ text: () => "", copy: () => {} }}
        />
      ))}
      <aside>{chat.status}</aside>
    </>
  )
}

const SEEN = /<span class="[^"]*hidden group-data-tool-seen[^>]*>[^<]*<\/span>/g
const words = (html: string) =>
  html
    .replace(/<bdi dir="ltr">([^<]*)<\/bdi>/g, "$1")
    .replace(/<span class="inline-block[^>]*>([^<]*)<\/span>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim()

function look(
  turn: readonly RawMessage[],
  sec: number,
  o: { phase?: TurnPhase; moved?: number; live?: Partial<HeadlessLive>; plan?: TurnProgress["plan"] } = {},
) {
  setSystemTime(new Date(at(sec)))
  const live = {
    pid: 1,
    engine: "x",
    working: true,
    mode: null,
    modes: [],
    text: "",
    settled: "",
    tool: null,
    ask: null,
  }
  headlessLive.set({ [liveKey("T", "tab-1")]: { ...live, ...o.live } })
  const progress = { startedAt: at(0), movedAt: at(o.moved ?? sec), phase: o.phase ?? "preparing", plan: o.plan }
  turnProgress.set({ [liveKey("T", "tab-1")]: { progress, skew: 0 } })
  const [thread = "", status = ""] = renderToStaticMarkup(<Chat messages={until(turn, sec)} />).split("<aside>")
  return { thread, status: words(status.replace(SEEN, "")) }
}

test("Codex: every moment of a real turn says what it is doing, what it just did and for how long", () => {
  expect(look(CODEX_TURN, 5, { phase: "thinking" }).status).toBe("Thinking 5s")
  expect(look(CODEX_TURN, 12.1, { phase: "tool" }).status).toStartWith("Read SOUL.md and 2 more")
  expect(look(CODEX_TURN, 20, { phase: "thinking" }).status).toBe("Thinking · done: Read SOUL.md and 2 more 20s")
  expect(look(CODEX_TURN, 41.5, { phase: "tool" }).status).toStartWith("Web docs.pytorch.org and 1 more")
  expect(look(CODEX_TURN, 160).status).toBe("Working out the next step · done: Web docs.pytorch.org and 1 more 2m 40s")
  expect(look(CODEX_TURN, 245, { phase: "writing", live: { text: "All" } }).status).toBe(
    "Writing its reply · done: Edit content.py 4m 05s",
  )
})

test("Codex: a long silence says how long, and a short one says nothing", () => {
  expect(look(CODEX_TURN, 100, { moved: 60 }).status).not.toContain("quiet")
  expect(look(CODEX_TURN, 140, { moved: 60 }).status).toContain("quiet for 1m 20s 2m 20s")
})

test("Codex: the latest three steps stay out of the fold in plain words, and all fold when the turn ends", () => {
  const live = look(CODEX_TURN, 245).thread
  expect(words(live)).toContain("2 earlier steps")
  const recent = live.slice(live.indexOf("recent-steps"))
  expect(recent.match(/data-tp-part="tool"/g)).toHaveLength(3)
  expect(words(recent.replace(/<pre[\s\S]*?<\/pre>/g, ""))).not.toMatch(/await|tools\.|exec/)

  const done = look(CODEX_TURN, 245, { live: { working: false } })
  expect(done.status).toBe("")
  expect(done.thread).not.toContain("recent-steps")
  expect(words(done.thread)).toContain("5 tool calls")
})

test("Claude: running, between steps, writing, silent and done", () => {
  expect(look(CLAUDE_TURN, 30, { phase: "tool" }).status).toBe("Run the retry tests Plan 1/2 30s")
  expect(look(CLAUDE_TURN, 16).status).toBe("Working out the next step · done: Edit retry.ts Plan 1/2 16s")
  expect(look(CLAUDE_TURN, 70, { live: { text: "Fixed" } }).status).toStartWith(
    "Writing its reply · done: Run the retry",
  )
  expect(look(CLAUDE_TURN, 170, { moved: 60 }).status).toContain("quiet for 1m 50s")
  const done = look(CLAUDE_TURN, 70, { live: { working: false } })
  expect(done.thread).not.toContain("recent-steps")
  expect(words(done.thread)).toContain("6 tool calls")
})

test("a plan shows only when this turn kept one and all of it is in sight", () => {
  const plan = (messages: readonly RawMessage[]) => {
    const transcript = addPage(EMPTY, messages, 0)
    return listedPlan(transcript, runningTurn(transcript.entries))
  }
  expect(plan(CLAUDE_TURN)).toEqual({ done: 1, total: 2 })
  expect(plan(CODEX_TURN)).toBeUndefined()
  expect(plan(CLAUDE_TURN.filter((message) => !JSON.stringify(message).includes("Find it")))).toBeUndefined()
  expect(look(CODEX_TURN, 20, { plan: { done: 2, total: 5 } }).status).toContain("Plan 2/5")
})

test("a step names the work in a command, not the command", () => {
  const line = (name: string, input: unknown) => stepBrief({ name, callId: "c", input }, () => undefined, false).line
  expect(line("Bash", { command: "cd /a && FOO=1 bun test test/x.test.ts 2>&1 | tail -5" })).toBe("Run tests x.test.ts")
  expect(line("Bash", { command: "git add -A && git commit -m 'x'" })).toBe("Git commit")
  expect(line("shell", { command: ["bash", "-lc", "rg -n 'retry|again' src"] })).toBe("Search “retry”")
  expect(line("exec", 'text(await tools.write_stdin({session_id:4,chars:""}))')).toBe("Wait for a running command")
  expect(line("exec", 'store("html",String.raw`<p>`)')).toBe("Run a script")
  expect(line("exec", "text(await tools.exec_command({cmd:`cd ${load('dir')}; cat a.md`}))")).toBe("Read a.md")
  expect(stepBrief(labelTool("Edit /w/a.ts, /w/b.ts"), () => undefined, true).line).toStartWith("Edit a.ts")
})

test("a reply is on screen once when the history has it before the engine says it is done", () => {
  Reflect.set(globalThis, "window", { matchMedia: () => ({ matches: false }) })
  const live = { working: true, settled: "", text: "The plan is fir", ask: null, tool: null, error: null }
  headlessLive.set({ [liveKey("T", "tab-1")]: live as unknown as HeadlessLive })
  const Thread = ({ messages }: { messages: readonly RawMessage[] }) => {
    const transcript = addPage(EMPTY, messages, 0)
    return useLiveChat({ model, task, active: true, entries: visibleEntries(transcript), transcript }).thread
  }
  const said = (role: string, text: string) => ({ role, timestamp: "", blocks: [{ type: "text", text }] })
  const asked = said("user", "What is the plan?")
  const shown = (messages: readonly RawMessage[]) => renderToStaticMarkup(<Thread messages={messages} />)
  expect(shown([asked])).toContain('data-tp-part="live-text"')
  expect(shown([asked, said("assistant", "The plan is first, second.")])).not.toContain("live-text")
  const last = { ...said("assistant", "The plan is first, second."), timestamp: new Date(1_000).toISOString() }
  turnProgress.set({
    [liveKey("T", "tab-1")]: { progress: { startedAt: 2_000, movedAt: 2_000, phase: "writing" }, skew: 0 },
  })
  expect(shown([last])).toContain('data-tp-part="live-text"')
  expect(shown([last, asked, { ...last, timestamp: new Date(3_000).toISOString() }])).not.toContain("live-text")
})

test("an engine whose screen the chat cannot read shows its running turn from the session's status", () => {
  Reflect.set(globalThis, "window", { matchMedia: () => ({ matches: false }) })
  setSystemTime(new Date(5_000))
  const asked = { role: "user", timestamp: new Date(1_000).toISOString(), blocks: [{ type: "text", text: "Hello" }] }
  const Status = ({ row }: { row: TaskRow }) => {
    const transcript = addPage(EMPTY, [asked], 0)
    const entries = visibleEntries(transcript)
    return <aside>{useLiveChat({ model, task: row, active: true, entries, transcript }).status}</aside>
  }
  const shown = (protocol: string, tab: string, kind: string) => {
    const row = { ...task, engine: { id: protocol, protocol }, tabStatus: { [tab]: { kind, since: 0 } } }
    return words(renderToStaticMarkup(<Status row={row as unknown as TaskRow} />).replace(SEEN, ""))
  }
  expect(shown("antigravity", "tab-1", "running")).toBe("Working out the next step 4s")
  expect(shown("antigravity", "tab-1", "needs-input")).toBe("")
  expect(shown("antigravity", "tab-1", "done")).toBe("")
  expect(shown("antigravity", "tab-2", "running")).toBe("")
  expect(shown("claude", "tab-1", "running")).toBe("Working out the next step 4s")
  expect(shown("claude", "tab-1", "done")).toBe("")
})

test("a tool's name is said once when its description already starts with it, and a command is left as written", () => {
  expect(withoutName("Read", "Read rest of the markup walk")).toBe("rest of the markup walk")
  expect(withoutName("Read", "Reads the walk")).toBe("Reads the walk")
  const row = (tool: { name: string; summary: string; input: unknown }, plain: boolean) =>
    renderToStaticMarkup(<ToolRow tool={{ callId: "c", ...tool }} failed={false} show={{}} plain={plain} />).replace(
      /<[^>]+>/g,
      "",
    )
  const described = { command: "sed -n '40,90p' walk.ts", description: "Read rest of the markup walk" }
  expect(row({ name: "Bash", summary: "sed", input: described }, true)).toStartWith("Read rest of the markup walk")
  const script = row({ name: "Bash", summary: "bash run.sh", input: { command: "bash run.sh" } }, false)
  expect(script).toStartWith("Run")
  expect(script).toEndWith("bash run.sh")
})

test("a finished step is named like the running one, and a file keeps its whole path", () => {
  const row = (tool: { name: string; summary: string; input: unknown }) =>
    renderToStaticMarkup(<ToolRow tool={{ callId: "c", ...tool }} failed={false} show={{}} />).replace(/<[^>]+>/g, "")
  locale.set("zh")
  expect(row({ name: "Bash", summary: "sleep 15", input: { command: "sleep 15" } })).toBe("运行sleep 15")
  expect(row({ name: "Read", summary: "site/index.html", input: { file_path: "site/index.html" } })).toBe(
    "读site/index.html",
  )
  expect(row({ name: "mcp__files__stat", summary: "a.txt", input: { of: "a.txt" } })).toContain("a.txt")
  locale.set("en")
})
