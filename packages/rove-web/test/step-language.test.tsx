import { afterEach, beforeEach, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { BotPanel } from "../src/bots/bot-panel.tsx"
import { locale } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { headlessLive, liveKey } from "../src/transcript/headless-live.ts"
import { stepBrief } from "../src/transcript/live/step-brief.ts"
import { ToolRow } from "../src/transcript/transcript-parts.tsx"

const was = locale.get()
const realWindow = globalThis.window
beforeEach(() => {
  locale.set("zh")
  Reflect.set(globalThis, "window", { location: { hash: "", search: "" }, matchMedia: () => ({ matches: false }) })
})
afterEach(() => {
  locale.set(was)
  headlessLive.set({})
  Reflect.set(globalThis, "window", realWindow)
})

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")
const step = (command: string, description: string) => ({ name: "Bash", callId: "c", input: { command, description } })
const line = (tool: ReturnType<typeof step>) => stepBrief(tool, () => undefined, false).line

test("an English description does not stand for a step on a page in another language, one in its language does", () => {
  const loads = step("cat ~/.rove/bots/kim/MEMORY.md", "Check which chat this is and load memory")
  expect(line(loads)).toBe("读 MEMORY.md")
  expect(line(step("make site", "Build the page"))).toBe("运行 make site")
  expect(line(step("cat a.md", "看看 README 写了什么"))).toBe("看看 README 写了什么")
  expect(line(step("grep -c 'slow$' server.log", "Count the slow lines"))).toBe("搜 “slow$”")
  locale.set("en")
  expect(line(loads)).toBe("Check which chat this is and load memory")
})

test("the opened row still holds the description, the closed one does not", () => {
  const tool = { ...step("git ls-files", "List all tracked files"), summary: "git ls-files" }
  const html = renderToStaticMarkup(<ToolRow plain tool={tool} failed={false} show={{}} />)
  const [closed = "", opened = ""] = html.split("</summary>")
  expect(text(closed)).toContain("列出文件")
  expect(text(closed)).not.toContain("List all")
  expect(text(opened)).toContain("List all tracked files git ls-files")
})

test("the side panel names the running step in Rove's words, as the chat does", () => {
  const bot = {
    id: "B",
    label: "Kim",
    title: "Kim",
    repo: "/bots/kim",
    connector: "bot",
    rowStatus: { kind: "running", since: 0 },
  }
  const model = {
    remote: createStore([]),
    tasks: createStore({ tasks: [bot], gates: [] }),
    tabs: createStore({ B: [{ id: "tab-1", kind: "engine", engineAlive: true }] }),
    selection: createStore({ taskId: "B", tabId: "tab-1" }),
    client: {
      conn: createStore({ state: "connecting", hello: null, failures: 0 }),
      on: () => () => {},
      onOpen: () => () => {},
      request: () => new Promise(() => {}),
    },
  } as unknown as AppModel
  const live = { pid: 1, engine: "claude", working: true, mode: null, modes: [], text: "", settled: "", ask: null }
  headlessLive.set({ [liveKey("B", "tab-1")]: { ...live, tool: "Bash cat MEMORY.md" } })
  const html = text(renderToStaticMarkup(<BotPanel model={model} task={bot as unknown as TaskRow} />))
  expect(html).toContain("读 MEMORY.md")
  expect(html).not.toContain("Bash cat")
})
