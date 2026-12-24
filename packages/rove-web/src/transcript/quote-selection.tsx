import { type VirtualElement, autoUpdate, computePosition, flip, offset, shift } from "@floating-ui/dom"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { bindLayer } from "@ui-sdk/core"
import { useEffect, useRef } from "react"
import { createPortal } from "react-dom"
import { t, useLocale } from "../i18n/index.ts"
import { isTouch } from "../keys/key-hints.ts"
import { appendAndFocus, composerFor } from "../terminal/composer/term-drafts.ts"
import { QUOTE_BUTTON, QUOTE_FLOAT } from "../ui/chat/transcript.ts"
import { replyQuote } from "./chat-picker.ts"

const PAD = 8
const GAP = 6
const IOS = { settle: 250, dragHandle: 28, copyBar: 60 }
const TAP_MS = 400
const COVERS = '[role="menu"], dialog[open], .overlay, [aria-haspopup][aria-expanded="true"]'

export interface PassageHost {
  readonly ownsSelection?: boolean
  floats?(): boolean
  pick(range: Range, text: string): (() => void) | null
  note?(range: Range, text: string): (() => void) | null
}

export const passageHosts = new WeakMap<HTMLElement, PassageHost>()

type Picked = {
  readonly send?: () => void
  readonly note?: () => void
  readonly sel: Selection
  readonly host: HTMLElement
  readonly key: string
  readonly text: string
  readonly backward: boolean
  readonly ends: readonly [Node, Node]
  readonly raw: string
  readonly at: number
}

