import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import type { AppModel } from "../model.ts"
import { createStore, useStore } from "../store.ts"
import { insertAt } from "../terminal/composer/term-drafts.ts"
import type { usePromptField } from "../transcript/prompt-field.ts"
import { RefStatus } from "../transcript/refs/ref-text.tsx"
import { type SessionRef, refLink, swapRefs } from "../transcript/refs/session-refs.ts"
import * as L from "../ui/review/link-badge.ts"

const MARK = "\u2063"
const SLOT = "\u2003"
const PAD = "\u2009"
const JOIN = "\u2060"
const glue = (text: string) => Array.from(text).join(JOIN)
const HEAD = glue(`${MARK}${PAD}${PAD}${SLOT}${PAD}`) + JOIN
const TAIL = glue(`${PAD}${PAD}${MARK}`)
const TOKEN = new RegExp(`${HEAD}((?:[^\u2063\u2060\n]${JOIN})*?)${TAIL}`, "gu")
const LABEL_MAX = 22
const LINKS_KEY = "rove.web.newSession.links"

interface Link {
  readonly url: string
  readonly mention?: true
  readonly ref?: string
  readonly icon?: string
  readonly loading?: boolean
}

const LOW = /^[acegmnopqrsuvwxyz ]+$/
const HANGS = /[gjpqy]/

export function badgeLift(label: string): number {
  return (LOW.test(label) ? 0.09 : 0) + (HANGS.test(label) ? 0.035 : 0)
}

export const token = (label: string) => `${HEAD}${glue(label)}${JOIN}${TAIL}`
const labelOf = (m: RegExpExecArray) => (m[1] ?? "").replaceAll(JOIN, "")
const clean = (text: string) => Array.from(text.replace(/[\u2063\u2060\n]/g, ""))

function cut(text: string, max = LABEL_MAX): string {
  const chars = clean(text)
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : chars.join("")
}

const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\uff60]|\p{Emoji_Presentation}/u

function cutByWidth(text: string): string {
  let width = 0
  const end = clean(text).findIndex((char) => {
    width += WIDE.test(char) ? 2 : 1
    return width > LABEL_MAX
  })
  return cut(text, end < 0 ? LABEL_MAX : end)
}

function place(url: URL): string {
  const chars = clean(`${url.host}${url.pathname.replace(/\/$/, "")}`)
  return chars.length > LABEL_MAX ? `…${chars.slice(1 - LABEL_MAX).join("")}` : chars.join("")
}

function loadLinks(): Record<string, Link> {
  try {
    return JSON.parse(sessionStorage.getItem(LINKS_KEY) ?? "{}") as Record<string, Link>
  } catch {
    return {}
  }
}

const shared = createStore(loadLinks())

function saveLinks(next: Record<string, Link>): void {
  shared.set(next)
  try {
    sessionStorage.setItem(LINKS_KEY, JSON.stringify(next))
  } catch {}
}

export function claimLabel(links: Readonly<Record<string, Link>>, label: string, url: string): string {
  const taken = (name: string) => links[name] !== undefined && links[name].url !== url
  let name = label
  for (let n = 2; taken(name); n++) name = `${cut(label, LABEL_MAX - 1 - String(n).length)} ${n}`
  return name
}

export function expandLinks(text: string, links: Readonly<Record<string, Link>>): string {
  return text
    .replace(TOKEN, (whole, label: string) => links[label.replaceAll(JOIN, "")]?.url ?? whole)
    .replace(/[\u2063\u2060]/g, "")
}

export const expandDraft = (text: string): string => expandLinks(text, shared.get())

function snapOutsideTokens(value: string, from: number, to: number, prevCaret: number): readonly [number, number] {
  let a = from
  let b = to
  for (const m of value.matchAll(TOKEN)) {
    const start = m.index
    const end = start + m[0].length
    const forward = from === to ? from > prevCaret : true
    if (a > start && a < end) a = from === to ? (forward ? end : start) : start
    if (b > start && b < end) b = from === to ? a : end
  }
  return [a, b]
}

function findAdjacentToken(value: string, at: number, key: "Backspace" | "Delete"): readonly [number, number] | null {
  for (const m of value.matchAll(TOKEN)) {
    const start = m.index
    const end = start + m[0].length
    const hit = key === "Backspace" ? at > start && at <= end : at >= start && at < end
    if (hit) return [start, end]
  }
  return null
}

function renderBadgeParts(value: string, links: Readonly<Record<string, Link>>, model: AppModel): ReactNode[] {
  const parts: ReactNode[] = []
  let last = 0
  for (const m of value.matchAll(TOKEN)) {
    const link = links[labelOf(m)]
    const t = m[0]
    parts.push(value.slice(last, m.index), t.slice(0, 4))
    parts.push(
      <span key={m.index} className={link ? (link.loading ? L.LOADING : L.BADGE) : L.BROKEN}>
        {t.slice(4, 6)}
        <span className="relative">
          {t[6]}
          {link?.ref ? (
            <span className={L.STATUS}>
              <RefStatus model={model} href={link.ref} />
            </span>
          ) : link?.mention ? (
            <Mark is="at" className={L.GLYPH} />
          ) : (
            link && <Favicon src={link.icon} />
          )}
        </span>
        <span className="relative" style={{ top: `${-badgeLift(labelOf(m))}em` }}>
          {t.slice(7, -3)}
        </span>
      </span>,
      t.slice(-3),
    )
    last = m.index + m[0].length
  }
  parts.push(`${value.slice(last)}​`)
  return parts
}

