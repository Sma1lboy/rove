import { useDraggable } from "@dnd-kit/core"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { iconButton } from "@sma1lboy/rove-ui/recipes.ts"
import { type CSSProperties, useEffect, useRef } from "react"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { chatsAsBot } from "../bots/bots.ts"
import { newTab } from "../browser/browser-tabs.ts"
import { t } from "../i18n/index.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { columnOf } from "../panels/panel-model.ts"
import { editBrowserColumn, keptPanel, parkedBrowserOf, showPanel } from "../panels/panel-state.ts"
import { sessionTabMenu } from "../rail/row-actions.tsx"
import { openingTabs } from "../sessions/tabs/opening-tabs.ts"
import { newChatHere, openTab } from "../sessions/task-dialogs.tsx"
import { useStore } from "../store.ts"
import { type MenuItem, menuUnder, openMenu, toast } from "../ui.ts"
import {
  BLOCK_HEAD,
  BLOCK_HEAD_END,
  BLOCK_TABS,
  BLOCK_TAB_LABEL,
  BLOCK_TAB_LABEL_OVER,
  blockTabClass,
  blockTabCloseClass,
} from "../ui/shell/blocks.ts"
import { type BlockItem, closeItem } from "./block-items.tsx"
import { BlockLauncher, BlockMore, launchRoom } from "./block-launcher.tsx"
import { type Edge, type Leaf, closeLeaf, leafWith, moveTab, place, splitOff, zoom } from "./block-model.ts"
import { editBlocks } from "./block-state.ts"
import { wishFor } from "./block-wish.ts"

function openItems(
  model: AppModel,
  task: TaskRow,
  tabs: readonly TabRow[],
  leaf: Leaf,
  items: ReadonlyMap<string, BlockItem>,
): MenuItem[] {
  const out: MenuItem[] = []
  if (!chatsAsBot(task)) {
    if (tabs.some((tab) => tab.kind === "engine"))
      out.push({
        label: t("menu.newChat"),
        section: "open",
        run: () => {
          wishFor((tab) => tab.startsWith("chat:"), leaf.id)
          void newChatHere(model, task.id, leaf.id)
        },
      })
    out.push({
      label: t("panel.blockNewTerminal"),
      section: "open",
      run: () => {
        wishFor((tab) => tab.startsWith("term:"), leaf.id)
        void openTab(model, task.id, { kind: "shell", leaf: leaf.id }).catch((e) => toast(requestErrorText(e), "error"))
      },
    })
  }
  out.push({
    label: t("panel.blockPage"),
    section: "open",
    run: () => {
      const open = columnOf(keptPanel(task.id), "browser")
      const parked = parkedBrowserOf(task.id)
      if (!open) showPanel(task.id, "browser")
      if (open || parked) editBrowserColumn(task.id, newTab)
      const col = columnOf(keptPanel(task.id), "browser")
      if (col?.kind === "browser") wishFor((tab) => tab === `page:${col.active}`, leaf.id)
    },
  })
  for (const item of items.values()) {
    if (!item.optional || leaf.tabs.includes(item.id)) continue
    out.push({
      label: item.label,
      section: "show",
      run: () =>
        editBlocks(task.id, (blocks) =>
          leafWith(blocks, item.id) ? moveTab(blocks, item.id, leaf.id) : place(blocks, item.id, { leaf: leaf.id }),
        ),
    })
  }
  return out
}

const splitItems = (taskId: string, leaf: Leaf, tab: string): MenuItem[] =>
  leaf.tabs.length < 2
    ? []
    : (["right", "down"] as const satisfies readonly Edge[]).map((edge) => ({
        label: t(edge === "right" ? "panel.blockSplitRight" : "panel.blockSplitDown"),
        section: "split",
        run: () => editBlocks(taskId, (blocks) => splitOff(blocks, tab, leaf.id, edge)),
      }))

