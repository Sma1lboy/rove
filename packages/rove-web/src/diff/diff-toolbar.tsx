import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { ReactNode } from "react"
import { createPortal } from "react-dom"
import { t } from "../i18n/index.ts"
import { isTouch } from "../keys/key-hints.ts"
import { type MenuItem, menuUnder, openMenu } from "../ui.ts"
import { Chip } from "../ui/controls/chip.tsx"
import { type DiffSearch, DiffSearchField } from "./diff-search.tsx"

export function DiffHead(props: {
  slot: HTMLElement | null
  picker: ReactNode
  also?: ReactNode
  search: DiffSearch
  more: readonly MenuItem[]
  onDone: () => void
}) {
  const { slot, search } = props
  const find = t(isTouch() ? "review.search" : "review.searchHint")
  const row = search.open ? (
    <DiffSearchField search={search} onDone={props.onDone} />
  ) : (
    <>
      {props.picker}
      <span className="flex-1" />
      {props.also}
      <Button variant="icon" title={find} aria-label={t("review.search")} onClick={search.show}>
        <Icon name="search" />
      </Button>
      <Button
        variant="icon"
        title={t("menu.more")}
        aria-label={t("menu.more")}
        aria-haspopup="menu"
        onClick={(e) => openMenu(e, props.more)}
      >
        <Icon name="more" />
      </Button>
    </>
  )
  if (slot) return createPortal(row, slot)
  return <div className="flex min-h-9 flex-none items-center gap-0.5 pb-1 narrow:px-2">{row}</div>
}

export interface DiffFile {
  readonly path: string
  readonly at: number
  readonly added: number
  readonly removed: number
}

const counts = ({ added, removed }: { readonly added: number; readonly removed: number }): string =>
  [added ? `+${added}` : "", removed ? `−${removed}` : ""].filter(Boolean).join(" ")

export function DiffBar(props: { children: ReactNode; actions?: ReactNode; news?: ReactNode }) {
  return (
    <div className="flex-none font-sans text-meta">
      <div
        data-align-controls
        className="flex min-h-9 flex-wrap items-center gap-x-2 pr-1.75 pl-2 pb-1 narrow:min-h-11 narrow:pr-2"
      >
        {props.children}
        {props.actions}
      </div>
      {props.news && <div className="px-2">{props.news}</div>}
    </div>
  )
}

export function DiffSum(props: {
  files: readonly DiffFile[]
  added: number
  removed: number
  onFile: (at: number) => void
}) {
  const { files, added, removed } = props
  if (files.length === 0) return null
  const label = t("files.changedCount", { count: files.length })
  const list = files.map((file) => ({ label: file.path, note: counts(file), run: () => props.onFile(file.at) }))
  return (
    <>
      {files.length > 1 ? (
        <Button
          variant="pill"
          className="min-h-7 text-foreground!"
          aria-haspopup="menu"
          onClick={(e) => menuUnder(e.currentTarget, list)}
        >
          {label}
          <Mark is="down" />
        </Button>
      ) : (
        <span>{label}</span>
      )}
      <span className="flex flex-none gap-1.5 font-mono tabular-nums">
        {added > 0 && <Chip tone="added">+{added}</Chip>}
        {removed > 0 && <Chip tone="removed">−{removed}</Chip>}
      </span>
    </>
  )
}