export function useLinkBadges(o: {
  model: AppModel
  value: string
  onChange: (value: string) => void
  area: RefObject<HTMLTextAreaElement | null>
  field: ReturnType<typeof usePromptField>
  onFilePaste?: (e: ClipboardEvent<HTMLTextAreaElement>) => void
  layer?: string
  refs?: boolean
}) {
  const links = useStore(shared)
  const latest = useRef({ value: o.value })
  latest.current = { value: o.value }
  const layer = useRef<HTMLDivElement>(null)
  const setLinks = (label: string, link: Link): void => saveLinks({ ...shared.get(), [label]: link })
  const landing = useRef<number | null>(null)
  useLayoutEffect(() => {
    const to = landing.current
    if (to === null) return
    landing.current = null
    o.area.current?.setSelectionRange(to, to)
  })
  const change = (value: string, caret: number): void => {
    latest.current.value = value
    o.onChange(value)
    landing.current = caret
  }
  const free = (label: string, url: string): string => claimLabel(shared.get(), label, url)
  const refer = (ref: SessionRef): string => {
    const url = refLink(ref)
    const label = free(cutByWidth(ref.title), url)
    setLinks(label, { url, ref: ref.href })
    return token(label)
  }
  useLayoutEffect(() => {
    if (!o.refs) return
    const next = swapRefs(o.value, refer)
    if (next === o.value) return
    const at = o.area.current?.selectionStart ?? o.value.length
    change(next, at >= o.value.length ? next.length : swapRefs(o.value.slice(0, at), refer).length)
  })

  const retitle = (from: string, url: string, title: string, icon: string): void => {
    const label = free(cut(title), url)
    const { value } = latest.current
    setLinks(label, { url, icon })
    if (label === from) return
    const at = value.indexOf(token(from))
    if (at < 0) return
    const caret = o.area.current?.selectionStart ?? value.length
    const shift = caret > at ? token(label).length - token(from).length : 0
    change(value.replace(token(from), token(label)), caret + shift)
  }

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>): boolean => {
    const text = e.clipboardData.getData("text/plain").trim()
    if (!/^https?:\/\/\S+$/.test(text)) return false
    let url: URL
    try {
      url = new URL(text)
    } catch {
      return false
    }
    e.preventDefault()
    const el = e.currentTarget
    const { value } = latest.current
    const label = free(place(url), url.href)
    setLinks(label, { url: url.href, loading: true })
    const piece = token(label)
    change(value.slice(0, el.selectionStart) + piece + value.slice(el.selectionEnd), el.selectionStart + piece.length)
    void o.model.client
      .request<{ title: string; icon: string }>("link.preview", { url: url.href })
      .catch(() => null)
      .then((res) => {
        retitle(label, url.href, res?.title || place(url), res?.icon ?? "")
      })
    return true
  }

  const justPicked = useRef(false)
  const caret = useRef(0)
  const onSelect = (e: { currentTarget: HTMLTextAreaElement }): void => {
    const el = e.currentTarget
    const { selectionStart: from, selectionEnd: to } = el
    const [a, b] = snapOutsideTokens(latest.current.value, from, to, caret.current)
    caret.current = a
    if (a !== from || b !== to) el.setSelectionRange(a, b)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    const el = e.currentTarget
    const picked = justPicked.current
    justPicked.current = false
    if ((e.key !== "Backspace" && e.key !== "Delete") || el.selectionStart !== el.selectionEnd) return false
    const { value } = latest.current
    const at = el.selectionStart
    const pad = picked && e.key === "Backspace" && value[at - 1] === " " ? 1 : 0
    const span = findAdjacentToken(value, at - pad, e.key)
    if (!span) return false
    e.preventDefault()
    change(value.slice(0, span[0]) + value.slice(span[1] + pad), span[0])
    return true
  }

  const parts = renderBadgeParts(o.value, links, o.model)

  return {
    layer: (
      <div ref={layer} aria-hidden className={o.layer ? `${L.LAYER} ${o.layer}` : L.LAYER}>
        {parts}
      </div>
    ),
    field: {
      ...o.field,
      onScroll: (e: { currentTarget: HTMLTextAreaElement }) => {
        if (layer.current) layer.current.scrollTop = e.currentTarget.scrollTop
      },
      onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => {
        o.onFilePaste?.(e)
        if (!e.defaultPrevented) onPaste(e)
      },
      onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => onKeyDown(e) || o.field.onKeyDown(e),
      onSelect,
    },
    insert: (text: string, focus: boolean) => {
      const el = o.area.current
      const { value } = latest.current
      const edit = insertAt(value, text, el?.selectionStart ?? value.length, el?.selectionEnd ?? value.length)
      if (focus) el?.focus()
      change(edit.next, edit.caret)
      return edit.caret
    },
    expand: expandDraft,
    refer: (ref: SessionRef) => {
      justPicked.current = true
      return `${refer(ref)} `
    },
    mention: (name: string, handle: string) => {
      const label = free(cut(name), `@${handle}`)
      setLinks(label, { url: `@${handle}`, mention: true })
      return `${token(label)} `
    },
  }
}

function Favicon({ src }: { src?: string }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return <LinkGlyph />
  return <img src={src} alt="" draggable={false} onError={() => setFailed(true)} className={L.FAVICON} />
}

function LinkGlyph() {
  return <Mark is="link" className={L.GLYPH} />
}
