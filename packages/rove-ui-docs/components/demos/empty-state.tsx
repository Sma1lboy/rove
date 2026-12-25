import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { EmptyState } from "@sma1lboy/rove-ui/display/empty-state.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function EmptyStateDemo() {
  return (
    <EmptyState
      icon={<Icon name="inbox" />}
      title="Nothing needs you"
      actions={
        <>
          <Button tone="primary">New session</Button>
          <Button>See finished ones</Button>
        </>
      }
    >
      Sessions that ask a question or finish their work show up here.
    </EmptyState>
  )
}
