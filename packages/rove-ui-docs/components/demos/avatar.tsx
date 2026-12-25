import { Avatar } from "@sma1lboy/rove-ui/display/avatar.tsx"

export default function AvatarDemo() {
  return (
    <ul className="m-0 flex w-full max-w-xs list-none flex-col gap-0.5 p-0">
      <li className="flex items-center gap-2.5 rounded-item bg-accent px-2.5 py-2">
        <Avatar name="Ada Lovelace" tone="primary" status="online" />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">Ada Lovelace</span>
          <span className="truncate text-meta text-muted-foreground">Reviewing the login redirect</span>
        </span>
      </li>
      <li className="flex items-center gap-2.5 rounded-item px-2.5 py-2">
        <Avatar name="林晨" tone="info" status="away" />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">林晨</span>
          <span className="truncate text-meta text-muted-foreground">Back in an hour</span>
        </span>
      </li>
      <li className="flex items-center gap-2.5 rounded-item px-2.5 py-2">
        <Avatar name="Rove" src="/icon.svg" square />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">Rove</span>
          <span className="truncate text-meta text-muted-foreground">Opened 3 pull requests today</span>
        </span>
      </li>
    </ul>
  )
}
