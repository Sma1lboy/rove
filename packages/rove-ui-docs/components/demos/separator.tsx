import { Separator } from "@sma1lboy/rove-ui/display/separator.tsx"

export default function SeparatorDemo() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-3">
      <div className="flex items-center gap-3 text-meta text-muted-foreground">
        <span>12 sessions</span>
        <Separator vertical />
        <span>3 running</span>
        <Separator vertical />
        <span>1 needs you</span>
      </div>
      <Separator />
      <p className="m-0 leading-body text-muted-foreground">A line splits rows that share one surface.</p>
    </div>
  )
}
