import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { GlassButton } from "@sma1lboy/rove-ui/phone.tsx"
import { useNarrow } from "../shell/layout.ts"
import { type MenuItem, menu, openMenu } from "../ui.ts"

export function SpaceMore({ label, items }: { label: string; items: () => readonly MenuItem[] }) {
  if (useNarrow())
    return (
      <GlassButton
        kind="space-more"
        label={label}
        onClick={() => menu.set({ x: 0, y: 0, items: items(), fromKeyboard: true })}
      >
        <Icon name="more" size="lg" />
      </GlassButton>
    )
  return (
    <Button
      variant="icon"
      title={label}
      aria-label={label}
      aria-haspopup="menu"
      data-space-more=""
      onClick={(e) => openMenu(e, items())}
    >
      <Icon name="more" />
    </Button>
  )
}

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
