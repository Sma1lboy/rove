import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"

export default function ErrorLineDemo() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-1.5 rounded-panel border-hairline border-border/60 bg-panel p-4">
      <span className="font-medium">Push the branch</span>
      <ErrorLine>Could not reach the daemon. Is it running?</ErrorLine>
      <Button className="mt-1.5 self-end">Try again</Button>
    </div>
  )
}
