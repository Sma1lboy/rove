import { Timeline, TimelineItem } from "@sma1lboy/rove-ui/display/timeline.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function TimelineDemo() {
  return (
    <div className="w-full max-w-sm">
      <Timeline label="What this session did">
        <TimelineItem tone="success" live title="Running the tests" time="now">
          184 of 240 passed so far.
        </TimelineItem>
        <TimelineItem
          tone="primary"
          icon={<Icon name="git-pull-request" />}
          title="Opened pull request #4127"
          time="2m"
        >
          Faster cold start: read the theme before the first paint.
        </TimelineItem>
        <TimelineItem icon={<Icon name="file-diff" />} title="Changed 3 files" time="6m" />
        <TimelineItem title="Started from main" time="14m" />
      </Timeline>
    </div>
  )
}
