import { CountBadge } from "@sma1lboy/rove-ui/count-badge.tsx"
import { DialogClose as BaseDialogClose } from "@sma1lboy/rove-ui/dialog.tsx"
import { GlassButton, NavButton } from "@sma1lboy/rove-ui/phone.tsx"
import { IconInbox, IconPlus } from "@tabler/icons-react"
import type { ReactNode } from "react"
import { t } from "../i18n/index.ts"
import { useNarrow } from "../layout.ts"
import { GLASS_HOVER, PRESS, SQUARE_BAR, glass } from "./glass.ts"

const SEGMENT = `pointer-events-auto relative grid h-full w-13 flex-none cursor-pointer place-items-center text-foreground first:rounded-l-[13px] last:rounded-r-[13px] ${GLASS_HOVER} ${PRESS}`

export function BarCapsule(props: {
  settings: { label: string; onClick: () => void; glyph: ReactNode }
  inbox: { label: string; onClick: () => void; count: number }
}) {
  return (
    <div
      className={`pointer-events-auto relative flex h-13 flex-none items-center ${SQUARE_BAR} ${glass()}`}
      data-bar-capsule
    >
      <button
        type="button"
        className={SEGMENT}
        aria-label={props.settings.label}
        title={props.settings.label}
        onClick={props.settings.onClick}
      >
        {props.settings.glyph}
      </button>
      <span
        aria-hidden="true"
        className="h-6 w-(--hairline) flex-none bg-[color-mix(in_srgb,var(--ink)_14%,transparent)]"
      />
      <button
        type="button"
        className={SEGMENT}
        data-nav="inbox"
        aria-label={props.inbox.label}
        title={props.inbox.label}
        onClick={props.inbox.onClick}
      >
        <TrayGlyph />
        {props.inbox.count > 0 && <CountBadge count={props.inbox.count} />}
      </button>
    </div>
  )
}

function TrayGlyph() {
  return <IconInbox className="size-5.5" aria-hidden="true" />
}

export function PlusGlyph() {
  return <IconPlus className="size-5.5" aria-hidden="true" />
}

export function DialogClose({ onClick }: { onClick: () => void }) {
  const narrow = useNarrow()
  const label = t("dialog.close")
  if (narrow) return <NavButton kind="close" label={label} onClick={onClick} />
  return <BaseDialogClose label={label} onClick={onClick} />
}

export { CountBadge, GlassButton, NavButton }
