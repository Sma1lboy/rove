import type { AgentState } from "@sma1lboy/rove-ui/agent-status.tsx"
import type { DotLook } from "@sma1lboy/rove-ui/status-dots.tsx"

export type Line = { readonly who: "you" | "agent" | "tool" | "failed"; readonly text: string }
export type Session = {
  readonly id: number
  readonly title: string
  readonly branch: string
  readonly state: AgentState
  readonly lines: readonly Line[]
}

export const lookOf = (state: AgentState): DotLook =>
  state === "done" ? "done" : state === "error" ? "error" : state === "waiting" ? "waiting" : "working"

export const AFTER_SEND: readonly AgentState[] = ["thinking", "reading", "streaming", "executing", "done"]

export const SESSIONS: readonly Session[] = [
  {
    id: 1,
    title: "Refunds round to the cent",
    branch: "fix/refund-rounding",
    state: "executing",
    lines: [
      { who: "you", text: "A refund of 10.005 comes out as 10.00. It should be 10.01." },
      { who: "tool", text: "Read src/billing/refund.ts" },
      { who: "agent", text: "The amount is cut off, not rounded. I will round half up and add a test for it." },
      { who: "tool", text: "Edit src/billing/refund.ts" },
    ],
  },
  {
    id: 2,
    title: "Search box in the session list",
    branch: "feat/session-search",
    state: "reading",
    lines: [
      { who: "you", text: "Add a search box above the session list. It filters by title as you type." },
      { who: "tool", text: "Search for SessionList" },
    ],
  },
  {
    id: 3,
    title: "Move settings to their own page",
    branch: "feat/settings-page",
    state: "waiting",
    lines: [
      { who: "you", text: "Settings live in a dialog today. Give them a page at /settings." },
      { who: "tool", text: "Read src/routes.tsx" },
      { who: "agent", text: "Should the old dialog stay as a shortcut, or go away?" },
    ],
  },
  {
    id: 4,
    title: "Dark mode for the docs",
    branch: "feat/docs-dark",
    state: "done",
    lines: [
      { who: "you", text: "The docs have no dark mode. Follow the system setting." },
      { who: "tool", text: "Edit docs/theme.css" },
      { who: "agent", text: "The docs follow the system setting now, and a button in the header overrides it." },
    ],
  },
  {
    id: 5,
    title: "Flaky upload test",
    branch: "fix/upload-test",
    state: "error",
    lines: [
      { who: "you", text: "upload.test.ts fails now and then. Find out why." },
      { who: "failed", text: "Run bun test upload" },
      { who: "agent", text: "The test server did not start: port 4010 is already in use." },
    ],
  },
]
