import { Progress } from "@sma1lboy/rove-ui/display/progress.tsx"

export default function ProgressDemo() {
  return (
    <div className="w-full max-w-xs">
      <Progress label="Cloning sma1lboy/rove" value={64} caption />
    </div>
  )
}
