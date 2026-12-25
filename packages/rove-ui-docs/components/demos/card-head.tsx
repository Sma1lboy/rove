import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"

export default function CardHeadDemo() {
  return (
    <div className="w-full max-w-md rounded-panel border-hairline border-border/60 bg-panel p-edge-5">
      <CardHead name="GitHub" note="Clone, push and open pull requests from any session." />
    </div>
  )
}
