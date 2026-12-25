import { CodeBlock } from "@sma1lboy/rove-ui/ai/code-block.tsx"

export default function CodeBlockBare() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <CodeBlock code="bun add @sma1lboy/rove" language="bash" header={false} />
      <CodeBlock
        code="error: expected 100 but received 99.99 at packages/billing/src/refunds/partial/refund-share.test.ts:42:31"
        header={false}
        wrap
      />
      <CodeBlock
        code={
          'const where = "packages/billing/src/refunds/partial/refund-share.test.ts"\nexpect(refundShare(lines, 100).reduce((a, b) => a + b, 0)).toBe(100)'
        }
        language="ts"
        lineNumbers
        wrapToggle
      />
    </div>
  )
}
