import type { Step } from "./playback"

const BEFORE = `export function refundShare(lines: Line[], refund: number): number[] {
  return lines.map((line) => Math.floor(refund * line.share))
}`
const AFTER = `export function refundShare(lines: Line[], refund: number): number[] {
  const parts = lines.map((line) => Math.floor(refund * line.share))
  const last = parts.length - 1
  if (last >= 0) parts[last] += refund - parts.reduce((a, b) => a + b, 0)
  return parts
}`
const TEST_RUN =
  "\u001b[1mbun test\u001b[0m \u001b[2mv1.3.13\u001b[0m\n\ntest/refund.test.ts:\n\u001b[32m✓\u001b[0m refundShare splits by share \u001b[2m[0.41ms]\u001b[0m\n\u001b[32m✓\u001b[0m refundShare keeps every cent on three equal lines \u001b[2m[0.08ms]\u001b[0m\n\u001b[32m✓\u001b[0m refundShare gives one line the whole refund \u001b[2m[0.05ms]\u001b[0m\n\u001b[32m✓\u001b[0m refundShare handles an empty order \u001b[2m[0.04ms]\u001b[0m\n\n\u001b[32m 14 pass\u001b[0m\n\u001b[2m 0 fail\u001b[0m\n 31 expect() calls\nRan 14 tests across 3 files. \u001b[2m[212.00ms]\u001b[0m\n"

export const FIX_TURN: readonly Step[] = [
  {
    kind: "reasoning",
    text: "Three lines of 33.33 give 99.99, so a cent goes missing. refundShare floors every part. Rounding to nearest could pay back more than was charged. Floor every part and hand the remainder to the last line.",
  },
  { kind: "text", text: "I will look at how the refund is split, then fix it and run the tests." },
  {
    kind: "plan",
    title: "Plan",
    items: [
      "Find where the refund is split",
      "Give the last line the remainder",
      "Add a test for three equal lines",
      "Run the billing tests",
    ],
  },
  {
    kind: "tool",
    name: "Grep",
    summary: "refundShare",
    ms: 700,
    input: { pattern: "refundShare", path: "src" },
    output: "src/billing/refund.ts:12\nsrc/billing/checkout.ts:88\ntest/refund.test.ts:3",
  },
  {
    kind: "tool",
    name: "Read",
    summary: "src/billing/refund.ts",
    ms: 500,
    input: { path: "src/billing/refund.ts" },
    output: BEFORE,
  },
  {
    kind: "tool",
    name: "Edit",
    summary: "src/billing/refund.ts",
    ms: 900,
    input: { path: "src/billing/refund.ts" },
    output: "Changed 4 lines.",
  },
  { kind: "diff", filename: "src/billing/refund.ts", language: "ts", before: BEFORE, after: AFTER },
  { kind: "approval", title: "Run this command?", tool: "Bash", detail: "bun test billing" },
  { kind: "terminal", command: "bun test billing", output: TEST_RUN, exitCode: 0 },
  {
    kind: "text",
    text: "Fixed. `refundShare` now floors every part and gives the **last line** whatever is left, so the parts always add up.\n\n| Order | Before | After |\n| --- | --: | --: |\n| 3 × 33.33 | 99.99 | 100.00 |\n| 1 × 100.00 | 100.00 | 100.00 |\n\nAll 14 billing tests pass. Want me to open a pull request?",
  },
]

export const SHORT_TURN: readonly Step[] = [
  { kind: "reasoning", text: "A small follow-up. One file, no command to run." },
  { kind: "tool", name: "Read", summary: "test/refund.test.ts", ms: 500, output: "42 lines" },
  { kind: "tool", name: "Edit", summary: "test/refund.test.ts", ms: 800, output: "Added 9 lines." },
  {
    kind: "text",
    text: 'Added a test:\n\n```ts\ntest("keeps every cent on three equal lines", () => {\n  const parts = refundShare(threeEqualLines, 10000)\n  expect(parts).toEqual([3333, 3333, 3334])\n})\n```\n\nIt fails on the old code and passes now.',
  },
]

export interface DemoSession {
  readonly id: string
  readonly title: string
  readonly state: "working" | "waiting" | "paused" | "error" | "done" | "idle"
  readonly stateLabel: string
  readonly branch: string
  readonly model: string
  readonly percent: number
  readonly added: number
  readonly removed: number
  readonly updated: string
  readonly preview: string
  readonly ask: string
  readonly unread?: number
}

export const DEMO_SESSIONS: readonly DemoSession[] = [
  {
    id: "refund",
    title: "Partial refunds lose a cent",
    state: "working",
    stateLabel: "Working",
    branch: "fix/refund-rounding",
    model: "Opus",
    percent: 42,
    added: 14,
    removed: 3,
    updated: "now",
    preview: "Running bun test billing",
    ask: "A partial refund on three equal lines pays back 99.99 instead of 100. Find out why and fix it.",
  },
  {
    id: "invoice",
    title: "Invoice PDF cuts off long addresses",
    state: "waiting",
    stateLabel: "Needs you",
    branch: "fix/invoice-wrap",
    model: "Sonnet",
    percent: 18,
    added: 6,
    removed: 1,
    updated: "2m",
    preview: "Wants to run bun run build",
    ask: "Long shipping addresses are cut off in the invoice PDF.",
    unread: 1,
  },
  {
    id: "search",
    title: "Search is slow on large workspaces",
    state: "done",
    stateLabel: "Done",
    branch: "perf/search-index",
    model: "Opus",
    percent: 71,
    added: 212,
    removed: 96,
    updated: "14m",
    preview: "Search is 6× faster, pull request is open",
    ask: "Search takes four seconds on a workspace with 40k files.",
  },
  {
    id: "login",
    title: "Login loops on Safari",
    state: "error",
    stateLabel: "Stopped",
    branch: "fix/safari-login",
    model: "Sonnet",
    percent: 93,
    added: 31,
    removed: 12,
    updated: "1h",
    preview: "The context is full",
    ask: "Safari users are sent back to the login page after signing in.",
  },
  {
    id: "docs",
    title: "Write the webhooks guide",
    state: "paused",
    stateLabel: "Paused",
    branch: "docs/webhooks",
    model: "Haiku",
    percent: 9,
    added: 120,
    removed: 0,
    updated: "3h",
    preview: "Drafted the first two sections",
    ask: "Write a guide for the new webhooks API.",
  },
  {
    id: "deps",
    title: "Update dependencies",
    state: "idle",
    stateLabel: "Idle",
    branch: "chore/deps",
    model: "Haiku",
    percent: 4,
    added: 0,
    removed: 0,
    updated: "yesterday",
    preview: "Nothing yet",
    ask: "Update the dependencies that have security fixes.",
  },
]

export const DEMO_MODELS = [
  { id: "opus", name: "Opus", provider: "Claude", note: "Best at hard problems", context: "200k" },
  {
    id: "sonnet",
    name: "Sonnet",
    provider: "Claude",
    note: "Fast, good for everyday work",
    context: "200k",
    badge: "Default",
  },
  { id: "haiku", name: "Haiku", provider: "Claude", note: "Fastest, for small edits", context: "200k" },
] as const

export const DEMO_PROMPTS = [
  { id: "why", text: "Explain why this test fails", icon: "question-mark" },
  { id: "fix", text: "Fix the failing billing tests", icon: "hammer" },
  { id: "review", text: "Review my last commit", icon: "eye" },
  { id: "pr", text: "Open a pull request", icon: "git-pull-request" },
] as const
