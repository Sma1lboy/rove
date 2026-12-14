import { ConfirmInline } from "@sma1lboy/rove-ui/confirm-inline.tsx"

export default function ConfirmInlineTone() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <ConfirmInline
        title="Merge this branch?"
        body="fix/refund-rounding goes into main."
        action="Merge"
        tone="primary"
        onCancel={() => {}}
        onConfirm={() => {}}
      />
      <ConfirmInline
        title="Discard changes?"
        body="Two edited files go back to their last commit."
        action="Discard"
        tone="dangerQuiet"
        onCancel={() => {}}
        onConfirm={() => {}}
      />
      <ConfirmInline
        title="Delete this worktree?"
        body="The branch stays. Uncommitted changes are lost."
        action="Delete"
        tone="danger"
        onCancel={() => {}}
        onConfirm={() => {}}
      />
    </div>
  )
}
