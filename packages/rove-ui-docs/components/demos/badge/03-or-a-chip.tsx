import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { Badge } from "@sma1lboy/rove-ui/display/badge.tsx"

export default function BadgeOrChipDemo() {
  return (
    <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-5 gap-y-3 text-meta">
      <dt className="text-subtle-foreground">Chip</dt>
      <dd className="m-0 flex items-center gap-2">
        <Chip>main</Chip>
        <Chip tone="warning">2 behind</Chip>
        <span className="text-muted-foreground">a fact about the row, text only</span>
      </dd>
      <dt className="text-subtle-foreground">Badge</dt>
      <dd className="m-0 flex items-center gap-2">
        <Badge tone="success" live size="sm">
          Running
        </Badge>
        <Badge tone="danger" solid size="sm">
          Failing
        </Badge>
        <span className="text-muted-foreground">a state, with a dot or an icon</span>
      </dd>
    </dl>
  )
}
