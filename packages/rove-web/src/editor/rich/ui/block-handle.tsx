import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { Editor } from "@tiptap/core"
import { TextSelection, type Transaction } from "@tiptap/pm/state"
import { type PointerEvent, type RefObject, useEffect, useRef } from "react"
import { t } from "../../../i18n/index.ts"
import { isTouch } from "../../../keys/key-hints.ts"
import { type MenuItem, menu, toast } from "../../../ui.ts"
import { writeClipboard } from "../../../ui/controls/copy-button.tsx"
import { DOC_DROP, DOC_GRIP, DOC_GRIP_DOTS, DOC_LIFTED } from "../../../ui/controls/doc-paper.ts"
import { type Block, setBlock } from "../blocks.ts"
import { duplicateBlock, isItem, moveBlock, removeBlock, sliceOf, stepped } from "../move.ts"
import { sliceMarkdown } from "../plugins/clipboard.ts"
import { type Landing, type Unit, firstLine, landingAt, unitAt } from "../spots.ts"
import { heldIn } from "./held.ts"
import { typeOf } from "./selection-bar.tsx"

const START_PX = 4
const EDGE_PX = 48
const GRIP = { width: 19, height: 22, gap: 7, marker: 21 }
const TEXTS: readonly Block[] = ["text", "h1", "h2", "h3", "quote", "code"]
const LISTS: readonly Block[] = ["bullets", "numbers", "tasks", "text"]

interface Drag {
  pos: number
  readonly el: HTMLElement
  readonly x: number
  readonly y: number
  moved: boolean
  land: Landing | null
}

function menuFor(editor: Editor, pos: number): MenuItem[] {
  const { view, schema } = editor
  const node = editor.state.doc.nodeAt(pos)
  if (!node) return []
  const inside = TextSelection.near(editor.state.doc.resolve(pos + 1))
  view.dispatch(editor.state.tr.setSelection(inside))
  const now = typeOf(heldIn(editor).on)
  const types = isItem(node) ? LISTS : /^(paragraph|heading|blockquote|codeBlock)$/.test(node.type.name) ? TEXTS : []
  const act = (made: Transaction | null) => {
    if (made) view.dispatch(made.scrollIntoView())
    view.focus()
  }
  const go = (step: 1 | -1) => {
    const spot = stepped(editor.state.doc, pos, step)
    return spot
      ? [
          {
            label: t(step < 0 ? "rich.moveUp" : "rich.moveDown"),
            section: "move",
            run: () => act(moveBlock(editor.state, pos, spot)),
          },
        ]
      : []
  }
  return [
    ...(types.length
      ? [
          {
            label: t("rich.changeTo"),
            section: "type",
            children: types.map((block) => ({
              label: t(`rich.blocks.${block}`),
              checked: block === now,
              run: () => block !== now && setBlock(editor, block),
            })),
          },
        ]
      : []),
    ...go(-1),
    ...go(1),
    {
      label: t("rich.copy"),
      section: "edit",
      run: () =>
        void writeClipboard(sliceMarkdown(schema, sliceOf(editor.state.doc, pos))).then((ok) => {
          if (ok) toast(t("rich.copied"))
        }),
    },
    { label: t("rich.duplicate"), section: "edit", run: () => act(duplicateBlock(editor.state, pos)) },
    { label: t("rich.deleteBlock"), section: "edit", danger: true, run: () => act(removeBlock(editor.state, pos)) },
  ]
}

