import { ConfirmInline } from "@sma1lboy/rove-ui/confirm-inline.tsx"

export default function ConfirmInlineDemo() {
  return (
    <div className="w-full max-w-sm">
      <ConfirmInline
        title="Delete this worktree?"
        body="The branch stays. Uncommitted changes are lost."
        action="Delete"
        onCancel={() => {}}
        onConfirm={() => {}}
      />
    </div>
  )
}
