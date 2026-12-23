import { afterAll, beforeEach, expect, test } from "bun:test"
import { CHAT_FOLD_BODY, CHAT_ROW, CHAT_ROW_LEAD } from "@sma1lboy/rove-ui/chat-row.tsx"
import { renderToStaticMarkup } from "react-dom/server"
import { locale } from "../src/i18n/index.ts"
import { TurnStatus } from "../src/transcript/live/turn-status.tsx"
import { ScreenBlocks } from "../src/transcript/screen-chat-view.tsx"
import type { Entry, ToolLine } from "../src/transcript/transcript-data.ts"
import { NoticeRow, Thinking, ToolRow, ToolsFold } from "../src/transcript/transcript-parts.tsx"

const prevWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
const fakeWindow = { matchMedia: () => ({ matches: false }), setTimeout, clearTimeout }
function ensureWindow(): void {
  if (typeof globalThis.window === "undefined" || typeof globalThis.window.matchMedia !== "function") {
    Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: fakeWindow })
  }
}
beforeEach(ensureWindow)
afterAll(() => {
  if (prevWindow) Object.defineProperty(globalThis, "window", prevWindow)
  else Reflect.deleteProperty(globalThis, "window")
})

const NO_DETAILS = new Map()

test("expandable notices, expandable tool calls, thinking and live notes share one fold chevron, leading slot and typography", () => {
  const prev = locale.get()
  try {
    locale.set("en")
    const notice: Entry = {
      index: 1,
      role: "system",
      at: "2026-12-07T16:31:00.000Z",
      text: "done",
      tools: [],
      notice: {
        kind: "peer",
        rove: "peer",
        from: "T-1",
        status: "succeeded",
        summary: "bot panel updated",
        details: "Full details here",
      },
    }
    const expandableTool: ToolLine = {
      callId: "c1",
      name: "Bash",
      summary: "git log --oneline…",
      full: "git log --oneline -n 20",
    }
    const noticeHtml = renderToStaticMarkup(<NoticeRow entry={notice} flash={false} when="04:31 PM" />)
    const toolHtml = renderToStaticMarkup(<ToolRow tool={expandableTool} failed={false} show={{}} />)
    const thinkingHtml = renderToStaticMarkup(<Thinking text={"First thought line\nSecond thought line"} />)
    const liveNoteHtml = renderToStaticMarkup(
      <ScreenBlocks
        blocks={[{ kind: "note", text: "Ran 2 tools" }]}
        details={new Map([[0, <p key="d">detail</p>]])}
        menu={null}
        onAnswer={() => {}}
      />,
    )

    for (const html of [noticeHtml, toolHtml, thinkingHtml, liveNoteHtml]) {
      expect(html).toContain('data-row-lead="fold"')
      expect(html).toContain("data-fold-chevron")
      expect(html).toContain(CHAT_ROW_LEAD)
      expect(html).toContain(CHAT_ROW)
      expect(html).toContain(CHAT_FOLD_BODY)
      expect(html).not.toContain("w-1.5")
      expect(html).not.toContain("group-open/fold")
    }
    expect(thinkingHtml).toContain("Thinking")
    expect(thinkingHtml).toContain("First thought line")
    expect(thinkingHtml).toContain("Second thought line")

    locale.set("zh")
    const zhThinking = renderToStaticMarkup(<Thinking text="先检查对齐" />)
    expect(zhThinking).toContain("思考")
  } finally {
    locale.set(prev)
  }
})

test("static, running and live-status rows share the same leading slot width and monospace meta typography", () => {
  const staticTool: ToolLine = { callId: "c1", name: "Read", summary: "/tmp/a.png" }
  const runningToolHtml = renderToStaticMarkup(<ToolRow tool={staticTool} failed={false} running show={{}} />)
  const doneToolHtml = renderToStaticMarkup(<ToolRow tool={staticTool} failed={false} show={{}} />)
  const failedToolHtml = renderToStaticMarkup(<ToolRow tool={staticTool} failed show={{}} />)
  const liveStatusHtml = renderToStaticMarkup(<TurnStatus live="T/tab-1" running="Read a.png" />)
  const liveToolHtml = renderToStaticMarkup(
    <ScreenBlocks
      blocks={[{ kind: "tool", name: "Read", arg: "/tmp/a.png", state: "running", result: [], diff: [] }]}
      details={NO_DETAILS}
      menu={null}
      onAnswer={() => {}}
    />,
  )

  for (const html of [runningToolHtml, doneToolHtml, failedToolHtml, liveStatusHtml, liveToolHtml]) {
    expect(html).toContain(CHAT_ROW_LEAD)
    expect(html).toContain(CHAT_ROW)
    expect(html).not.toContain("font-sans")
    expect(html).not.toContain("text-body")
  }
  expect(runningToolHtml).toContain('data-row-lead="running"')
  expect(liveStatusHtml).toContain('data-row-lead="running"')
  expect(liveToolHtml).toContain('data-row-lead="running"')
  expect(doneToolHtml).toContain('data-row-lead="ok"')
  expect(failedToolHtml).toContain('data-row-lead="failed"')
})

test("hovering a tool call pops nothing up: no row, fold, group or status text carries a title", () => {
  const tool: ToolLine = { callId: "c1", name: "Bash", summary: "git log", full: "git log --oneline -n 20" }
  const html = renderToStaticMarkup(
    <ToolsFold count={2} bad={1}>
      <ToolRow tool={{ callId: "c2", name: "Read", summary: "a.ts" }} failed={false} show={{}} />
      <ToolRow tool={tool} failed show={{}} />
      <ToolRow tool={tool} failed={false} running show={{}} />
      <ScreenBlocks
        blocks={[{ kind: "tool", state: "ok", name: "Read", arg: "a.ts", result: [], diff: [] }]}
        details={NO_DETAILS}
        menu={null}
        onAnswer={() => {}}
      />
      <TurnStatus live="t" running="Read a.ts" />
    </ToolsFold>,
  )
  expect(html).not.toContain("title=")
})

test("a row that opens to its output also has its whole path inside, for a phone that cut it", () => {
  const path = "packages/checkout/src/refunds/callback.ts"
  const row = (summary: string) =>
    renderToStaticMarkup(
      <ToolRow
        tool={{ callId: "p", name: "Read", summary, input: { path: summary } }}
        failed={false}
        output="ok"
        show={{ output: true }}
      />,
    )
  expect(row(path)).toMatch(new RegExp(`data-tp-part="tool-full"[^>]*>${path}<`))
  expect(row("a.ts")).not.toContain("tool-full")
})
