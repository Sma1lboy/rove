import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function IconsNarrow() {
  return (
    <span className="inline-flex items-center gap-3 text-meta text-muted-foreground">
      <Icon name="copy" size="sm" narrow="lg" />
      <Icon name="search" size="sm" narrow="lg" />
      <Icon name="terminal" size="sm" narrow="lg" />
      <span>14px on a wide window, 22px at 559px or less</span>
    </span>
  )
}
