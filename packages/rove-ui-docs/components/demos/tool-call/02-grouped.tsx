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
      <ToolGroup
        label={<span>Searched the billing package and its tests for every place a refund is rounded</span>}
        labelTip="Searched the billing package and its tests for every place a refund is rounded"
        count={1}
      >
        <ToolCall
          name="Grep"
          summary={<code>packages/billing/src/refunds/partial/refund-share-with-remainder-on-the-largest-line.ts</code>}
          summaryTip="packages/billing/src/refunds/partial/refund-share-with-remainder-on-the-largest-line.ts"
          state="ok"
          duration="0.4s"
        />
      </ToolGroup>
    </div>
  )
}
