import { Card } from "@sma1lboy/rove-ui/display/card.tsx"
import { Separator } from "@sma1lboy/rove-ui/display/separator.tsx"
import { Stat } from "@sma1lboy/rove-ui/display/stat.tsx"

export default function StatRowDemo() {
  return (
    <div className="w-full max-w-lg rounded-overlay bg-canvas p-4">
      <Card row className="items-stretch gap-x-5 gap-y-4">
        <Stat className="flex-1 basis-28" label="Sessions" value={42} delta={8} />
        <Separator vertical className="w-narrow:hidden" />
        <Stat className="flex-1 basis-28" label="Median review" value="3.2" unit="h" delta={-18} good="down" />
        <Separator vertical className="w-narrow:hidden" />
        <Stat
          className="flex-1 basis-28"
          label="Failed checks"
          value={7}
          delta={40}
          good="down"
          hint={<span>against the seven days before this week</span>}
          hintTip="against the seven days before this week"
        />
      </Card>
    </div>
  )
}
