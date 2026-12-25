import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Alert } from "@sma1lboy/rove-ui/display/alert.tsx"

export default function AlertDemo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      <Alert
        tone="warning"
        title="This branch is 12 commits behind main"
        actions={
          <>
            <Button size="sm" tone="raised">
              Rebase
            </Button>
            <Button size="sm" variant="link">
              See what changed
            </Button>
          </>
        }
      >
        Rebase before you merge, or the checks run against old code.
      </Alert>
    </div>
  )
}
