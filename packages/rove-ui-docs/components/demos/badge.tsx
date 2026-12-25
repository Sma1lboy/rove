import { Badge } from "@sma1lboy/rove-ui/display/badge.tsx"

export default function BadgeDemo() {
  return (
    <ul className="m-0 flex w-full max-w-xs list-none flex-col gap-0.5 p-0">
      <li className="flex items-center gap-2 rounded-item bg-accent px-2.5 py-2">
        <span className="min-w-0 flex-1 truncate">Fix the login redirect</span>
        <Badge tone="success" live>
          Running
        </Badge>
      </li>
      <li className="flex items-center gap-2 rounded-item px-2.5 py-2">
        <span className="min-w-0 flex-1 truncate">Rounding in refunds</span>
        <Badge tone="warning" dot>
          Needs you
        </Badge>
      </li>
      <li className="flex items-center gap-2 rounded-item px-2.5 py-2">
        <span className="min-w-0 flex-1 truncate">Faster cold start</span>
        <Badge dot>Idle</Badge>
      </li>
    </ul>
  )
}
