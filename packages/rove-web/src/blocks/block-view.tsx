import { DndContext, DragOverlay } from "@dnd-kit/core"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { reducedMotion } from "@sma1lboy/rove-ui/motion.tsx"
import { type CSSProperties, type RefObject, memo, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { isConversation } from "../bots/bots.ts"
import { MAX_FRAMES } from "../browser/browser-tabs.ts"
import { useLocale } from "../i18n/index.ts"
import { POINTER_DRAG, type PointerHit, hitOf, releaseOf, usePointerDrag } from "../lib/drag-pointer.ts"
import type { AppModel } from "../model.ts"
import { columnOf } from "../panels/panel-model.ts"
import { keptPanel } from "../panels/panel-state.ts"
import { useTaskColor } from "../sessions/task-colors.ts"
import { useSelector, useStore } from "../store.ts"
import { useActiveThemePackage } from "../theme-package/runtime.ts"
import { slideLayout } from "../ui.ts"
import { DitherWave } from "../ui/brand/dither-wave.tsx"
import {
  BLOCKS,
  BLOCK_CHIP,
  BLOCK_DROP,
  BLOCK_DROP_MARK,
  BLOCK_DROP_TAB,
  BLOCK_HEAD_PX,
  BLOCK_WAVE,
  blockBodyClass,
} from "../ui/shell/blocks.ts"
import { Divider } from "./block-divider.tsx"
import { BlockHead } from "./block-head.tsx"
import { BlockBody, type BlockItem, homeOf, kindOf, selectItem, useItems } from "./block-items.tsx"
import {
  type Box,
  type DividerBox,
  type Drop,
  type LeafBox,
  applyDrop,
  dropAt,
  dropBox,
  fit,
  layout,
  rootDropAt,
  rootDropBox,
  splitAt,
} from "./block-layout.ts"
import { opensOnTerminal } from "./block-legacy.ts"
import {
  type Blocks,
  activate,
  focusLeaf,
  leafOf,
  leafWith,
  leavesOf,
  mainLeaf,
  reconcile,
  remove,
  tabsOf,
} from "./block-model.ts"
import { seedBlocks } from "./block-seed.ts"
import { blockBusy, editBlocks, noteFocused, setBlocks, useBlocks } from "./block-state.ts"
import { grantWishes, wishOf } from "./block-wish.ts"

interface Size {
  readonly w: number
  readonly h: number
}

const EASE = "cubic-bezier(0.2, 0, 0, 1)"
const NO_BOXES: { leaves: LeafBox[]; dividers: DividerBox[] } = { leaves: [], dividers: [] }
const px = (box: Box): CSSProperties => ({ left: box.x, top: box.y, width: box.w, height: box.h })
const under = (box: Box): Box => ({
  x: box.x,
  y: box.y + BLOCK_HEAD_PX,
  w: box.w,
  h: Math.max(0, box.h - BLOCK_HEAD_PX),
})

let lastSize: Size | null = null

function useSize(): [RefObject<HTMLDivElement | null>, Size | null] {
  const host = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<Size | null>(lastSize)
  useLayoutEffect(() => {
    const el = host.current
    if (!el) return
    const read = () => {
      const [w, h] = [el.clientWidth, el.clientHeight]
      if (w <= 0 || h <= 0) return
      const next = lastSize && lastSize.w === w && lastSize.h === h ? lastSize : { w, h }
      lastSize = next
      setSize(next)
    }
    read()
    const watch = new ResizeObserver(read)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return [host, size]
}

function useSame(items: BlockItem[]): BlockItem[] {
  const kept = useRef(items)
  const same = (a: BlockItem, b: BlockItem | undefined): boolean =>
    b !== undefined &&
    Object.keys(a).length === Object.keys(b).length &&
    (Object.keys(a) as (keyof BlockItem)[]).every((key) => a[key] === b[key])
  if (kept.current.length !== items.length || !items.every((item, at) => same(item, kept.current[at])))
    kept.current = items
  return kept.current
}

function arrive(part: HTMLElement, from: Record<string, string>, to: Record<string, string>, duration: number): void {
  for (const [key, value] of Object.entries(from)) part.style.setProperty(key, value)
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      for (const key of Object.keys(from)) part.style.removeProperty(key)
      part.animate([from, to], { duration, easing: EASE })
    }),
  )
}