function moveItems(taskId: string, leaf: Leaf, tab: string): MenuItem[] {
  const shown = leaf.tabs.indexOf(tab)
  const step = (by: number) => () =>
    editBlocks(taskId, (blocks) => {
      const kept = leafWith(blocks, tab)
      return kept ? moveTab(blocks, tab, kept.id, Math.max(0, kept.tabs.indexOf(tab) + by)) : blocks
    })
  return [
    ...(shown > 0 ? [{ label: t("panel.moveLeft"), section: "move", run: step(-1) }] : []),
    ...(shown < leaf.tabs.length - 1 ? [{ label: t("panel.moveRight"), section: "move", run: step(2) }] : []),
  ]
}

function tabItems(
  model: AppModel,
  task: TaskRow,
  leaf: Leaf,
  item: BlockItem,
  items: ReadonlyMap<string, BlockItem>,
): MenuItem[] {
  const out = [...moveItems(task.id, leaf, item.id), ...splitItems(task.id, leaf, item.id)]
  if (item.tab && !item.optional) return [...out, ...sessionTabMenu(model, task, item.tab, false)]
  if (item.closable) out.push({ label: t("panel.close"), section: "close", run: () => closeItem(model, task, item) })
  const others = leaf.tabs.flatMap((id) =>
    id !== item.id && items.get(id)?.closable ? [items.get(id) as BlockItem] : [],
  )
  if (others.length > 0)
    out.push({
      label: t("panel.closeOthers"),
      section: "close",
      run: () => {
        for (const other of others) closeItem(model, task, other)
      },
    })
  return out
}

function Tab(props: {
  model: AppModel
  task: TaskRow
  leaf: Leaf
  item: BlockItem
  items: ReadonlyMap<string, BlockItem>
  active: boolean
  focused: boolean
  lifted: boolean
  onPick: () => void
}) {
  const { model, task, leaf, item } = props
  const grip = useDraggable({ id: item.id })
  const el = useRef<HTMLDivElement | null>(null)
  const count = leaf.tabs.length
  useEffect(() => {
    if (props.active && count) el.current?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [props.active, count])
  return (
    <div
      role="presentation"
      ref={(node) => {
        el.current = node
        grip.setNodeRef(node)
      }}
      data-block-tab={item.id}
      className={blockTabClass({ active: props.active, focused: props.focused, lifted: props.lifted })}
      title={item.hint}
      {...grip.listeners}
      onMouseDown={(e) => {
        if (e.button === 1) e.preventDefault()
        else grip.listeners?.onMouseDown?.(e)
      }}
      onAuxClick={(e) => {
        if (e.button !== 1 || !item.closable) return
        e.preventDefault()
        closeItem(model, task, item)
      }}
      onClick={props.onPick}
      onContextMenu={(e) => openMenu(e, tabItems(model, task, leaf, item, props.items))}
    >
      <Icon name={item.icon} />
      <button
        type="button"
        role="tab"
        aria-selected={props.active}
        className={`${BLOCK_TAB_LABEL} ${props.active || !item.closable ? "" : BLOCK_TAB_LABEL_OVER}`}
      >
        {item.label}
      </button>
      {item.closable && (
        <button
          type="button"
          className={blockTabCloseClass(props.active)}
          aria-label={t("panel.close")}
          tabIndex={-1}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            closeItem(model, task, item)
          }}
        >
          <Mark is="close" />
        </button>
      )}
    </div>
  )
}

