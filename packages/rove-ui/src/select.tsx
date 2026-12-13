import { useRef, useState } from "react"
import { Chevron } from "./chevron"
import { Menu } from "./menu"
import type { MenuState } from "./menu-items"
import { FORM_HEIGHT } from "./recipes"
import { PickSheet } from "./sheet"

const phoneWide = () => matchMedia("(max-width: 559px)").matches

export function Select<T extends string | number>({
  label,
  value,
  picks,
  onPick,
  openMenu,
  narrow = phoneWide,
}: {
  label: string
  value: T
  picks: readonly { readonly value: T; readonly label: string }[]
  onPick: (next: T) => void
  openMenu?: (state: MenuState) => void
  narrow?: () => boolean
}) {
  const wasOpen = useRef(false)
  const [sheet, setSheet] = useState(false)
  const [own, setOwn] = useState<MenuState | null>(null)
  const show = openMenu ?? setOwn
  const open = (button: HTMLButtonElement) => {
    if (narrow()) return setSheet(true)
    const box = button.getBoundingClientRect()
    show({
      x: box.left,
      y: box.bottom + 4,
      right: box.right,
      minWidth: box.width,
      start: Math.max(
        picks.findIndex((pick) => pick.value === value),
        0,
      ),
      target: button,
      items: picks.map((pick) => ({
        label: pick.label,
        checked: pick.value === value,
        run: () => {
          button.focus()
          if (pick.value !== value) onPick(pick.value)
        },
      })),
    })
  }
  return (
    <>
      {!openMenu && <Menu state={own} onClose={() => setOwn(null)} />}
      {sheet && <PickSheet title={label} value={value} picks={picks} onPick={onPick} onClose={() => setSheet(false)} />}
      <button
        type="button"
        aria-label={`${label}: ${picks.find((pick) => pick.value === value)?.label ?? value}`}
        aria-haspopup="menu"
        className={`${FORM_HEIGHT} relative inline-flex max-w-full min-w-0 items-center rounded-sm border-hairline border-border bg-secondary py-1.5 pr-7 pl-2.5 text-left font-sans text-meta text-foreground transition-colors duration-120 motion-reduce:transition-none hover:border-border-strong focus-visible:border-border-strong focus-visible:outline-none data-menu-open:border-border-strong w-narrow:border-0 w-narrow:bg-transparent w-narrow:pr-5 w-narrow:pl-0 w-narrow:text-body w-narrow:text-muted-foreground`}
        onMouseDown={(e) => {
          wasOpen.current = e.currentTarget.hasAttribute("data-menu-open")
        }}
        onClick={(e) => {
          if (!wasOpen.current) open(e.currentTarget)
          wasOpen.current = false
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
          e.preventDefault()
          open(e.currentTarget)
        }}
      >
        <span className="min-w-0 truncate">{picks.find((pick) => pick.value === value)?.label ?? value}</span>
        <Chevron className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-subtle-foreground w-narrow:right-0" />
      </button>
    </>
  )
}
