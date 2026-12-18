import { CountBadge } from "@sma1lboy/rove-ui/count-badge.tsx"
import { DialogClose as BaseDialogClose } from "@sma1lboy/rove-ui/dialog.tsx"
import { GlassButton, NavButton } from "@sma1lboy/rove-ui/phone.tsx"
import { t } from "../i18n/index.ts"
import { useNarrow } from "../shell/layout.ts"
import { Icon } from "./icon.tsx"

export function PlusGlyph() {
  return <Icon name="add" size="lg" />
}

export function DialogClose({ onClick }: { onClick: () => void }) {
  const narrow = useNarrow()
  const label = t("dialog.close")
  if (narrow) return <NavButton kind="close" label={label} onClick={onClick} />
  return <BaseDialogClose label={label} onClick={onClick} />
}

export { CountBadge, GlassButton, NavButton }
