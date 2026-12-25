import type { AgentState } from "@sma1lboy/rove-ui/agent-status.tsx"
import type { DotLook } from "@sma1lboy/rove-ui/status-dots.tsx"

export type Step =
  | { readonly you: string }
  | { readonly rest: AgentState; readonly ms: number }
  | {
      readonly tool: string
      readonly doing: AgentState
      readonly ms: number
      readonly fails?: boolean
      readonly diff?: readonly string[]
    }
  | { readonly say: string }

export type Row =
  | { readonly kind: "you"; readonly text: string }
  | {
      readonly kind: "tool"
      readonly text: string
      readonly state: "running" | "ok" | "failed"
      readonly doing: AgentState
      readonly diff?: readonly string[]
    }
  | { readonly kind: "say"; readonly text: string; readonly live: boolean }

export interface Session {
  readonly id: number
  readonly title: string
  readonly branch: string
  readonly ends: AgentState
  readonly script: readonly Step[]
}

export const lookOf = (state: AgentState): DotLook =>
  state === "done" ? "done" : state === "error" ? "error" : state === "waiting" ? "waiting" : "working"

export const settled = (steps: readonly Step[]): Row[] =>
  steps.flatMap((step): Row[] =>
    "you" in step
      ? [{ kind: "you", text: step.you }]
      : "tool" in step
        ? [{ kind: "tool", text: step.tool, state: step.fails ? "failed" : "ok", doing: step.doing, diff: step.diff }]
        : "say" in step
          ? [{ kind: "say", text: step.say, live: false }]
          : [],
  )

const REPLY = {
  en: {
    tool: "Search the project",
    say: "This page has no agent behind it, so nothing will change. This is how a reply looks while it arrives: the text streams in, the round button turns into stop, and the status line names each step.",
  },
  zh: {
    tool: "Search the project",
    say: "这个页面后面没有接 agent，所以什么都不会改。回复到达时就是这个样子：文字一点点出来，圆形按钮变成停止，状态行会说出每一步在做什么。",
  },
}

export const replyTo = (text: string, lang: "en" | "zh"): readonly Step[] => [
  { you: text },
  { rest: "thinking", ms: 900 },
  { tool: REPLY[lang].tool, doing: "searching", ms: 1100 },
  { say: REPLY[lang].say },
]

const EN: readonly Session[] = [
  {
    id: 1,
    title: "Refunds round to the cent",
    branch: "fix/refund-rounding",
    ends: "done",
    script: [
      { you: "A refund of 10.005 comes out as 10.00. It should be 10.01." },
      { rest: "thinking", ms: 1000 },
      { tool: "Read src/billing/refund.ts", doing: "reading", ms: 900 },
      { tool: "Search for toFixed", doing: "searching", ms: 800 },
      { say: "The amount is cut off, not rounded. I will round half up and add a test for the half cent." },
      {
        tool: "Edit src/billing/refund.ts",
        doing: "executing",
        ms: 1300,
        diff: ["- return Math.floor(cents) / 100", "+ return Math.round(cents + Number.EPSILON) / 100"],
      },
      { tool: "Run bun test refund", doing: "verifying", ms: 1600 },
      { say: "Done. 10.005 now refunds 10.01, and 12 tests pass with the new one." },
    ],
  },
  {
    id: 2,
    title: "Search box in the session list",
    branch: "feat/session-search",
    ends: "done",
    script: [
      { you: "Add a search box above the session list. It filters by title as you type." },
      { rest: "planning", ms: 1100 },
      { tool: "Search for SessionList", doing: "searching", ms: 900 },
      { tool: "Read src/rail/session-list.tsx", doing: "reading", ms: 800 },
      { say: "The list already takes a filter. I will add the field and pass what you type to it." },
      {
        tool: "Edit src/rail/session-list.tsx",
        doing: "executing",
        ms: 1400,
        diff: ['+ <ToolbarSearch label="Search sessions" value={query} onChange={setQuery} />'],
      },
      { say: "The box is in. Escape clears it and keeps the focus there." },
    ],
  },
  {
    id: 3,
    title: "Move settings to their own page",
    branch: "feat/settings-page",
    ends: "waiting",
    script: [
      { you: "Settings live in a dialog today. Give them a page at /settings." },
      { tool: "Read src/routes.tsx", doing: "reading", ms: 900 },
      { say: "Should the old dialog stay as a shortcut, or go away?" },
    ],
  },
  {
    id: 4,
    title: "Flaky upload test",
    branch: "fix/upload-test",
    ends: "error",
    script: [
      { you: "upload.test.ts fails now and then. Find out why." },
      { rest: "thinking", ms: 900 },
      { tool: "Run bun test upload", doing: "verifying", ms: 1500, fails: true },
      { say: "The test server did not start: port 4010 is already in use." },
    ],
  },
  {
    id: 5,
    title: "把设置页翻译成中文，保留所有快捷键说明",
    branch: "feat/settings-zh",
    ends: "done",
    script: [
      { you: "把设置页翻译成中文，快捷键说明不要动。" },
      { tool: "Read src/i18n/en.ts", doing: "reading", ms: 900 },
      { say: "一共 84 条文案。我会逐条翻译，快捷键保持原样。" },
      { tool: "Edit src/i18n/zh.ts", doing: "executing", ms: 1500 },
      { say: "翻译好了，84 条都有中文，构建通过。" },
    ],
  },
  {
    id: 6,
    title: "Dark mode for the docs",
    branch: "feat/docs-dark",
    ends: "done",
    script: [
      { you: "The docs have no dark mode. Add one that follows the system." },
      { tool: "Edit docs/theme.css", doing: "executing", ms: 1300 },
      { say: "The docs follow the system now, and the header has a switch for it." },
    ],
  },
  {
    id: 7,
    title: "Pair a phone with a six digit code",
    branch: "feat/pairing",
    ends: "executing",
    script: [
      { you: "Let me pair my phone by typing a six digit code." },
      { rest: "thinking", ms: 900 },
      { tool: "Read src/pair/code.ts", doing: "reading", ms: 900 },
      { say: "The code is made on the server and lasts two minutes. I am adding the screen that asks for it." },
    ],
  },
  {
    id: 8,
    title: "Remember the last engine per project",
    branch: "feat/engine-memory",
    ends: "waiting",
    script: [
      { you: "A new session should start with the engine I used last in that project." },
      { tool: "Search for defaultEngine", doing: "searching", ms: 1000 },
      { say: "Should a project you have never opened start with Claude, or ask you?" },
    ],
  },
]

