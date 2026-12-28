import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { MenuBackRow } from "@sma1lboy/rove-ui/option-list.tsx"
import {
  CHECK,
  CHECK_AFTER,
  CLIP_HEAD,
  DIM,
  EMPTY_NOTE,
  HINT,
  MENU_INPUT,
  NAME,
  ROWS,
  RULE,
  rowClass,
} from "@sma1lboy/rove-ui/popover-recipes.ts"
import { Fragment, useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { useHeldEnter } from "../keys/held-enter.ts"
import type { AppModel } from "../model.ts"
import { composing } from "../terminal/composer/ime.ts"
import { WIDE_MENU } from "../ui/chat/composer.ts"
import type { FolderListing as Listing } from "./new-session-typed-path.ts"
import { splitRepoRow, stripTrailingSlash } from "./new-task-paths.ts"

const UP = "\0up"
const USE = "\0use"
const USE_TYPED = "\0use-typed"
const BACK = "\0back"
const INTO =
  "absolute inset-y-0 right-0 grid w-9 place-items-center rounded-item text-muted-foreground touch:w-12 w-narrow:w-12"
const BEFORE_INTO = "pr-9 touch:pr-12 w-narrow:pr-12"

function isPasted(text: string): boolean {
  return /^(?:[~/'"]|file:|[A-Za-z]:[\\/]|\\\\)/i.test(text.trim())
}

function parentOf(base: string): string {
  const { dir } = splitRepoRow(stripTrailingSlash(base))
  return dir || base
}

function withAdd(e: { readonly shiftKey: boolean; readonly metaKey: boolean; readonly ctrlKey: boolean }): boolean {
  return e.shiftKey || e.metaKey || e.ctrlKey
}

export function FolderBrowser(props: {
  model: AppModel
  start: string
  picked?: readonly string[]
  onUse: (path: string, add: boolean) => void
  onBack: () => void
}) {
  const [dir, setDir] = useState(props.start)
  const [text, setText] = useState("")
  const [cursor, setCursor] = useState(0)
  const [list, setList] = useState<Listing | null>(null)
  const [listed, setListed] = useState<string | null>(null)
  const pasted = isPasted(text)
  const asked = pasted ? text.trim() : dir + text
  useEffect(() => {
    let stale = false
    props.model.client
      .request<Listing>("fs.subdirs", { path: asked })
      .then((res) => {
        if (stale) return
        setList(res)
        setListed(asked)
        if (!text && res.base && res.base !== dir) setDir(res.base)
      })
      .catch(() => {
        if (stale) return
        setList(null)
        setListed(asked)
      })
    return () => {
      stale = true
    }
  }, [props.model, dir, text, asked])
  const active = useRef<HTMLButtonElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-scroll when the cursor or the list moves
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest" })
  }, [cursor, list])

  const base = list?.base || dir
  const here = stripTrailingSlash(base)
  const typed = pasted && list?.dir ? list.dir : null
  const rows: { key: string; text: string; dim?: string }[] = [
    ...(typed ? [{ key: USE_TYPED, text: t("newSession.folderUse", { name: typed }) }] : []),
    ...(!text && parentOf(base) !== base ? [{ key: UP, text: "..", dim: t("newSession.folderParent") }] : []),
    ...(list?.names ?? []).map((name) => ({
      key: name,
      text: `${name}/`,
      dim: list?.git.includes(name) ? t("newSession.folderGit") : undefined,
    })),
    ...(typed ? [] : [{ key: USE, text: t("newSession.folderUse", { name: splitRepoRow(here).base || here }) }]),
    { key: BACK, text: t("newSession.folderBack") },
  ]
  const actions = rows.findIndex((row) => row.key === USE || row.key === BACK)
  const at = Math.min(cursor, rows.length - 1)
  const empty = list !== null && list.names.length === 0 && !typed

  const picked = props.picked ?? []
  const rowPath = (key: string): string | null => {
    if (key === USE_TYPED) return typed
    if (key === USE) return here
    if (key === UP || key === BACK) return null
    return base + key
  }
  const go = (next: string) => {
    setDir(next)
    setText("")
    setCursor(0)
  }
  const open = (key: string, add: boolean) => {
    if (key === UP) return go(parentOf(base))
    if (key === USE || key === USE_TYPED || key === BACK) return pick(key, add)
    if (add || list?.git.includes(key)) return pick(key, add)
    lookInto(key)
  }
  const lookInto = (name: string) => go(base + name + (base.endsWith("\\") ? "\\" : "/"))
  const pick = (key: string, add: boolean) => {
    if (key === BACK) return props.onBack()
    if (key === UP) return go(parentOf(base))
    if (key === USE_TYPED && typed) return props.onUse(typed, add)
    if (key === USE) return props.onUse(here, add)
    props.onUse(base + key, add)
  }

  const enter = useHeldEnter<{ into: boolean; add: boolean }>(asked, listed !== asked, ({ into, add }, held) => {
    const row = rows[held ? 0 : at]
    if (!row || (held && (!text || row.key === USE))) return
    if (!into) pick(row.key, add)
    else if (!row.key.startsWith("\0")) lookInto(row.key)
  })

  return (
    <div className={WIDE_MENU}>
      <MenuBackRow
        label={t("newSession.openFolderHeading")}
        title={base}
        ruled={false}
        onClick={props.onBack}
        trail={
          <span className={`${CLIP_HEAD} ml-auto text-meta font-normal text-muted-foreground`}>
            <bdi>{base}</bdi>
          </span>
        }
      />
      <input
        className={MENU_INPUT}
        // biome-ignore lint/a11y/noAutofocus: the browser's only field
        autoFocus
        spellCheck={false}
        placeholder={t("newSession.folderFilter")}
        value={text}
        onChange={(e) => {
          setCursor(0)
          setText(e.target.value)
        }}
        onKeyDown={(e) => {
          if (composing(e)) return
          const row = rows[at]
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault()
            setCursor(Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))))
          } else if (e.key === "Enter") {
            e.preventDefault()
            enter({ into: false, add: withAdd(e) })
          } else if (e.key === "Escape") {
            e.preventDefault()
            e.stopPropagation()
            props.onBack()
          } else if (!text && (e.key === "ArrowLeft" || e.key === "Backspace")) {
            e.preventDefault()
            go(parentOf(base))
          } else if ((e.key === "ArrowRight" && !text) || e.key === "Tab") {
            if (listed === asked && (!row || row.key.startsWith("\0"))) return
            e.preventDefault()
            enter({ into: true, add: false })
          }
        }}
      />
      <div className={ROWS}>
        {rows.map((row, i) => {
          const target = rowPath(row.key)
          const folder = !row.key.startsWith("\0")
          const checked = target !== null && picked.includes(target)
          return (
            <Fragment key={row.key}>
              {i === actions && (
                <>
                  {empty && <p className={`${EMPTY_NOTE} text-muted-foreground`}>{t("newSession.folderEmpty")}</p>}
                  <div className={RULE} />
                </>
              )}
              <div className="relative flex-none" onMouseMove={() => setCursor(i)}>
                <Button
                  variant="row"
                  aria-current={checked}
                  ref={i === at ? active : undefined}
                  tabIndex={-1}
                  title={folder ? base + row.key : undefined}
                  className={`${rowClass({ cursor: i === at })} ${folder ? BEFORE_INTO : ""}`}
                  onClick={(e) => open(row.key, withAdd(e))}
                >
                  <span className={NAME}>{row.text}</span>
                  {row.dim && <span className={`${DIM} text-muted-foreground`}>{row.dim}</span>}
                  {checked && (
                    <span className={row.dim ? CHECK_AFTER : CHECK} aria-hidden="true">
                      <Mark is="check" />
                    </span>
                  )}
                </Button>
                {folder && row.dim && (
                  <Button
                    variant="row"
                    tabIndex={-1}
                    aria-label={t("newSession.folderInto", { name: row.key })}
                    title={t("newSession.folderInto", { name: row.key })}
                    className={`${INTO} hover:bg-selected hover:text-foreground active:bg-selected`}
                    onClick={() => lookInto(row.key)}
                  >
                    <Chevron right />
                  </Button>
                )}
                {folder && !row.dim && (
                  <span className={`${INTO} pointer-events-none`} aria-hidden="true">
                    <Chevron right />
                  </span>
                )}
              </div>
            </Fragment>
          )
        })}
      </div>
      <p className={`${HINT} text-subtle touch:hidden`}>{t("newSession.folderHint")}</p>
    </div>
  )
}