export function BlockHandle({ editor, scroller }: { editor: Editor; scroller: RefObject<HTMLDivElement | null> }) {
  const grip = useRef<HTMLButtonElement>(null)
  const line = useRef<HTMLDivElement>(null)
  const lift = useRef<HTMLDivElement>(null)
  const unit = useRef<Unit | null>(null)
  const drag = useRef<Drag | null>(null)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const strayed = useRef(false)

  useEffect(() => {
    const box = scroller.current
    const root = box?.parentElement
    if (!box || !root || isTouch()) return
    const place = () => {
      const at = pointer.current
      const button = grip.current
      if (!button || drag.current?.moved || button.hasAttribute("data-menu-open")) return
      if (!at) {
        unit.current = null
        button.hidden = true
        return
      }
      const seen = box.getBoundingClientRect()
      const within = at.x > seen.left && at.x < seen.right && at.y > seen.top && at.y < seen.bottom
      unit.current = within ? unitAt(editor.view, at.y) : null
      button.hidden = !unit.current
      if (!unit.current) return
      const { left, middle } = firstLine(unit.current.el)
      const own = root.getBoundingClientRect()
      const x = left - own.left - GRIP.width - GRIP.gap - (unit.current.el.matches("li") ? GRIP.marker : 0)
      button.style.translate = `${x}px ${middle - own.top - GRIP.height / 2}px`
    }
    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerType === "touch") return
      const onBar = e.target instanceof Element && e.target.closest("[data-selection-bar]")
      pointer.current = onBar ? null : { x: e.clientX, y: e.clientY }
      if (e.buttons === 0 && !(e.target instanceof Node && grip.current?.contains(e.target))) place()
    }
    const leave = () => {
      pointer.current = null
      place()
    }
    const changed = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.docChanged) return
      const held = drag.current
      if (held) {
        const { pos, deleted } = transaction.mapping.mapResult(held.pos, 1)
        if (deleted) end(false)
        else held.pos = pos
      }
      requestAnimationFrame(drag.current?.moved ? seek : place)
    }
    const typing = () => {
      if (drag.current) return
      pointer.current = null
      place()
    }
    root.addEventListener("pointermove", move)
    root.addEventListener("pointerleave", leave)
    box.addEventListener("scroll", place, { passive: true })
    editor.on("transaction", changed)
    editor.view.dom.addEventListener("keydown", typing)
    const { dom } = editor.view
    return () => {
      root.removeEventListener("pointermove", move)
      root.removeEventListener("pointerleave", leave)
      box.removeEventListener("scroll", place)
      editor.off("transaction", changed)
      dom.removeEventListener("keydown", typing)
    }
  }, [editor, scroller])

  const draw = () => {
    const now = drag.current
    const bar = line.current
    const root = scroller.current?.parentElement
    if (!bar || !root) return
    bar.hidden = !now?.land
    if (!now?.land) return
    const own = root.getBoundingClientRect()
    bar.style.width = `${now.land.width}px`
    bar.style.translate = `${now.land.left - own.left}px ${now.land.y - own.top - 1}px`
  }
  const cover = (el: HTMLElement | null) => {
    const wash = lift.current
    const root = scroller.current?.parentElement
    if (!wash || !root) return
    wash.hidden = !el?.isConnected
    if (!el || wash.hidden) return
    const own = root.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    wash.style.width = `${box.width + 8}px`
    wash.style.height = `${box.height + 4}px`
    wash.style.translate = `${box.left - own.left - 4}px ${box.top - own.top - 2}px`
  }
  const seek = () => {
    const now = drag.current
    const at = pointer.current
    const box = scroller.current?.getBoundingClientRect()
    if (!now?.moved || !at || !box) return
    now.land = landingAt(editor.view, at.x, Math.max(box.top + 2, Math.min(box.bottom - 2, at.y)), now.pos)
    draw()
    cover(now.el)
  }
  const roll = () => {
    const box = scroller.current
    const at = pointer.current
    if (!drag.current || !box || !at) return
    const { top, bottom } = box.getBoundingClientRect()
    const by = at.y < top + EDGE_PX ? at.y - top - EDGE_PX : at.y > bottom - EDGE_PX ? at.y - bottom + EDGE_PX : 0
    if (by && drag.current.moved) {
      box.scrollTop += by / 4
      seek()
    }
    requestAnimationFrame(roll)
  }
  const end = (drop: boolean) => {
    if (drop) seek()
    const now = drag.current
    drag.current = null
    cover(null)
    if (line.current) line.current.hidden = true
    if (!now?.moved || !drop || !now.land) return
    const made = moveBlock(editor.state, now.pos, now.land)
    if (made) editor.view.dispatch(made)
    editor.view.focus()
  }
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    strayed.current = false
    if (e.button !== 0 || !unit.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const { pos, el } = unit.current
    drag.current = { pos, el, x: e.clientX, y: e.clientY, moved: false, land: null }
  }
  const dragged = (e: PointerEvent<HTMLButtonElement>) => {
    pointer.current = { x: e.clientX, y: e.clientY }
    const now = drag.current
    if (!now) return
    if (!now.moved && Math.hypot(e.clientX - now.x, e.clientY - now.y) > START_PX) {
      now.moved = true
      strayed.current = true
      requestAnimationFrame(roll)
    }
    seek()
  }
  const open = (target: HTMLButtonElement, fromKeyboard: boolean) => {
    if (!unit.current) return
    const box = target.getBoundingClientRect()
    menu.set({ x: box.left, y: box.bottom + 4, target, items: menuFor(editor, unit.current.pos), fromKeyboard })
  }
  return (
    <>
      <Button
        ref={grip}
        variant="row"
        hidden
        className={DOC_GRIP}
        aria-label={t("rich.block")}
        aria-haspopup="menu"
        title={t("rich.blockHint")}
        data-block-handle=""
        onPointerDown={down}
        onPointerMove={dragged}
        onPointerUp={() => end(true)}
        onClick={(e) => {
          if (!strayed.current) open(e.currentTarget, false)
        }}
        onPointerCancel={() => end(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") end(false)
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            open(e.currentTarget, true)
          }
        }}
      >
        <span className={DOC_GRIP_DOTS} />
      </Button>
      <div ref={lift} hidden className={DOC_LIFTED} />
      <div ref={line} hidden className={DOC_DROP} data-drop-line="" />
    </>
  )
}
