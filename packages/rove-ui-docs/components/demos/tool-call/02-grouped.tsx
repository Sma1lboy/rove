import { ToolCall, ToolGroup } from "@sma1lboy/rove-ui/ai/tool-call.tsx"

export default function ToolCallGrouped() {
  return (
    <div className="flex w-full max-w-xl flex-col">
      <ToolGroup label="Read 3 files" count={3}>
        <ToolCall name="Read" summary="src/billing/refund.ts" state="ok" duration="0.2s" />
        <ToolCall name="Read" summary="src/billing/lines.ts" state="ok" duration="0.1s" />
        <ToolCall name="Read" summary="test/refund.test.ts" state="ok" duration="0.2s" />
      </ToolGroup>
      <ToolCall name="Bash" summary="bun test billing" state="ok" duration="3.8s" output="14 pass, 0 fail" />
    </div>
  )
}
