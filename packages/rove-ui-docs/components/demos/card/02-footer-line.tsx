import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Card, CardFooter, CardTitle } from "@sma1lboy/rove-ui/display/card.tsx"

export default function CardFooterLineDemo() {
  return (
    <div className="w-full max-w-sm rounded-overlay bg-canvas p-4">
      <Card>
        <CardTitle title="Delete this workspace" note="Its sessions and worktrees go with it. Branches stay." />
        <CardFooter line>
          <span>12 sessions</span>
          <Button size="sm" tone="dangerQuiet">
            Delete
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}
