import { IconChevronLeft, IconInbox, IconPlus, IconX } from "@tabler/icons-react"
import type { MouseEventHandler, ReactNode } from "react"
import { t } from "../i18n/index.ts"
import { useNarrow } from "../layout.ts"
import { GLASS_HOVER, PRESS, SQUARE, SQUARE_BAR, glass } from "./glass.ts"
import { Mark } from "./glyph.tsx"
import { DIALOG_CLOSE } from "./overlay.ts"

export function GlassButton(props: {
  size: "nav" | "labeled"
  label: string
  onPointerDown?: () => void
  onClick: MouseEventHandler<HTMLButtonElement>
  kind?: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={`pointer-events-auto relative grid flex-none cursor-pointer place-items-center ${props.size === "labeled" ? "h-11 max-w-[40%] grid-cols-1 px-2" : "size-11"} ${SQUARE} ${glass()} ${GLASS_HOVER} text-ink ${PRESS}`}
      data-nav={props.kind}
      aria-label={props.label}
      title={props.label}
      onPointerDown={props.onPointerDown}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
}

const SEGMENT = `pointer-events-auto relative grid h-full w-13 flex-none cursor-pointer place-items-center text-ink first:rounded-l-[13px] last:rounded-r-[13px] ${GLASS_HOVER} ${PRESS}`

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

const ICONS = { back: IconChevronLeft, close: IconX } as const

export function NavButton(props: { kind: keyof typeof ICONS; label: string; onClick: () => void }) {
  const KindIcon = ICONS[props.kind]
  return (
    <GlassButton size="nav" kind={props.kind} label={props.label} onClick={props.onClick}>
      <KindIcon className="size-5.5" aria-hidden="true" />
    </GlassButton>
  )
}

export function CountBadge({ count }: { count: number }) {
  return (
    <span
      key={count}
      className="absolute -top-1 -right-1.5 z-1 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-accent px-1.5 font-sans text-[12px] leading-none font-semibold text-paper normal-nums motion-safe:animate-pop"
    >
      {count > 99 ? "99+" : count}
    </span>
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
  return (
    <button type="button" className={DIALOG_CLOSE} aria-label={label} title={label} onClick={onClick}>
      <Mark is="close" />
    </button>
  )
}
