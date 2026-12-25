import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { ComponentProps } from "react"
import { type MenuItem, openMenu } from "../../ui.ts"

export function MoreButton({
  label,
  items,
  ...rest
}: { label: string; items: readonly MenuItem[] } & Omit<ComponentProps<"button">, "onClick" | "title" | "children">) {
  if (items.length === 0) return null
  return (
    <Button
      variant="icon"
      title={label}
      aria-label={label}
      aria-haspopup="menu"
      onClick={(e) => openMenu(e, items)}
      {...rest}
    >
      <Icon name="more" />
    </Button>
  )
}
