import { TokenUsage } from "@sma1lboy/rove-ui/ai/token-usage.tsx"

export default function TokenUsageCompact() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <TokenUsage compact used={84_200} limit={200_000} />
      <TokenUsage compact used={152_000} limit={200_000} />
      <TokenUsage compact used={191_000} limit={200_000} />
    </div>
  )
}
