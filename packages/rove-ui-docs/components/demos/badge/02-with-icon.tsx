import { Badge } from "@sma1lboy/rove-ui/display/badge.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function BadgeIconDemo() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <Badge tone="primary" icon={<Icon name="git-branch" />}>
        perf/cold-start
      </Badge>
      <Badge tone="success" icon={<Icon name="git-merge" />} size="sm">
        Merged
      </Badge>
      <Badge tone="danger" solid icon={<Icon name="flame" />}>
        Failing
      </Badge>
    </div>
  )
}
