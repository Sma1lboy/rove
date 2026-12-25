import { Progress } from "@sma1lboy/rove-ui/display/progress.tsx"

export default function ProgressSizesDemo() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-4">
      <Progress label="Disk used" value={35} size="sm" tone="ink" />
      <Progress label="Disk used" value={62} tone="warning" />
      <Progress label="Disk used" value={91} size="lg" tone="danger" />
    </div>
  )
}
