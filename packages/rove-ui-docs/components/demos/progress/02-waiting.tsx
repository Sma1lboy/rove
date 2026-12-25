import { Progress, ProgressRing } from "@sma1lboy/rove-ui/display/progress.tsx"

export default function ProgressWaitingDemo() {
  return (
    <div className="flex w-full max-w-xs items-center gap-4">
      <Progress label="Starting the engine" caption hint="No estimate yet" />
      <ProgressRing label="Starting the engine" size={28} stroke={3} />
    </div>
  )
}