export function BlockHead(props: {
  model: AppModel
  task: TaskRow
  tabs: readonly TabRow[]
  leaf: Leaf
  items: ReadonlyMap<string, BlockItem>
  style: CSSProperties
  lifted: string | null
  focused: boolean
  several: boolean
  zoomed: string | null
  corner: string | null
  home: ReadonlySet<string> | null
  drawn: ReadonlySet<string>
  width: number
  lead: boolean
  trail: boolean
  onPick: (id: string) => void
  onFocus: () => void
}) {
  const { model, task, leaf, items, focused, several } = props
  const zoomed = props.zoomed === leaf.id
  const flip = (to: string | null) => editBlocks(task.id, (blocks) => zoom(blocks, to))
  const shown = leaf.tabs.flatMap((id) => items.get(id) ?? [])
  const active = leaf.active ? items.get(leaf.active) : undefined
  const closable = shown.filter((item) => item.closable)
  const more: MenuItem[] = [
    ...(active ? splitItems(task.id, leaf, active.id) : []),
    ...(several
      ? [
          {
            label: zoomed ? t("panel.blockUnzoom") : t("panel.blockZoom"),
            section: "split",
            run: () => flip(zoomed ? null : leaf.id),
          },
        ]
      : []),
    ...(closable.length > 0
      ? [
          {
            label: t("panel.blockCloseAll"),
            section: "close",
            run: () => {
              for (const item of closable) if (!item.optional) closeItem(model, task, item)
              editBlocks(task.id, (blocks) => closeLeaf(blocks, leaf.id, (id) => !items.get(id)?.optional))
            },
          },
        ]
      : []),
  ]
  const adds = openItems(model, task, props.tabs, leaf, items)
  const only = adds.length === 1 ? adds[0] : undefined
  const add = only ? only.label : t("panel.blockOpen")
  const opening = (useStore(openingTabs)[task.id] ?? []).filter(
    (one) => one.leaf === leaf.id || ((!one.leaf || !props.drawn.has(one.leaf)) && props.home !== null),
  )
  return (
    <div
      className={BLOCK_HEAD}
      style={props.style}
      data-block-head={leaf.id}
      data-block-of={leaf.id}
      data-lead={props.lead ? "" : undefined}
      data-trail={props.trail ? "" : undefined}
      data-align-controls=""
      onMouseDownCapture={props.onFocus}
      onDoubleClick={(e) => {
        if (e.target === e.currentTarget && several) flip(zoomed ? null : leaf.id)
      }}
    >
      <div className={BLOCK_TABS} role="tablist" aria-label={t("panel.blockTabs")}>
        {shown.map((item) => (
          <Tab
            key={item.id}
            model={model}
            task={task}
            leaf={leaf}
            item={item}
            items={items}
            active={item.id === leaf.active}
            focused={focused}
            lifted={props.lifted === item.id}
            onPick={() => props.onPick(item.id)}
          />
        ))}
        {opening.map((one) => (
          <span
            key={one.key}
            aria-busy="true"
            className={`${blockTabClass({ active: false, focused, lifted: false })} opacity-60`}
          >
            <span className={BLOCK_TAB_LABEL}>{one.kind === "shell" ? t("menu.newShell") : t("menu.newChat")}</span>
            <Dots />
          </span>
        ))}
      </div>
      <Button
        variant="icon"
        title={add}
        aria-label={add}
        aria-haspopup={only ? undefined : "menu"}
        data-block-add={leaf.id}
        onClick={(e) => (only ? only.run?.() : menuUnder(e.currentTarget, adds))}
      >
        <Icon name="add" />
      </Button>
      <span className={BLOCK_HEAD_END}>
        {props.home ? (
          <BlockLauncher
            model={model}
            task={task}
            tabs={props.tabs}
            leaf={leaf.id}
            items={items}
            shown={props.home}
            room={launchRoom(props.width, shown.length, props.corner !== null)}
            more={more}
          />
        ) : (
          <BlockMore leaf={leaf.id} items={more} />
        )}
        {props.corner !== null && (
          <Button
            variant="row"
            className={iconButton({ on: props.zoomed !== null })}
            title={props.zoomed ? t("panel.blockUnzoom") : t("panel.blockSolo")}
            aria-label={props.zoomed ? t("panel.blockUnzoom") : t("panel.blockSolo")}
            aria-pressed={props.zoomed !== null}
            data-block-corner=""
            onClick={() => flip(props.zoomed ? null : props.corner)}
          >
            <Icon name="layout-sidebar-right" size="md" />
          </Button>
        )}
      </span>
    </div>
  )
}
