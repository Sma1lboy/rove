import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"

export default function ErrorLineDemo() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-2 rounded-md border border-border bg-card p-3">
      <span className="font-medium">Push the branch</span>
      <ErrorLine>Could not reach the daemon. Is it running?</ErrorLine>
      <Button className="self-end">Try again</Button>
    </div>
  )
}
