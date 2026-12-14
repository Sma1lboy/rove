import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"

export default function StatusDotsDemo() {
  return (
    <ul className="m-0 flex w-full max-w-xs list-none flex-col rounded-md border border-border bg-card p-1">
      <li className="flex items-center gap-2 rounded-sm bg-accent px-2 py-1.5">
        <StatusDots look="working" since={Date.now()} />
        Fix the login redirect
      </li>
      <li className="flex items-center gap-2 px-2 py-1.5">
        <StatusDots look="waiting" since={Date.now()} />
        Rounding in refunds
      </li>
      <li className="flex items-center gap-2 px-2 py-1.5">
        <StatusDots look="done" since={Date.now()} />
        Search box in the session list
      </li>
    </ul>
  )
}
