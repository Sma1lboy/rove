import { TokenUsage } from "@sma1lboy/rove-ui/ai/token-usage.tsx"

const PARTS = [
  { label: "Files read", tokens: 46_200 },
  { label: "Conversation", tokens: 29_400 },
  { label: "Tools", tokens: 8_600 },
]

export default function TokenUsageDemo() {
  return (
    <div className="w-full max-w-md">
      <TokenUsage used={84_200} limit={200_000} parts={PARTS} cost="$1.84" />
    </div>
  )
}
