import { Timeline, TimelineItem } from "@sma1lboy/rove-ui/display/timeline.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function TimelineToneDemo() {
  return (
    <div className="w-full max-w-sm">
      <Timeline label="Deploy">
        <TimelineItem tone="danger" icon={<Icon name="flame" />} title="Deploy failed" time="09:42">
          The health check timed out after 30 seconds.
        </TimelineItem>
        <TimelineItem tone="warning" icon={<Icon name="alert-triangle" />} title="Slow start" time="09:41" />
        <TimelineItem tone="success" icon={<Icon name="check" />} title="Build finished" time="09:38" />
        <TimelineItem tone="primary" icon={<Icon name="rocket" />} title="Deploy started" time="09:36" />
      </Timeline>
    </div>
  )
}
