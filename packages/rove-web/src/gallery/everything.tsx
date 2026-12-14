import { demos } from "@sma1lboy/rove-ui-docs/components/demos/index.ts"
import registry from "@sma1lboy/rove-ui/registry.json"
import { type ReactNode, useState } from "react"
import fixture from "../demo/web-fixture.json"
import { Overlays } from "../overlays.tsx"
import { type Mode, cssVars, paletteFor } from "../prefs-theme.ts"
import type { ThemeEntry } from "../prefs.ts"
import { Segmented } from "../ui/segmented.tsx"
import { SECTIONS } from "./gallery.tsx"
import { StressTiles } from "./stress.tsx"
import { InWall } from "./tile.tsx"

const SITE = "https://ui.rove.run/components/"
const KINDS: readonly (readonly [string, readonly string[]])[] = [
  [
    "Controls",
    ["button", "segmented", "tabs", "switch", "select", "text-field", "number-field", "toolbar-search", "keycap"],
  ],
  [
    "Rows and lists",
    [
      "settings-rows",
      "check-row",
      "nav-row",
      "option-list",
      "facts",
      "card-head",
      "section",
      "legend",
      "task-box",
      "count-badge",
      "chip",
      "resize-grip",
      "pair-digits",
    ],
  ],
  [
    "Menus, dialogs, sheets",
    ["menu", "menu-sheet", "popover", "dialog", "sheet", "confirm-inline", "toaster", "tooltip", "error-line"],
  ],
  ["Chat", ["chat-row", "chat-composer", "attach"]],
  ["Phone", ["phone", "swipe-row"]],
  ["Status, marks, motion", ["agent-status", "status-dots", "dots", "icons", "stale", "motion", "celestial"]],
]
const MODES = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
] as const

const items = registry.items.filter((item) => item.type === "registry:ui")
const placed = new Set(KINDS.flatMap(([, names]) => names))
const rest = items.map((item) => item.name).filter((name) => !placed.has(name))
const kinds = rest.length ? [...KINDS, ["More", rest] as const] : KINDS
const words = (path: string) =>
  path
    .replace(/^\d+-/, "")
    .replace(/-/g, " ")
    .replace(/^./, (c) => c.toUpperCase())
const examplesOf = (name: string) =>
  Object.keys(demos)
    .filter((path) => path === `./${name}.tsx` || path.startsWith(`./${name}/`))
    .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b))

function paint(mode: Mode): void {
  const themes = fixture["prefs.get"].themes as unknown as readonly ThemeEntry[]
  const palette = paletteFor(themes, "claude", mode)
  if (!palette) return
  const root = document.documentElement
  for (const [name, value] of Object.entries(cssVars(palette, { focusAccent: "primary", colorblind: "off" })))
    root.style.setProperty(name, value)
  root.style.colorScheme = mode
}

function Strip({ children }: { children: ReactNode }) {
  return (
    <h2
      className="m-0 flex h-full w-7 flex-none items-center justify-center rounded-md bg-surface font-mono text-meta font-medium text-muted-foreground"
      style={{ writingMode: "vertical-rl" }}
    >
      {children}
    </h2>
  )
}

function LibraryTiles({ name }: { name: string }) {
  const item = items.find((entry) => entry.name === name)
  const paths = examplesOf(name)
  return (
    <>
      {(paths.length ? paths : [""]).map((path) => {
        const Demo = demos[path]
        const variant = path.split("/")[2]?.replace(".tsx", "")
        return (
          <section
            key={path}
            data-tile={`${name}${variant ? `/${variant}` : ""}`}
            className="flex max-h-full w-96 min-w-0 flex-none flex-col gap-2.5 overflow-y-auto rounded-md border-hairline border-line bg-surface px-3 py-2.5"
          >
            <header className="flex items-baseline justify-between gap-3">
              <a
                href={SITE + name}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-body font-medium text-ink no-underline hover:underline"
              >
                {item?.title ?? name}
              </a>
              <span className="truncate font-mono text-meta text-subtle">{variant ? words(variant) : "basic"}</span>
            </header>
            <div className="flex min-w-0 flex-wrap items-center justify-center gap-4 py-2 text-body text-foreground">
              {Demo ? <Demo /> : <span className="text-meta text-muted-foreground">{item?.description}</span>}
            </div>
          </section>
        )
      })}
    </>
  )
}

export function Everything() {
  const [mode, setMode] = useState<Mode>("dark")
  return (
    <InWall value>
      <main className="flex h-dvh flex-col flex-wrap content-start gap-2.5 overflow-x-auto overflow-y-hidden bg-paper p-4 [&_[data-sonner-toaster]]:hidden font-sans text-body text-ink">
        <section className="flex w-72 flex-none flex-col gap-2.5 rounded-md border-hairline border-line bg-surface px-3 py-2.5">
          <h1 className="m-0 font-mono text-display font-bold text-primary">rove</h1>
          <p className="m-0 text-muted-foreground">
            Every component on one wall. First the {items.length} pieces of Rove UI, one tile for each variant and state
            ({Object.keys(demos).length} tiles), then what rove-web keeps for itself. The first column of tiles is for
            piling things up: several toasts, a dialog with menus inside, long text, loading and failure. Scroll
            sideways.
          </p>
          <Segmented
            label="Theme"
            value={mode}
            picks={MODES}
            onPick={(next) => {
              paint(next)
              setMode(next)
            }}
          />
        </section>
        <Kind title="Stacked and edge cases">
          <StressTiles />
        </Kind>
        {kinds.map(([title, names]) => (
          <Kind key={title} title={`Rove UI · ${title}`}>
            {names.map((name) => (
              <LibraryTiles key={name} name={name} />
            ))}
          </Kind>
        ))}
        {SECTIONS.map(([title, tiles]) => (
          <Kind key={title} title={`rove-web · ${title}`}>
            {tiles}
          </Kind>
        ))}
      </main>
      <Overlays />
    </InWall>
  )
}

function Kind({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <Strip>{title}</Strip>
      {children}
    </>
  )
}
