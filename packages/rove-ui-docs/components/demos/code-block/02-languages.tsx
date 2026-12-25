import { CodeBlock } from "@sma1lboy/rove-ui/ai/code-block.tsx"

const SH = `# run only the billing tests
bun test billing --bail`
const JSON_TEXT = `{
  "name": "refund",
  "amount": 100,
  "lines": ["shirt", "socks", "hat"],
  "partial": true
}`
const PY = `def refund_share(lines, refund):
    parts = [int(refund * line.share) for line in lines]
    parts[-1] += refund - sum(parts)  # the last line takes the rest
    return parts`

export default function CodeBlockLanguages() {
  return (
    <div className="flex w-full max-w-xl flex-col gap-3">
      <CodeBlock code={SH} language="bash" />
      <CodeBlock code={JSON_TEXT} language="json" />
      <CodeBlock code={PY} language="python" />
    </div>
  )
}
