import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"

export default function StatusDotsDemo() {
  return (
    <ul className="m-0 flex w-full max-w-xs list-none flex-col gap-0.5 rounded-panel border-hairline border-border/60 bg-panel p-edge-2 font-medium">
      <li className="flex min-h-9 items-center gap-3 rounded-item bg-selected px-3">
        <StatusDots look="working" since={Date.now()} />
        Fix the login redirect
      </li>
      <li className="flex min-h-9 items-center gap-3 rounded-item px-3">
        <StatusDots look="waiting" since={Date.now()} />
        Rounding in refunds
      </li>
      <li className="flex min-h-9 items-center gap-3 rounded-item px-3">
        <StatusDots look="done" since={Date.now()} />
        Search box in the session list
      </li>
    </ul>
  )
}
