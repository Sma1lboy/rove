import { type Ref, useState } from "react"
import { CAP_CENTRED } from "./button"
import { Chevron } from "./chevron"
import { useHeld } from "./forms/held"
import { Menu } from "./menu"
import type { MenuState } from "./menu-items"
import { isPhoneWide } from "./phone-wide"
import { CONTROL_FILL, EASE_COLORS, FORM_HEIGHT } from "./recipes"
import { PickSheet } from "./sheet"

const PLAIN_WHEN_NARROW =
  "w-narrow:border-0 w-narrow:bg-transparent w-narrow:pr-5 w-narrow:pl-0 w-narrow:text-body w-narrow:text-muted-foreground w-narrow:hover:bg-transparent w-narrow:data-menu-open:bg-transparent"

export function Select<T extends string | number>({
  label,
  value,
  picks,
  onPick,
  buttonRef,
  openMenu,
  narrow = isPhoneWide,
  filled,
}: {
  label: string
  value: T
  picks: readonly { readonly value: T; readonly label: string }[]
  onPick: (next: T) => unknown
  buttonRef?: Ref<HTMLButtonElement>
  openMenu?: (state: MenuState) => void
  narrow?: () => boolean
  filled?: boolean
}) {
  const [sheet, setSheet] = useState(false)
  const [own, setOwn] = useState<MenuState | null>(null)
  const show = openMenu ?? setOwn
  const [current, pick] = useHeld(value, onPick)
  const shown = picks.find((choice) => choice.value === current)?.label ?? current
  const open = (button: HTMLButtonElement) => {
    if (narrow()) return setSheet(true)
    const box = button.getBoundingClientRect()
    show({
      x: box.left,
      y: box.bottom + 4,
      right: box.right,
      minWidth: box.width,
      start: Math.max(
        picks.findIndex((choice) => choice.value === current),
        0,
      ),
      target: button,
      items: picks.map((choice) => ({
        label: choice.label,
        checked: choice.value === current,
        run: () => {
          button.focus()
          if (choice.value !== current) pick(choice.value)
        },
      })),
    })
  }
  return (
    <>
      {!openMenu && <Menu state={own} onClose={() => setOwn(null)} />}
      {sheet && <PickSheet title={label} value={current} picks={picks} onPick={pick} onClose={() => setSheet(false)} />}
      <button
        ref={buttonRef}
        type="button"
        aria-label={`${label}: ${shown}`}
        aria-haspopup="menu"
        data-field-frame=""
        data-plain-select={filled ? undefined : ""}
        className={`${FORM_HEIGHT} ${CONTROL_FILL} ${EASE_COLORS} relative inline-flex max-w-full min-w-0 cursor-pointer items-center rounded-control py-1 pr-8 pl-3 text-left font-sans text-meta text-foreground focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring data-menu-open:bg-selected ${filled ? "" : PLAIN_WHEN_NARROW}`}
        onClick={(e) => open(e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
          e.preventDefault()
          open(e.currentTarget)
        }}
      >
        <span className={`-my-1 min-w-0 truncate py-1 ${CAP_CENTRED}`} data-tip={String(shown)} data-tip-cut="">
          {shown}
        </span>
        <Chevron
          className={`pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-subtle-foreground ${filled ? "" : "w-narrow:right-0"}`}
        />
      </button>
    </>
  )
}
