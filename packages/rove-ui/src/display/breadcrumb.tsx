import { Fragment, type ReactNode, useState } from "react"
import { Chevron } from "../chevron"
import { cn } from "../cn"
import { Mark } from "../glyph"
import { Menu, type MenuState } from "../menu"
import { usePhoneWide } from "../phone-wide"

export interface Crumb {
  readonly label: string
  readonly href?: string
  readonly onSelect?: () => void
  readonly icon?: ReactNode
}

const LINK =
  "inline-flex min-h-6 max-w-[24ch] min-w-0 cursor-pointer items-center gap-1 rounded-item px-2 text-muted-foreground no-underline transition-[color,background-color] duration-120 ease-out hover:bg-accent hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring motion-reduce:transition-none touch:min-h-10 [&>svg]:flex-none"

const SHORT = 10
const isShort = (label: string): boolean =>
  [...label].reduce((width, char) => width + ((char.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1), 0) <= SHORT
const give = (crumb: Crumb): string => (isShort(crumb.label) ? "flex-none" : "min-w-16 shrink-[2]")

const go = (crumb: Crumb) => () => {
  if (crumb.onSelect) crumb.onSelect()
  else if (crumb.href) window.location.assign(crumb.href)
}

function Link({ crumb }: { crumb: Crumb }) {
  const inside = (
    <>
      {crumb.icon}
      <span className="min-w-0 truncate" data-tip={crumb.label} data-tip-cut="">
        {crumb.label}
      </span>
    </>
  )
  return crumb.href ? (
    <a href={crumb.href} className={LINK} onClick={crumb.onSelect}>
      {inside}
    </a>
  ) : (
    <button type="button" className={LINK} onClick={crumb.onSelect}>
      {inside}
    </button>
  )
}

export function Breadcrumb({
  items,
  max = 4,
  label = "Breadcrumb",
  moreLabel = "Show the folders in between",
  className,
}: {
  items: readonly Crumb[]
  max?: number
  label?: string
  moreLabel?: string
  className?: string
}) {
  const [menu, setMenu] = useState<MenuState | null>(null)
  const phone = usePhoneWide()
  const most = phone ? Math.min(max, 3) : max
  const fold = items.length > most && most >= 2
  const tail = fold ? items.slice(items.length - (most - 1)) : items.slice(items.length > 1 ? 1 : 0)
  const hidden = fold ? items.slice(1, items.length - (most - 1)) : []
  const first = items[0]
  const here = items.at(-1)
  return (
    <nav aria-label={label} className={cn("min-w-0 font-sans text-body", className)}>
      <ol className="m-0 flex min-w-0 list-none items-center gap-x-0.5 p-0">
        {first && items.length > 1 && (
          <li className={cn("flex items-center", give(first))}>
            <Link crumb={first} />
          </li>
        )}
        {fold && (
          <li className="flex flex-none items-center gap-0.5">
            <Chevron right className="text-subtle-foreground" />
            <button
              type="button"
              aria-label={moreLabel}
              aria-haspopup="menu"
              aria-expanded={menu !== null}
              className={cn(LINK, "data-menu-open:bg-accent data-menu-open:text-foreground")}
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect()
                setMenu({
                  x: box.left,
                  y: box.bottom + 4,
                  target: e.currentTarget,
                  fromKeyboard: e.detail === 0,
                  items: hidden.map((crumb) => ({ label: crumb.label, run: go(crumb) })),
                })
              }}
            >
              <Mark is="more" />
            </button>
          </li>
        )}
        {tail.map((crumb) => (
          <Fragment key={crumb.label}>
            <li className={cn("flex items-center gap-0.5", crumb === here ? "min-w-0" : give(crumb))}>
              {items.length > 1 && <Chevron right className="text-subtle-foreground" />}
              {crumb === here ? (
                <span
                  aria-current="page"
                  className="inline-flex min-h-6 max-w-[32ch] min-w-0 items-center gap-1 px-2 font-medium text-foreground [&>svg]:flex-none"
                >
                  {crumb.icon}
                  <span className="min-w-0 truncate" data-tip={crumb.label} data-tip-cut="">
                    {crumb.label}
                  </span>
                </span>
              ) : (
                <Link crumb={crumb} />
              )}
            </li>
          </Fragment>
        ))}
      </ol>
      <Menu state={menu} onClose={() => setMenu(null)} />
    </nav>
  )
}