interface Aim {
  readonly drop: Drop
  readonly show: Box
  readonly mark: boolean
}

interface Props {
  readonly model: AppModel
  readonly task: TaskRow
  readonly tabs: readonly TabRow[]
  readonly tabsKnown: boolean
  readonly active: boolean
}

export const BlockWorkspace = memo(function BlockWorkspace({ model, task, tabs, tabsKnown, active }: Props) {
  useLocale()
  const [host, size] = useSize()
  const stored = useBlocks(task.id)
  const busy = useStore(blockBusy)
  const ink = useTaskColor(task.id)
  const packWidth = useActiveThemePackage()?.manifest.layout?.panelWidth
  const picked = useSelector(model.selection, (shown) => (shown.taskId === task.id ? shown.tabId : null))
  const items = useSame(useItems(model, task, tabs, tabsKnown, stored))
  const placed = items.filter((item) => !item.parked)
  const dormant = placed.filter((item) => item.dormant).map((item) => item.id)
  const base =
    stored ??
    seedBlocks(placed, keptPanel(task.id), {
      terminalFirst: opensOnTerminal(task.id),
      ...(picked ? { picked } : {}),
      ...(size ? { width: size.w } : {}),
      ...(packWidth ? { packWidth } : {}),
    })
  const browser = columnOf(keptPanel(task.id), "browser")
  const behind = (item: BlockItem): boolean =>
    item.page !== undefined && browser?.kind === "browser" && browser.active !== item.page.id
  const blocks = reconcile(
    base,
    placed
      .filter((item) => !item.optional || leafWith(base, item.id))
      .map((item) => {
        const at = leafWith(base, item.id) ? undefined : wishOf(item.id)
        return {
          id: item.id,
          home: homeOf(item),
          ...(at ? { at } : {}),
          ...(item.dormant || behind(item) ? { quiet: true } : {}),
        }
      }),
  )
  const seen = dormant.reduce((acc, id) => remove(acc, id), blocks)
  const ready = active && size !== null && tabsKnown
  useEffect(() => {
    if (!ready || blocks === stored) return
    grantWishes(tabsOf(blocks).filter((tab) => !stored || !leafWith(stored, tab)))
    setBlocks(task.id, blocks)
  }, [ready, blocks, stored, task.id])
  useEffect(() => {
    if (!picked) return
    editBlocks(task.id, (now) => {
      const open = [`chat:${picked}`, `term:${picked}`].filter((id) => leafWith(now, id))
      const front = leafOf(now, now.focus)?.active
      if (open.length === 0 || (front && open.includes(front))) return now
      return activate(now, open.find((id) => leafWith(now, id)?.active === id) ?? (open[0] as string))
    })
  }, [picked, task.id])
  return (
    <BlockFrame
      model={model}
      task={task}
      tabs={tabs}
      tabsKnown={tabsKnown}
      active={active}
      host={host}
      size={size}
      items={items}
      blocks={blocks}
      seen={seen}
      busy={busy}
      ink={ink}
    />
  )
})

interface FrameProps extends Props {
  readonly host: RefObject<HTMLDivElement | null>
  readonly size: Size | null
  readonly items: readonly BlockItem[]
  readonly blocks: Blocks
  readonly seen: Blocks
  readonly busy: "drag" | "resize" | null
  readonly ink: string | undefined
}

