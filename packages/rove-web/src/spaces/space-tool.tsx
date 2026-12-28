import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { GlassButton } from "@sma1lboy/rove-ui/phone.tsx"
import { useNarrow } from "../shell/layout.ts"

export function SpaceTool({
  icon,
  label,
  text,
  onClick,
}: { icon: IconName; label: string; text?: string; onClick: () => void }) {
  if (useNarrow())
    return (
      <GlassButton label={label} onClick={onClick}>
        <Icon name={icon} size="lg" />
      </GlassButton>
    )
  if (text)
    return (
      <Button title={label} onClick={onClick}>
        <Icon name={icon} />
        {text}
      </Button>
    )
  return (
    <Button variant="icon" title={label} aria-label={label} onClick={onClick}>
      <Icon name={icon} />
    </Button>
  )
}
