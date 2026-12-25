import { demos } from "@sma1lboy/rove-ui-docs/components/demos/index.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import registry from "@sma1lboy/rove-ui/registry.json"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { type ReactNode, useEffect, useRef, useState } from "react"
import fixture from "../demo/web-fixture.json"
import { type Mode, cssVars, paletteFor, showScheme } from "../settings/prefs-theme.ts"
import type { ThemeEntry } from "../settings/prefs.ts"
import { Overlays } from "../shell/overlays.tsx"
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
const NOTES: Record<string, string> = {
  "Try things on top of each other":
    "Press the buttons: fire several toasts, open a dialog and then a menu inside it, open a sheet from a sheet, and see long text, loading and failure.",
  "Lists and rows": "The rows the sidebar, the pickers and the settings pages are made of, as the app draws them.",
  "Dialogs, menus and sheets": "What opens over the page in the app. Each button opens the real thing.",
  Composer: "The box you type to an agent in, and the pieces around it.",
  "Phone pieces": "What the narrow layout is built from. They are drawn at phone size here.",
  "Chat, transcript and cards": "How a conversation with an agent is drawn: messages, tool calls, questions, cards.",
  Bots: "The bot pages and the parts only they use.",
  "Pages, panels and settings on demo data": "Whole pages and panels from the app, running on made-up data.",
  "Marks and status": "The small marks that say what a session or an engine is doing.",
  "States and motion": "Loading, stale and empty states, and how things move when they change.",
}
const MODES = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
] as const

const examplesOf = (name: string) =>
  Object.keys(demos)
    .filter((path) => path === `./${name}.tsx` || path.startsWith(`./${name}/`))
    .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b))
const items = registry.items.filter((item) => item.type === "registry:ui" && examplesOf(item.name).length)
const placed = new Set(KINDS.flatMap(([, names]) => names))
const rest = items.map((item) => item.name).filter((name) => !placed.has(name))
const kinds = rest.length ? [...KINDS, ["More", rest] as const] : KINDS
const words = (path: string) =>
  path
    .replace(/^\d+-/, "")
    .replace(/-/g, " ")
    .replace(/^./, (c) => c.toUpperCase())
function paint(mode: Mode): void {
  const themes = fixture["prefs.get"].themes as unknown as readonly ThemeEntry[]
  const palette = paletteFor(themes, "claude", mode)
  if (!palette) return
  const root = document.documentElement
  for (const [name, value] of Object.entries(cssVars(palette, { focusAccent: "primary", colorblind: "off" })))
    root.style.setProperty(name, value)
  showScheme(root, mode)
}

function Kind({ title, children, columns }: { title: string; children: ReactNode; columns?: boolean }) {
  return (
    <section className="flex flex-none flex-col gap-2.5">
      <h2 className="m-0 mt-4 font-mono text-title font-medium text-ink">{title}</h2>
      {NOTES[title.replace("rove-web · ", "")] && (
        <p className="m-0 max-w-150 text-muted-foreground">{NOTES[title.replace("rove-web · ", "")]}</p>
      )}
      <div className={columns ? "columns-sm gap-2.5" : "flex flex-wrap items-start gap-2.5"}>{children}</div>
    </section>
  )
}

function LibraryCard({ name }: { name: string }) {
  const item = items.find((entry) => entry.name === name)
  const paths = examplesOf(name)
  const [path, setPath] = useState(paths[0] ?? "")
  const Demo = demos[path]
  const label = (each: string) => words(each.split("/")[2]?.replace(".tsx", "") ?? "basic")
  return (
    <section
      data-tile={name}
      className="mb-2.5 flex min-w-0 break-inside-avoid flex-col gap-2.5 rounded-md border-hairline border-line bg-surface px-3 py-2.5"
    >
      <a
        href={SITE + name}
        target="_blank"
        rel="noreferrer"
        className="font-mono text-body font-medium text-ink no-underline hover:underline"
      >
        {item?.title ?? name}
      </a>
      <p className="m-0 text-body text-muted-foreground">{item?.description}</p>
      {Demo && (
        <div className="flex min-w-0 flex-wrap items-center justify-center-safe gap-4 overflow-x-auto rounded-sm bg-paper p-4 text-body text-foreground">
          <Demo key={path} />
        </div>
      )}
      {paths.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {paths.map((each) => (
            <Button
              key={each}
              size="sm"
              tone={each === path ? "primary" : undefined}
              aria-pressed={each === path}
              onClick={() => setPath(each)}
            >
              {label(each)}
            </Button>
          ))}
        </div>
      )}
    </section>
  )
}

export function Everything() {
  const [mode, setMode] = useState<Mode>("dark")
  const top = useRef<HTMLElement>(null)
  useEffect(() => top.current?.scrollTo(0, 0), [])
  return (
    <InWall value>
      <main ref={top} className="h-dvh overflow-x-hidden overflow-y-auto bg-paper font-sans text-body text-ink">
        <div data-wall className="flex flex-col gap-2.5 overflow-x-clip p-4">
          <header className="flex flex-wrap items-center gap-4">
            <h1 className="m-0 font-mono text-display font-bold text-primary">rove</h1>
            <p className="m-0 max-w-150 flex-1 text-muted-foreground">
              Every component on one page. First five boxes for piling things up, then the {items.length} pieces of Rove
              UI: one box each, with a line on what it is and buttons under it to switch between its variants. Then what
              rove-web keeps for itself.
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
          </header>
          <Kind title="Try things on top of each other">
            <StressTiles />
          </Kind>
          {kinds.map(([title, names]) => (
            <Kind key={title} title={`Rove UI · ${title}`} columns>
              {names.map((name) => (
                <LibraryCard key={name} name={name} />
              ))}
            </Kind>
          ))}
          {SECTIONS.filter(([title]) => title !== "Controls").map(([title, tiles]) => (
            <Kind key={title} title={`rove-web · ${title}`}>
              {tiles}
            </Kind>
          ))}
        </div>
      </main>
      <Overlays />
    </InWall>
  )
}
