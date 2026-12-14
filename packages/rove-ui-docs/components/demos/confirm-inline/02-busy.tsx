import { ConfirmInline } from "@sma1lboy/rove-ui/confirm-inline.tsx"

export default function ConfirmInlineBusy() {
  return (
    <div className="w-full max-w-sm">
      <ConfirmInline
        title="Delete this worktree?"
        body="Removing the folder from disk."
        action="Deleting"
        busy
        onCancel={() => {}}
        onConfirm={() => {}}
      />
    </div>
  )
}
