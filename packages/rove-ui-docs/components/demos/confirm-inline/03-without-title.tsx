import { ConfirmInline } from "@sma1lboy/rove-ui/confirm-inline.tsx"

export default function ConfirmInlineWithoutTitle() {
  return (
    <div className="w-full max-w-sm">
      <ConfirmInline
        body="Stop the running session and discard its queue?"
        action="Stop session"
        onCancel={() => {}}
        onConfirm={() => {}}
      />
    </div>
  )
}
