import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useState } from "react"
import { Chip } from "../ui/controls/chip.tsx"
import { ToolbarSearch } from "../ui/controls/toolbar-search.tsx"
import { type Entry, INVENTORY } from "./inventory.ts"

const WHICH = [
  { value: "all", label: "All" },
  { value: "shown", label: "In the gallery" },
  { value: "missing", label: "Not yet" },
  { value: "shared", label: "Reused 3+" },
]

const keep = (which: string, find: string) => (entry: Entry) =>
  (which === "all" ||
    (which === "shown" && entry.shown) ||
    (which === "missing" && !entry.shown) ||
    (which === "shared" && entry.users >= 3)) &&
  `${entry.name} ${entry.file}`.toLowerCase().includes(find.toLowerCase())

export function IndexList() {
  const [find, setFind] = useState("")
  const [which, setWhich] = useState("all")
  const [open, setOpen] = useState<readonly string[]>([])
  const all = [...INVENTORY.values()].flat()
  return (
    <section data-tile="index" className="flex flex-col gap-2 rounded-panel bg-panel px-4 py-4">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="m-0 font-mono text-body font-medium">Every component in rove-web</h2>
        <span className="font-mono text-meta text-subtle">
          {all.length} components, {all.filter((entry) => entry.shown).length} in the gallery
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <Segmented label="Which components" value={which} picks={WHICH} onPick={setWhich} />
          <ToolbarSearch label="Find a component" value={find} onChange={setFind} />
        </span>
      </header>
      <div className="gap-x-6 sm:columns-2 [content-visibility:auto] [contain-intrinsic-size:auto_4000px]">
        {[...INVENTORY].map(([name, entries]) => {
          const rows = entries.filter(keep(which, find))
          const on = open.includes(name) || (find !== "" && rows.length > 0)
          return (
            <div key={name} className="flex min-w-0 break-inside-avoid flex-col" data-category={name}>
              <Button
                variant="row"
                className="flex w-full items-center gap-2 rounded-item px-2 py-1 text-left hover:bg-hover"
                aria-expanded={on}
                onClick={() => setOpen(on ? open.filter((id) => id !== name) : [...open, name])}
              >
                <Chevron right={!on} />
                <span className="min-w-0 flex-1 truncate text-body">{name}</span>
                <span className="font-mono text-meta text-subtle">
                  {rows.filter((entry) => entry.shown).length}/{rows.length}
                </span>
              </Button>
              <Fold open={on}>
                <ul className="m-0 flex list-none flex-col py-1 pl-5">
                  {rows.map((entry) => (
                    <li
                      key={`${entry.file}:${entry.name}`}
                      className="flex min-w-0 items-baseline gap-2 py-0.5 text-meta"
                    >
                      <span className={`font-mono ${entry.shown ? "text-ink" : "text-muted-foreground"}`}>
                        {entry.name}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-mono text-subtle">{entry.file}</span>
                      {entry.shown && <Chip tone="success">shown</Chip>}
                      {!entry.exported && <Chip tone="muted">local</Chip>}
                      {entry.users > 0 && (
                        <Chip tone={entry.users >= 3 ? "accent" : "muted"}>
                          {entry.users} {entry.users === 1 ? "file" : "files"}
                        </Chip>
                      )}
                    </li>
                  ))}
                </ul>
              </Fold>
            </div>
          )
        })}
      </div>
    </section>
  )
}
