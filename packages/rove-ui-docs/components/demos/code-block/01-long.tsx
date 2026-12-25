import { CodeBlock } from "@sma1lboy/rove-ui/ai/code-block.tsx"

const CODE = Array.from(
  { length: 48 },
  (_, i) => `test("refund ${i + 1} keeps every cent", () => {\n  expect(sum(refundShare(lines, ${1000 + i}))).toBe(${1000 + i})\n})`,
).join("\n\n")

export default function CodeBlockLong() {
  return (
    <div className="w-full max-w-xl">
      <CodeBlock code={CODE} language="ts" filename="test/refund.test.ts" lineNumbers maxLines={8} />
    </div>
  )
}
