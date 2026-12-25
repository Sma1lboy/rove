import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { GlassButton } from "@sma1lboy/rove-ui/phone.tsx"
import { useNarrow } from "../shell/layout.ts"

export function SpaceTool({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  if (useNarrow())
    return (
      <GlassButton label={label} onClick={onClick}>
        <Icon name={icon} size="lg" />
      </GlassButton>
    )
  return (
    <Button variant="icon" title={label} aria-label={label} onClick={onClick}>
      <Icon name={icon} />
    </Button>
  )
}