const ZH: readonly Session[] = [
  {
    id: 1,
    title: "退款金额四舍五入到分",
    branch: "fix/refund-rounding",
    ends: "done",
    script: [
      { you: "退 10.005 元，到账是 10.00，应该是 10.01。" },
      { rest: "thinking", ms: 1000 },
      { tool: "Read src/billing/refund.ts", doing: "reading", ms: 900 },
      { tool: "Search for toFixed", doing: "searching", ms: 800 },
      { say: "金额是被直接截断的，没有四舍五入。我改成四舍五入，再补一个半分钱的测试。" },
      {
        tool: "Edit src/billing/refund.ts",
        doing: "executing",
        ms: 1300,
        diff: ["- return Math.floor(cents) / 100", "+ return Math.round(cents + Number.EPSILON) / 100"],
      },
      { tool: "Run bun test refund", doing: "verifying", ms: 1600 },
      { say: "改好了。10.005 现在退 10.01，加上新测试一共 12 个，全部通过。" },
    ],
  },
  {
    id: 2,
    title: "会话列表加搜索框",
    branch: "feat/session-search",
    ends: "done",
    script: [
      { you: "在会话列表上面加一个搜索框，边输入边按标题筛选。" },
      { rest: "planning", ms: 1100 },
      { tool: "Search for SessionList", doing: "searching", ms: 900 },
      { tool: "Read src/rail/session-list.tsx", doing: "reading", ms: 800 },
      { say: "列表本来就能接收筛选条件。我加上输入框，把你输入的内容传给它。" },
      {
        tool: "Edit src/rail/session-list.tsx",
        doing: "executing",
        ms: 1400,
        diff: ['+ <ToolbarSearch label="Search sessions" value={query} onChange={setQuery} />'],
      },
      { say: "搜索框加好了。按 Esc 会清空，光标留在框里。" },
    ],
  },
  {
    id: 3,
    title: "把设置挪到单独的页面",
    branch: "feat/settings-page",
    ends: "waiting",
    script: [
      { you: "设置现在是个弹窗，给它做一个 /settings 页面。" },
      { tool: "Read src/routes.tsx", doing: "reading", ms: 900 },
      { say: "原来的弹窗要留着当快捷入口，还是直接去掉？" },
    ],
  },
  {
    id: 4,
    title: "上传测试时好时坏",
    branch: "fix/upload-test",
    ends: "error",
    script: [
      { you: "upload.test.ts 隔三差五就挂一次，查查为什么。" },
      { rest: "thinking", ms: 900 },
      { tool: "Run bun test upload", doing: "verifying", ms: 1500, fails: true },
      { say: "测试服务器没起来：4010 端口已经被占用了。" },
    ],
  },
  {
    id: 5,
    title: "Translate the settings page and keep every keyboard shortcut as it is",
    branch: "feat/settings-en",
    ends: "done",
    script: [
      { you: "Translate the settings page into English. Leave the shortcuts alone." },
      { tool: "Read src/i18n/zh.ts", doing: "reading", ms: 900 },
      { say: "There are 84 strings. I will go through them one by one and keep the shortcuts as they are." },
      { tool: "Edit src/i18n/en.ts", doing: "executing", ms: 1500 },
      { say: "All 84 strings have English now, and the build passes." },
    ],
  },
  {
    id: 6,
    title: "给文档加深色模式",
    branch: "feat/docs-dark",
    ends: "done",
    script: [
      { you: "文档还没有深色模式，加一个，默认跟随系统。" },
      { tool: "Edit docs/theme.css", doing: "executing", ms: 1300 },
      { say: "文档现在跟随系统外观，页头多了一个切换按钮。" },
    ],
  },
  {
    id: 7,
    title: "用六位数字配对手机",
    branch: "feat/pairing",
    ends: "executing",
    script: [
      { you: "我想输入一个六位数字就能把手机配上。" },
      { rest: "thinking", ms: 900 },
      { tool: "Read src/pair/code.ts", doing: "reading", ms: 900 },
      { say: "配对码由服务器生成，两分钟内有效。我正在加输入配对码的那一屏。" },
    ],
  },
  {
    id: 8,
    title: "记住每个项目上次用的引擎",
    branch: "feat/engine-memory",
    ends: "waiting",
    script: [
      { you: "新建会话时，默认用我在这个项目里上次用的引擎。" },
      { tool: "Search for defaultEngine", doing: "searching", ms: 1000 },
      { say: "从没打开过的项目，是默认用 Claude，还是先问你？" },
    ],
  },
]

export const SESSIONS = { en: EN, zh: ZH }