const BlockFrame = memo(function BlockFrame(props: FrameProps) {
  const { model, task, tabs, tabsKnown, active, host, size, items, blocks, seen, busy, ink } = props
  useLocale()
  const byId = new Map(items.map((item) => [item.id, item] as const))
  const zoomed = seen.zoom ? leafOf(seen, seen.zoom) : undefined
  const held = leafOf(seen, seen.focus)?.active ?? undefined
  const lead = seen.front && leafWith(seen, seen.front) ? seen.front : held
  const shownRoot = zoomed ?? (size ? fit(seen.root, size.w, size.h, lead) : seen.root)
  const folded = !!zoomed || leavesOf(shownRoot).length !== leavesOf(seen.root).length
  const boxes = active && size ? layout(shownRoot, size.w, size.h) : NO_BOXES
  const boxOf = new Map<string, LeafBox>()
  for (const box of boxes.leaves) for (const tab of box.leaf.tabs) boxOf.set(tab, box)
  const focusedLeaf =
    boxes.leaves.length === 1 ? boxes.leaves[0]?.leaf.id : ((held ? boxOf.get(held)?.leaf.id : undefined) ?? seen.focus)
  noteFocused(task.id, boxes.leaves.find((box) => box.leaf.id === focusedLeaf)?.leaf)
  const mainId = mainLeaf(seen).id
  const fronts = new Set(boxes.leaves.flatMap((box) => box.leaf.active ?? []))
  const mainBox = boxes.leaves.find((box) => box.leaf.tabs.some((tab) => leafWith(seen, tab)?.id === mainId))
  const drawnLeaves = new Set(boxes.leaves.map((box) => box.leaf.id))
  const corner =
    zoomed || boxes.leaves.length > 1
      ? boxes.leaves.filter((box) => box.y === 0).sort((a, b) => b.x + b.w - a.x - a.w)[0]?.leaf.id
      : undefined
  const dividers = boxes.dividers.filter((box) => {
    const kept = splitAt(blocks.root, box.path)
    return !zoomed && kept?.dir === box.dir && kept.children.length === box.sizes.length
  })

  const first = useRef<ReadonlySet<string> | null>(null)
  if (!first.current && tabsKnown) first.current = new Set(items.map((item) => item.id))
  const mounted = useRef(new Set<string>())
  const order = useRef<string[]>([])
  const frames = useRef<string[]>([])
  const last = useRef(new Map<string, Box>())
  if (!active) for (const id of mounted.current) if (byId.get(id)?.kind !== "page") mounted.current.delete(id)
  const drawn = items.filter((item) => item.always || boxOf.has(item.id) || (!active && mounted.current.has(item.id)))
  for (const item of drawn) if (item.always || boxOf.get(item.id)?.leaf.active === item.id) mounted.current.add(item.id)
  const onScreen = drawn.filter((item) => item.kind === "page" && boxOf.get(item.id)?.leaf.active === item.id)
  if (onScreen.length > 0) {
    const now = onScreen.map((item) => item.id)
    frames.current = [...frames.current.filter((id) => !now.includes(id) && byId.has(id)), ...now]
    const spare = frames.current.slice(0, Math.max(0, frames.current.length - Math.max(MAX_FRAMES, now.length)))
    for (const id of spare) if (!byId.get(id)?.always) mounted.current.delete(id)
    frames.current = frames.current.filter((id) => !spare.includes(id))
  }
  for (const id of mounted.current) if (!byId.has(id)) mounted.current.delete(id)
  const keep = new Set(drawn.filter((item) => mounted.current.has(item.id)).map((item) => item.id))
  order.current = [
    ...order.current.filter((id) => keep.has(id)),
    ...[...keep].filter((id) => !order.current.includes(id)),
  ]

  const [drag, setDrag] = useState<{ id: string; aim: Aim | null } | null>(null)
  const sensors = usePointerDrag()
  const aimAt = (hit: PointerHit | null, id: string): Aim | null => {
    const el = host.current
    if (!hit || !el) return null
    const frame = el.getBoundingClientRect()
    const x = hit.x - frame.left
    const y = hit.y - frame.top
    const outer = size && y > BLOCK_HEAD_PX && boxes.leaves.length > 1 ? rootDropAt(size.w, size.h, x, y) : null
    if (outer && size)
      return { drop: { kind: "root", edge: outer }, show: rootDropBox(size.w, size.h, outer), mark: false }
    const box = boxes.leaves.find((one) => x >= one.x && x < one.x + one.w && y >= one.y && y < one.y + one.h)
    if (!box) return null
    const own = box.leaf.tabs.includes(id)
    if (y - box.y < BLOCK_HEAD_PX) {
      const rects = [...el.querySelectorAll(`[data-block-head="${box.leaf.id}"] [data-block-tab]`)].map((tab) =>
        tab.getBoundingClientRect(),
      )
      const index = rects.filter((rect) => rect.left + rect.width / 2 < hit.x).length
      const at = box.leaf.tabs.indexOf(id)
      if (own && (index === at || index === at + 1)) return null
      const kept = leafOf(blocks, box.leaf.id)?.tabs ?? box.leaf.tabs
      const before = box.leaf.tabs[index]
      const edge =
        index < rects.length ? (rects[index] as DOMRect).left - 2 : (rects.at(-1)?.right ?? frame.left + box.x + 4) + 2
      return {
        drop: { kind: "tab", leaf: box.leaf.id, index: before ? kept.indexOf(before) : kept.length },
        show: { x: edge - frame.left - 1, y: box.y + 6, w: 2, h: BLOCK_HEAD_PX - 12 },
        mark: true,
      }
    }
    const drop = dropAt(box, BLOCK_HEAD_PX, x, y)
    if (drop.kind === "tab") return own ? null : { drop, show: under(box), mark: false }
    if (own && box.leaf.tabs.length === 1) return null
    return { drop, show: dropBox(box, drop), mark: false }
  }
  const settle = () => {
    setDrag(null)
    blockBusy.set(null)
  }
  const lifting = drag !== null
  useEffect(() => (lifting ? () => blockBusy.set(null) : undefined), [lifting])

  const before = useRef(new Map<string, Box>())
  useLayoutEffect(() => {
    const el = host.current
    const was = before.current
    const now = new Map<string, Box>(boxes.leaves.map((box) => [box.leaf.id, box]))
    before.current = now
    if (!el || !size || was.size === 0 || now.size === 0) return
    if (was.size === now.size && [...now.keys()].every((id) => was.has(id))) return
    slideLayout()
    if (reducedMotion()) return
    for (const [id, box] of now) {
      const parts = [...el.querySelectorAll<HTMLElement>(`[data-block-of="${id}"]`)]
      const old = was.get(id)
      if (!old) {
        const dx = (box.x + box.w / 2 - size.w / 2) / size.w
        const dy = (box.y + box.h / 2 - size.h / 2) / size.h
        const from = Math.abs(dx) >= Math.abs(dy) ? `${Math.sign(dx) * 14}px 0` : `0 ${Math.sign(dy) * 14}px`
        for (const part of parts)
          arrive(part, { opacity: "0", translate: from }, { opacity: "1", translate: "0 0" }, 200)
        continue
      }
      if (box.w <= old.w + 1 && box.h <= old.h + 1) continue
      for (const part of parts) arrive(part, { opacity: "0.2" }, { opacity: "1" }, 160)
    }
  })

  const focus = (leaf: string) => {
    const shown = boxes.leaves.find((box) => box.leaf.id === leaf)?.leaf.active
    editBlocks(task.id, (now) => focusLeaf(now, (shown ? leafWith(now, shown)?.id : undefined) ?? leaf))
    const item = shown ? byId.get(shown) : undefined
    if (item) selectItem(model, task, item)
  }
  const pick = (id: string) => {
    editBlocks(task.id, (now) => activate(now, id))
    const item = byId.get(id)
    if (item) selectItem(model, task, item)
  }
  const stay = useRef(focus)
  stay.current = focus
  useEffect(() => {
    if (!active) return
    const entered = () => {
      const body = document.activeElement?.closest<HTMLElement>("[data-block-of]")
      if (body?.dataset.blockOf && host.current?.contains(body)) stay.current(body.dataset.blockOf)
    }
    window.addEventListener("blur", entered)
    return () => window.removeEventListener("blur", entered)
  }, [active, host])
  const lifted = drag ? byId.get(drag.id) : undefined
  const filesOpen = byId.has("files")
  const several = items.filter((item) => item.kind === "chat").length > 1

  return (
    <DndContext
      sensors={sensors}
      {...POINTER_DRAG}
      autoScroll={false}
      onDragStart={(e) => {
        setDrag({ id: String(e.active.id), aim: null })
        blockBusy.set("drag")
      }}
      onDragMove={(e) => {
        if (!drag) return
        const aim = aimAt(hitOf(e), drag.id)
        if (JSON.stringify(aim) !== JSON.stringify(drag.aim)) setDrag({ id: drag.id, aim })
      }}
      onDragEnd={(e) => {
        const aim = drag ? aimAt(releaseOf(e), drag.id) : null
        if (drag && aim) editBlocks(task.id, (now) => applyDrop(now, drag.id, aim.drop))
        settle()
      }}
      onDragCancel={settle}
    >
      <div
        ref={host}
        className={active ? `${BLOCKS} ${busy ? "is-busy" : ""}` : "hidden"}
        style={ink ? ({ "--task-ink": ink } as CSSProperties) : undefined}
        data-blocks={active ? boxes.leaves.length : undefined}
        data-blocks-folded={folded && active ? "" : undefined}
        data-blocks-kept={active ? undefined : task.id}
        aria-hidden={!active || undefined}
      >
        {boxes.leaves.map((box) => (
          <BlockHead
            key={box.leaf.id}
            model={model}
            task={task}
            tabs={tabs}
            leaf={box.leaf}
            items={byId}
            style={px({ x: box.x, y: box.y, w: box.w, h: BLOCK_HEAD_PX })}
            lifted={drag?.id ?? null}
            focused={box.leaf.id === focusedLeaf}
            several={boxes.leaves.length > 1 || !!zoomed}
            zoomed={seen.zoom ?? null}
            corner={box.leaf.id === corner ? mainId : null}
            home={box === mainBox ? fronts : null}
            drawn={drawnLeaves}
            width={box.w}
            lead={box.x === 0 && box.y === 0}
            trail={box.y === 0 && !!size && box.x + box.w >= size.w - 1}
            onPick={pick}
            onFocus={() => focus(box.leaf.id)}
          />
        ))}
        {order.current.map((id) => {
          const item = byId.get(id) as BlockItem
          const box = boxOf.get(id) ?? (item.optional ? boxOf.get(id.replace(/^term:/, "chat:")) : undefined)
          const shown = !!box && box.leaf.active === id
          const at = box ? under(box) : last.current.get(id)
          if (at) last.current.set(id, at)
          const side = homeOf(item) === "side"
          return (
            <section
              key={id}
              data-block-body={id}
              data-kind={kindOf(item)}
              data-block-of={shown ? box.leaf.id : undefined}
              data-block-focused={shown && box.leaf.id === focusedLeaf ? "" : undefined}
              data-tp-region={side ? "panel" : undefined}
              data-align-scope=""
              aria-hidden={!shown || undefined}
              className={blockBodyClass(shown, side)}
              style={at ? px(at) : undefined}
              onMouseDownCapture={shown ? () => focus(box.leaf.id) : undefined}
              onFocusCapture={shown && box.leaf.id !== focusedLeaf ? () => focus(box.leaf.id) : undefined}
            >
              <BlockBody
                model={model}
                task={task}
                item={item}
                shown={shown}
                focused={shown && box.leaf.id === focusedLeaf}
                away={!active}
                own={several}
                restored={first.current?.has(id) ?? false}
                filesOpen={filesOpen}
              />
            </section>
          )
        })}
        {mainBox && !isConversation(task) && (
          <div className={BLOCK_WAVE} style={px(under(mainBox))}>
            <DitherWave key={task.id} id={task.id} createdAt={task.createdAt} />
          </div>
        )}
        {dividers.map((box) => (
          <Divider key={`${box.path.join(".")}:${box.index}`} taskId={task.id} box={box} />
        ))}
        {drag?.aim && (
          <div
            className={drag.aim.mark ? BLOCK_DROP_MARK : BLOCK_DROP}
            style={px(drag.aim.show)}
            data-block-drop={drag.aim.drop.kind}
          >
            {drag.aim.drop.kind !== "tab" && <span className={BLOCK_DROP_TAB} />}
          </div>
        )}
      </div>
      <DragOverlay dropAnimation={null}>
        {lifted && (
          <div className={BLOCK_CHIP}>
            <Icon name={lifted.icon} />
            <span className="min-w-0 truncate">{lifted.label}</span>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
})
