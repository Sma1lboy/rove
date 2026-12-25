import { ToolCall } from "@sma1lboy/rove-ui/ai/tool-call.tsx"

export default function ToolCallDemo() {
  return (
    <div className="flex w-full max-w-xl flex-col">
      <ToolCall
        name="Read"
        summary="src/billing/refund.ts"
        state="ok"
        duration="0.2s"
        input={{ path: "src/billing/refund.ts" }}
        output={
          "export function refundShare(lines: Line[], refund: number): number[] {\n  return lines.map((line) => Math.floor(refund * line.share))\n}"
        }
      />
      <ToolCall
        name="Edit"
        summary="src/billing/refund.ts"
        state="ok"
        duration="0.4s"
        defaultOpen
        input={{ path: "src/billing/refund.ts", find: "return lines.map(", replace: "const parts = lines.map(" }}
        output="Changed 3 lines."
      />
      <ToolCall name="Bash" summary="bun test billing" state="running" since={Date.now() - 4200} />
      <ToolCall
        name="Bash"
        summary="bun run lint"
        state="failed"
        duration="2.1s"
        input={{ command: "bun run lint" }}
        error={
          "src/billing/refund.ts:4:3 lint/style/useConst\nThis let declares a variable that is only assigned once."
        }
      />
      <ToolCall name="Write" summary="test/refund.test.ts" state="waiting" />
      <ToolCall name="Bash" summary="git push origin main" state="denied" output="You said no to this command." />
    </div>
  )
}
