import { Progress } from "@sma1lboy/rove-ui/display/progress.tsx"

export default function ProgressWaitingDemo() {
  return (
    <div className="w-full max-w-xs">
      <Progress label="Starting the engine" caption hint="No estimate yet" />
    </div>
  )
}