const hostOf = (node: Node | null) =>
  (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>("[data-quote-to]") ?? null

function picked(): Picked | null {
  const sel = document.getSelection()
  if (!sel || sel.isCollapsed) return null
  const host = hostOf(sel.anchorNode)
  const key = host?.dataset.quoteTo
  if (!host || !key || hostOf(sel.focusNode) !== host) return null
  const passages = passageHosts.get(host)
  if (passages?.floats?.() === false) return null
  if (!passages && !composerFor(key)?.getClientRects().length) return null
  const text = sel.toString()
  if (!text.trim()) return null
  const range = sel.getRangeAt(0)
  const send = passages?.pick(range, text)
  if (send === null) return null
  const note = passages?.note?.(range, text)
  const before = document.createRange()
  before.setStart(host, 0)
  before.setEnd(range.startContainer, range.startOffset)
  return {
    ...(send ? { send } : {}),
    ...(note ? { note } : {}),
    sel,
    host,
    key,
    text,
    backward: sel.anchorNode === range.endContainer && sel.anchorOffset === range.endOffset,
    ends: [range.startContainer, range.endContainer],
    raw: range.toString(),
    at: before.toString().length,
  }
}

const covered = (host: HTMLElement) =>
  [...document.querySelectorAll(COVERS)].some(
    (el) => !el.contains(host) && !el.closest("[inert], .is-leaving") && el.getClientRects().length > 0,
  )

function reselectAfterNodesReplaced({ sel, host, raw, at, backward }: Picked): boolean {
  const all = host.textContent ?? ""
  let from = -1
  for (let i = all.indexOf(raw); i !== -1; i = all.indexOf(raw, i + 1))
    if (from === -1 || Math.abs(i - at) < Math.abs(from - at)) from = i
  if (raw === "" || from === -1) return false
  const range = document.createRange()
  const texts = document.createTreeWalker(host, NodeFilter.SHOW_TEXT)
  let seen = 0
  let started = false
  for (let node = texts.nextNode() as Text | null; node; node = texts.nextNode() as Text | null) {
    if (!started && from < seen + node.length) {
      range.setStart(node, from - seen)
      started = true
    }
    if (started && from + raw.length <= seen + node.length) {
      range.setEnd(node, from + raw.length - seen)
      break
    }
    seen += node.length
  }
  const { startContainer, startOffset, endContainer, endOffset } = range
  if (backward) sel.setBaseAndExtent(endContainer, endOffset, startContainer, startOffset)
  else sel.setBaseAndExtent(startContainer, startOffset, endContainer, endOffset)
  return true
}

function visiblePart({ sel, host, key, backward }: Picked) {
  const box = host.getBoundingClientRect()
  const top = box.top + Number.parseFloat(getComputedStyle(host).paddingTop)
  const bottom = Math.min(box.bottom, composerFor(key)?.getBoundingClientRect().top ?? box.bottom)
  const rects = [...sel.getRangeAt(0).getClientRects()].filter(
    (r) => r.width > 0 && r.height > 0 && r.bottom > top && r.top < bottom,
  )
  if (rects.length === 0) return null
  const tip = (backward ? rects[0] : rects.at(-1)) as DOMRect
  const from = Math.max(top, Math.min(...rects.map((r) => r.top)))
  const to = Math.min(bottom, Math.max(...rects.map((r) => r.bottom)))
  return {
    rect: new DOMRect(tip.x, from, tip.width, to - from),
    boundary: { x: box.x, y: top, width: box.width, height: bottom - top },
  }
}

function barIn(host: HTMLElement, within: { y: number; height: number }): Element | null {
  const bar = host.querySelector("[data-selection-actions]")
  const box = bar?.getBoundingClientRect()
  return box?.height && box.top >= within.y && box.bottom <= within.y + within.height ? bar : null
}

function followSelection(button: HTMLElement): () => void {
  const quoteButton = button.querySelector<HTMLElement>("[data-quote-selection]")
  const noteButton = button.querySelector<HTMLElement>("[data-note-selection]")
  let now: Picked | null = null
  let stop: (() => void) | null = null
  let unbind: (() => void) | null = null
  let run = 0
  let timer = 0
  let dragging = false
  let pressed = false
  let dismissed = false

  const reveal = (on: boolean) => {
    if (on === (unbind !== null)) return
    button.dataset.open = String(on)
    if (quoteButton) quoteButton.dataset.open = String(on)
    if (on) {
      unbind = bindLayer(button, {
        onDismiss: (reason, e) => {
          if (reason !== "escape-key") return
          e.preventDefault()
          e.stopPropagation()
          dismissed = true
          hide()
        },
      })
    } else {
      unbind?.()
      unbind = null
    }
  }
  const hide = () => {
    run++
    stop?.()
    stop = null
    now = null
    pressed = false
    reveal(false)
  }
  const place = () => {
    if (!now || pressed) return
    const mine = ++run
    const part = now.sel.rangeCount > 0 && visiblePart(now)
    if (!part) return reveal(false)
    const touch = isTouch()
    const { boundary } = part
    if (noteButton) noteButton.hidden = !now.note
    const at: VirtualElement = { getBoundingClientRect: () => part.rect, contextElement: now.host }
    const room = { boundary, padding: PAD }
    const bar = touch ? null : barIn(now.host, boundary)
    void computePosition(bar ?? at, button, {
      strategy: "fixed",
      placement: bar ? "left" : now.backward && !touch ? "top-start" : "bottom-end",
      middleware: bar
        ? [offset(GAP), shift(room)]
        : [
            offset(({ placement }) => {
              if (!touch) return GAP
              return placement.startsWith("top") ? IOS.copyBar : IOS.dragHandle + IOS.copyBar
            }),
            flip(room),
            shift({ ...room, crossAxis: true }),
          ],
    }).then(({ x, y, placement }) => {
      if (mine !== run) return
      button.style.left = `${Math.round(x)}px`
      button.style.top = `${Math.round(y)}px`
      button.dataset.side = placement.split("-")[0]
      reveal(true)
    })
  }
  const drop = ({ sel, host }: Picked) => {
    hide()
    if (host.contains(sel.anchorNode)) sel.removeAllRanges()
  }
  const settle = () => {
    if (dragging || pressed || dismissed) return
    const next = picked()
    if (!next) return hide()
    if (covered(next.host)) return drop(next)
    const same = now?.host === next.host
    now = next
    if (same) return place()
    stop?.()
    const content = next.host.firstElementChild ?? next.host
    const box: VirtualElement = {
      getBoundingClientRect: () => next.host.getBoundingClientRect(),
      contextElement: content,
    }
    const unfollow = autoUpdate(box, button, place)
    const swaps = new MutationObserver(() => {
      if (!now || now.ends.every((node) => node.isConnected)) return
      const again = passageHosts.get(now.host)?.ownsSelection || reselectAfterNodesReplaced(now) ? picked() : null
      if (!again) return hide()
      now = again
      place()
    })
    swaps.observe(next.host, { childList: true, subtree: true })
    const covers = new MutationObserver(() => now && covered(now.host) && drop(now))
    covers.observe(document.body, { childList: true, subtree: true })
    stop = () => {
      unfollow()
      covers.disconnect()
      swaps.disconnect()
    }
  }
  const settleIn = (ms: number) => {
    window.clearTimeout(timer)
    timer = window.setTimeout(settle, ms)
  }

  const onSelection = () => {
    if (pressed) return
    const sel = document.getSelection()
    if (!sel || sel.isCollapsed) {
      window.clearTimeout(timer)
      dismissed = false
      return hide()
    }
    if (now && sel.toString() === now.text) return
    dismissed = false
    if (dragging || isTouch()) hide()
    settleIn(isTouch() ? IOS.settle : 0)
  }
  const onDown = (e: PointerEvent) => {
    if (e.target instanceof Node && button.contains(e.target)) pressed = true
    else if (e.pointerType === "mouse" && e.button === 0) dragging = true
  }
  const onUp = () => {
    dragging = false
    if (!pressed) return settleIn(0)
    window.setTimeout(() => {
      pressed = false
      settle()
    }, TAP_MS)
  }
  const onClick = (e: MouseEvent) => {
    const note = e.target instanceof Node && noteButton?.contains(e.target) ? now?.note : undefined
    const quote = now && replyQuote(now.text.replace(/\n{3,}/g, "\n\n"))
    const key = now?.key
    const send = now?.send
    dismissed = true
    hide()
    if (note) note()
    else if (send) send()
    else if (quote && key) appendAndFocus(key, quote)
  }
  const keepSelection = (e: MouseEvent) => e.preventDefault()

  const off = new AbortController()
  const { signal } = off
  document.addEventListener("selectionchange", onSelection, { signal })
  window.addEventListener("pointerdown", onDown, { capture: true, signal })
  window.addEventListener("pointerup", onUp, { capture: true, signal })
  window.addEventListener("pointercancel", onUp, { capture: true, signal })
  button.addEventListener("mousedown", keepSelection, { signal })
  button.addEventListener("click", onClick, { signal })
  onSelection()
  return () => {
    off.abort()
    window.clearTimeout(timer)
    hide()
  }
}

export function QuoteSelection() {
  useLocale()
  const float = useRef<HTMLDivElement>(null)
  useEffect(() => (float.current ? followSelection(float.current) : undefined), [])
  return createPortal(
    <div ref={float} className={QUOTE_FLOAT}>
      <Button variant="floating" className={QUOTE_BUTTON} data-quote-selection="" title={t("quote.title")}>
        {t("quote.action")}
      </Button>
      <Button
        variant="floating"
        className={QUOTE_BUTTON}
        data-note-selection=""
        title={t("docNotes.actionTitle")}
        hidden
      >
        {t("docNotes.action")}
      </Button>
    </div>,
    document.body,
  )
}
