import { CodeBlock } from "@sma1lboy/rove-ui/ai/code-block.tsx"

const CODE = `export function refundShare(lines: Line[], refund: number): number[] {
  // every line but the last rounds down
  const parts = lines.map((line) => Math.floor(refund * line.share))
  parts[parts.length - 1] += refund - parts.reduce((a, b) => a + b, 0)
  return parts
}`

export default function CodeBlockDemo() {
  return (
    <div className="w-full max-w-xl">
      <CodeBlock code={CODE} language="ts" filename="src/billing/refund.ts" lineNumbers />
    </div>
  )
}
