import { Markdown } from "@sma1lboy/rove-ui/ai/markdown.tsx"

const TEXT = `## What went wrong

\`refundShare\` rounds **each line down**, so the parts can add up to less than the refund. See [the rounding note](https://example.com/rounding).

1. Split the refund by each line's share.
2. Round every line but the last.
3. Give the last line what is left.

| Line | Before | After |
| --- | --: | --: |
| Shirt | 33.33 | 33.33 |
| Socks | 33.33 | 33.33 |
| Hat | 33.33 | 33.34 |

- [x] Fix \`refundShare\`
- [ ] Add a test for three equal lines

> A refund never pays back more than was charged.`

export default function MarkdownDemo() {
  return (
    <div className="w-full max-w-xl">
      <Markdown>{TEXT}</Markdown>
    </div>
  )
}
