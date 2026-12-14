import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"

export default function CardHeadDemo() {
  return (
    <div className="w-full max-w-md rounded-md border border-border bg-card p-3">
      <CardHead name="GitHub" note="Clone, push and open pull requests from any session." />
    </div>
  )
}
