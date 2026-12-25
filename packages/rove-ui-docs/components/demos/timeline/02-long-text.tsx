import { Timeline, TimelineItem } from "@sma1lboy/rove-ui/display/timeline.tsx"

export default function TimelineLongDemo() {
  return (
    <div className="w-full max-w-64">
      <Timeline label="History">
        <TimelineItem tone="primary" title="把冷启动时间从一点八秒降到四百毫秒以内" time="昨天 18:20">
          packages/rove-web/src/boot/read-theme-before-first-paint.ts
        </TimelineItem>
        <TimelineItem title="Renamed the branch to perf/cold-start-theme-before-paint" time="Mon" />
      </Timeline>
    </div>
  )
}
