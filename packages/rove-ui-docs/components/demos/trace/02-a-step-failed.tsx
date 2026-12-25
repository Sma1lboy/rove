import { Trace, type TraceSpan } from "@sma1lboy/rove-ui/ai/trace.tsx"

const SPANS: readonly TraceSpan[] = [
  { id: "turn", name: "Open a pull request", start: 0, duration: 95_000 },
  { id: "lint", name: "bun run lint", start: 0, duration: 12_000, depth: 1, tone: "success" },
  { id: "test", name: "bun test", start: 12_000, duration: 61_000, depth: 1, tone: "success" },
  { id: "push", name: "git push origin fix/refund-rounding", start: 73_000, duration: 4000, depth: 1, tone: "info" },
  {
    id: "pr",
    name: "gh pr create",
    start: 77_000,
    duration: 18_000,
    depth: 1,
    tone: "info",
    state: "error",
    note: "timed out",
  },
]

export default function TraceFailed() {
  return <Trace className="w-full max-w-2xl" spans={SPANS} title="Pull request" selected="pr" />
}
