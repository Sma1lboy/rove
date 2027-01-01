import type { GroupPage } from "@sma1lboy/rove-core/bots/group.ts"
import bots from "./bots-fixture.json"
import { addDemoFile } from "./files.ts"

const PAGE = "site/index.html"
const on = new URLSearchParams(globalThis.location?.search).has("shown")
const inChinese = globalThis.navigator?.language.startsWith("zh") ?? false

const WORDS = inChinese
  ? {
      ask: "把首页改好，改好后打开页面给我看。",
      done: "改好了。点上面的按钮就能看到页面。",
      group: "首页改好了，可以看了。",
    }
  : {
      ask: "Fix the home page, then open it so I can see it.",
      done: "Done. Tap the button above to see the page.",
      group: "The home page is ready to look at.",
    }

const said = (role: string, blocks: readonly object[], minutes: number) => ({
  role,
  timestamp: { $ago_min: minutes },
  blocks,
})

const step = (callId: string, command: string, target: object) => [
  { type: "tool_call", callId, name: "Bash", input: { command } },
  {
    type: "tool_result",
    callId,
    output: JSON.stringify({ target, shown: 0, phones: 1 }),
    isError: false,
  },
]

const conversation = (taskId: string) => {
  const messages = [
    said("user", [{ type: "text", text: WORDS.ask }], 6),
    said(
      "assistant",
      [
        { type: "tool_call", callId: "s1", name: "Read", input: { file_path: PAGE } },
        { type: "tool_result", callId: "s1", output: "<!doctype html>", isError: false },
        { type: "tool_call", callId: "s2", name: "Edit", input: { file_path: PAGE } },
        { type: "tool_result", callId: "s2", output: "ok", isError: false },
        ...step("s3", `rove api panel-show --view browser --path ${PAGE}`, { taskId, view: "files", path: PAGE }),
        ...step("s4", "rove api web nav https://example.com/", {
          taskId,
          view: "browser",
          url: "https://example.com/",
        }),
        ...step("s5", "rove api panel-show --view diff", { taskId, view: "diff" }),
      ],
      5,
    ),
    said("assistant", [{ type: "text", text: WORDS.done }], 4),
  ]
  return {
    source: "history",
    vendor: "claude",
    running: false,
    history: { totalMessages: messages.length, limited: false, messages },
  }
}

if (on) {
  addDemoFile(
    PAGE,
    '<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;padding:32px 24px;background:#fbf7ef;color:#2d2a26;font:17px/1.6 system-ui"><h1 style="font-size:34px;line-height:1.15">Corner Bakery</h1><p>Bread from 7 in the morning, cake from 10.</p><p style="padding:16px;border-radius:14px;background:#f0dfc4">Today: rye, olive, walnut.</p></body>',
  )
  Object.assign(bots.conversations, {
    "B-W2": conversation("B-W2"),
    "B-MOMO": conversation("B-MOMO"),
  })
}

export const demoGroupPage = on
  ? { text: WORDS.group, pages: [{ taskId: "B-MOMO", view: "files", path: PAGE }] satisfies GroupPage[] }
  : null
