import { Markdown } from "@sma1lboy/rove-ui/ai/markdown.tsx"

const TEXT = `#### 长中文和长路径

退款金额按比例拆到每一行以后少的那一分钱补在最后一行，不然三行各 33.33 加起来只有 99.99，对账的时候会多出一条一分钱的差额记录。

The file is \`packages/billing/src/refunds/partial/refund-share-with-remainder-on-the-largest-line.test.ts\` and the log is at https://example.com/logs/2026/12/24/billing/refunds/partial/run-000184?tab=output&line=4096

- A nested list
  - with a second level
    1. and a numbered third
    2. that keeps its numbers`

export default function MarkdownLongWords() {
  return (
    <div className="w-full max-w-sm">
      <Markdown>{TEXT}</Markdown>
    </div>
  )
}
