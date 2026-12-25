"use client"
import icon from "@/app/icon.svg"
import { DocsNav } from "@/components/site/docs-nav"
import { PAGES, pageAt } from "@/components/site/pages"
import { REPO } from "@/lib/links"
import { useDark, useSetMode } from "@/lib/look"
import { Button, buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Sheet } from "@sma1lboy/rove-ui/sheet.tsx"
import { IconBrandGithub, IconMenu2, IconMoon, IconSun } from "@tabler/icons-react"
import { useSearchContext } from "fumadocs-ui/contexts/search"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useLayoutEffect, useRef, useState } from "react"

const PILL = buttonClass({ tone: "raised", size: "xl" })
const ROUND = "aspect-square flex-none p-0!"
const STROKE = "size-4.5 *:stroke-[1.6]"

export function SiteMark() {
  return (
    <Link
      href="/"
      className="flex items-center gap-2.5 rounded-control font-semibold text-title focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-ring"
    >
      <img src={icon.src} alt="" width={28} height={28} className="size-7" />
      Rove UI
      <span className="font-mono font-normal text-meta text-subtle-foreground max-lg:hidden">
        {process.env.NEXT_PUBLIC_ROVE_UI_VERSION}
      </span>
    </Link>
  )
}

function MainNav() {
  const path = usePathname()
  const current = pageAt(path)
  const nav = useRef<HTMLElement>(null)
  const [pill, setPill] = useState<{ left: number; width: number }>()
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new path is what moves the pill
  useLayoutEffect(() => {
    const on = nav.current?.querySelector<HTMLElement>("[aria-current]")
    setPill(on ? { left: on.offsetLeft, width: on.offsetWidth } : undefined)
  }, [path])
  return (
    <nav
      ref={nav}
      aria-label="Main"
      className="relative flex items-center gap-0.5 rounded-control bg-panel p-1 max-md:hidden"
    >
      {pill && (
        <span
          aria-hidden="true"
          style={pill}
          className="absolute inset-y-1 rounded-control bg-foreground transition-[left,width] duration-220 ease-snap motion-reduce:transition-none"
        />
      )}
      {PAGES.map((page) => (
        <Link
          key={page.url}
          href={page.url}
          aria-current={page === current ? "page" : undefined}
          className={`relative flex h-8 items-center rounded-control px-4 font-medium text-body transition-colors duration-120 focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring motion-reduce:transition-none ${page === current ? `text-background ${pill ? "" : "bg-foreground"}` : "text-muted-foreground hover:text-foreground"}`}
        >
          {page.text}
        </Link>
      ))}
    </nav>
  )
}

function SearchPill() {
  const { setOpenSearch, hotKey } = useSearchContext()
  return (
    <Button
      tone="raised"
      size="xl"
      aria-label="Search"
      onClick={() => setOpenSearch(true)}
      className="gap-2 text-muted-foreground! max-lg:aspect-square max-lg:flex-none max-lg:p-0! lg:pr-2! lg:pl-4!"
    >
      <Icon name="search" size="md" />
      <span className="max-lg:hidden">Search</span>
      <kbd className="ml-3 rounded-control bg-control px-2 py-1 font-mono text-meta leading-none max-lg:hidden">
        {hotKey.map((key, i) => (
          <span key={`${i}-${String(key.key)}`}>{key.display}</span>
        ))}
      </kbd>
    </Button>
  )
}

function ModeButton() {
  const dark = useDark()
  const setMode = useSetMode()
  return (
    <Button
      tone="raised"
      size="xl"
      className={ROUND}
      aria-label="Switch between light and dark"
      onClick={() => setMode(dark ? "light" : "dark")}
    >
      <IconSun aria-hidden="true" className={`${STROKE} dark:hidden`} />
      <IconMoon aria-hidden="true" className={`${STROKE} hidden dark:block`} />
    </Button>
  )
}

function PhoneMenu() {
  const [open, setOpen] = useState(false)
  const current = pageAt(usePathname())
  const row =
    "flex min-h-11 items-center gap-3 rounded-item px-3 font-medium text-title text-muted-foreground aria-[current=page]:bg-control aria-[current=page]:text-foreground"
  return (
    <>
      <Button
        tone="raised"
        size="xl"
        className={`${ROUND} md:hidden!`}
        aria-label="Menu"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <IconMenu2 aria-hidden="true" className={STROKE} />
      </Button>
      {open && (
        <Sheet label="Menu" onClose={() => setOpen(false)}>
          {(close) => (
            <nav aria-label="Main" className="flex min-h-0 flex-col gap-6 overflow-y-auto px-3 pt-2 pb-2">
              <div className="flex flex-col gap-0.5">
                {PAGES.map((page) => (
                  <Link
                    key={page.url}
                    href={page.url}
                    onClick={close}
                    aria-current={page === current ? "page" : undefined}
                    className={row}
                  >
                    {page.text}
                  </Link>
                ))}
                <a href="/llms.txt" className={row}>
                  llms.txt
                </a>
                <a href={REPO} className={row}>
                  GitHub
                </a>
              </div>
              <DocsNav roomy onNavigate={close} />
            </nav>
          )}
        </Sheet>
      )}
    </>
  )
}

export function SiteHeader() {
  return (
    <header
      id="nd-subnav"
      className="sticky top-0 z-15 col-span-full w-full before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:-z-10 before:h-20 before:bg-linear-to-b before:from-80% before:from-canvas before:to-transparent [grid-area:header]"
    >
      <div className="mx-auto grid h-16 w-full max-w-360 grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 sm:px-6">
        <div className="flex">
          <SiteMark />
        </div>
        <MainNav />
        <div className="col-start-3 flex items-center justify-end gap-2">
          <SearchPill />
          <ModeButton />
          <a href={REPO} aria-label="Rove UI on GitHub" className={`${PILL} ${ROUND} max-md:hidden!`}>
            <IconBrandGithub aria-hidden="true" className={STROKE} />
          </a>
          <a href="/llms.txt" className={`${PILL} px-4! max-lg:hidden!`}>
            llms.txt
          </a>
          <PhoneMenu />
        </div>
      </div>
    </header>
  )
}
