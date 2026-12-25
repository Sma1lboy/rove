import { ContextMenu } from "@sma1lboy/rove-ui/display/context-menu.tsx"

const none = () => {}

export default function ContextMenuDemo() {
  return (
    <ContextMenu
      className="flex w-full max-w-xs items-center justify-between gap-2 rounded-item px-2.5 py-2 hover:bg-accent"
      tabIndex={0}
      items={[
        { label: "Open", key: "↵", run: none },
        { label: "Rename", run: none },
        {
          label: "Move to",
          children: [
            { label: "rove", run: none },
            { label: "codefox", run: none },
          ],
        },
        { label: "Delete", danger: true, section: "danger", run: none },
      ]}
    >
      <span className="min-w-0 truncate font-medium">Refunds round to the cent</span>
      <span className="flex-none text-meta text-subtle-foreground">Right-click, or hold on a phone</span>
    </ContextMenu>
  )
}
