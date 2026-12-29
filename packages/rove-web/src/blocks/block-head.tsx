import { useDraggable } from "@dnd-kit/core"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ContextWedge } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type CSSProperties, type MouseEvent, useEffect, useRef } from "react"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { inviteBot } from "../bots/bot-group-dialog.tsx"
import { canGroup } from "../bots/bot-groups.ts"
import { chatsAsBot } from "../bots/bots.ts"
import { mainChatOf, startConversation } from "../bots/conversations/conversations.ts"
import { newTab } from "../browser/browser-tabs.ts"
import { t } from "../i18n/index.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { panelUnreadKey, usePanelUnreadSet } from "../panels/panel-marks.ts"
import { type PanelKind, columnOf } from "../panels/panel-model.ts"
import { editBrowserColumn, keptPanel, showPanel } from "../panels/panel-state.ts"
import { sessionTabMenu } from "../rail/row-actions.tsx"
import { ShareButton } from "../relay/share/share-button.tsx"
import { showsView } from "../review/code-home.ts"
import { openTab } from "../sessions/task-dialogs.tsx"
import { pinMenu } from "../spaces/pinned/pin-menu.ts"
import { useSelector } from "../store.ts"
import { useContextPercent } from "../transcript/context/context-percent.ts"
import { type MenuItem, menu, menuUnder, openMenu, toast } from "../ui.ts"
import {
  BLOCK_HEAD,
  BLOCK_HEAD_END,
  BLOCK_TABS,
  BLOCK_TAB_LABEL,
  BLOCK_TAB_LABEL_OVER,
  blockTabClass,
  blockTabCloseClass,
} from "../ui/shell/blocks.ts"
import { ICON_BUTTON_DOT } from "../ui/shell/panel.ts"
import { type BlockItem, closeItem, selectItem } from "./block-items.tsx"
import { type Edge, type Leaf, closeLeaf, leafWith, mainLeaf, moveTab, place, splitOff, zoom } from "./block-model.ts"
import { blocksOf, editBlocks } from "./block-state.ts"
import { wishFor } from "./block-wish.ts"

const VIEWS = ["files", "diff", "quota", "bot"] as const satisfies readonly PanelKind[]

function viewsOf(task: TaskRow): readonly PanelKind[] {
  const bot = chatsAsBot(task)
  return VIEWS.filter((kind) => showsView(task, kind) && (bot ? kind !== "quota" : kind !== "bot"))
}

function openView(taskId: string, kind: PanelKind, leaf: string | null): void {
  if (leaf) {
    wishFor((tab) => tab === kind, leaf)
    editBlocks(taskId, (blocks) => (leafWith(blocks, kind) ? moveTab(blocks, kind, leaf) : blocks))
  }
  showPanel(taskId, kind)
}

function openItems(
  model: AppModel,
  task: TaskRow,
  leaf: Leaf,
  items: ReadonlyMap<string, BlockItem>,
  unread: ReadonlySet<string>,
): MenuItem[] {
  const out: MenuItem[] = []
  const here = mainLeaf(blocksOf(task.id)).id === leaf.id ? null : leaf.id
  const pageHere = () => here && wishFor((tab) => tab.startsWith("page:"), here)
  if (!chatsAsBot(task))
    out.push({
      label: t("panel.blockNewTerminal"),
      section: "open",
      run: () => {
        wishFor((tab) => tab.startsWith("term:"), leaf.id)
        void openTab(model, task.id, { kind: "shell" }).catch((e) => toast(requestErrorText(e), "error"))
      },
    })
  const news = (kind: PanelKind): { note?: string } =>
    unread.has(panelUnreadKey(task.id, kind)) ? { note: t("panel.blockNews") } : {}
  const parked = [...items.values()].filter((item) => item.parked)
  for (const item of parked)
    out.push({
      label: item.label,
      ...news("browser"),
      section: "open",
      run: () => {
        pageHere()
        showPanel(task.id, "browser")
        selectItem(model, task, item)
      },
    })
  out.push({
    label: t("panel.blockPage"),
    section: "open",
    run: () => {
      pageHere()
      const open = columnOf(keptPanel(task.id), "browser")
      if (!open) showPanel(task.id, "browser")
      if (open || parked.length > 0) editBrowserColumn(task.id, newTab)
    },
  })
  for (const item of items.values()) {
    if (!item.optional || leaf.tabs.includes(item.id)) continue
    out.push({
      label: item.label,
      section: "open",
      run: () =>
        editBlocks(task.id, (blocks) =>
          leafWith(blocks, item.id) ? moveTab(blocks, item.id, leaf.id) : place(blocks, item.id, { leaf: leaf.id }),
        ),
    })
  }
  for (const kind of viewsOf(task))
    out.push({
      label: t(`panel.${kind}`),
      ...news(kind),
      section: "views",
      run: () => openView(task.id, kind, here),
    })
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

function menuAtEnd(button: Element, items: readonly MenuItem[]): void {
  const box = button.getBoundingClientRect()
  menu.set({ x: box.left, y: box.bottom + 2, right: box.right, items, target: button, fromKeyboard: true })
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

function ContextButton({ model, task, tabId }: { model: AppModel; task: TaskRow; tabId: string }) {
  const percent = useContextPercent(model, task.id, tabId, task.tabStatus?.[tabId]?.kind)
  if (percent === null || !showsView(task, "quota") || chatsAsBot(task)) return null
  const label = t("chatbar.context", { percent: Math.round(percent) })
  return (
    <Button
      variant="icon"
      title={label}
      aria-label={label}
      data-block-context=""
      onClick={() => showPanel(task.id, "quota")}
    >
      <ContextWedge percent={percent} />
    </Button>
  )
}

function BotButtons({ model, task }: { model: AppModel; task: TaskRow }) {
  const mainChat = useSelector(model.tasks, (payload) => mainChatOf(payload?.tasks ?? [], task)) ?? task
  return (
    <>
      {!task.machine && (
        <Button
          variant="icon"
          title={t("bots.newConversation")}
          aria-label={t("bots.newConversation")}
          onClick={() => startConversation(model, task)}
        >
          <Icon name="message-plus" />
        </Button>
      )}
      {canGroup(mainChat) && (
        <Button
          variant="icon"
          title={t("bots.addToGroup")}
          aria-label={t("bots.addToGroup")}
          aria-haspopup="dialog"
          onClick={() => inviteBot(model, mainChat)}
        >
          <Icon name="users-plus" />
        </Button>
      )}
    </>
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
  news: boolean
  lead: boolean
  trail: boolean
  onPick: (id: string) => void
  onFocus: () => void
}) {
  const { model, task, leaf, items, focused, several } = props
  const unread = usePanelUnreadSet()
  const kinds = props.news
    ? (["browser", "files", "diff"] as const).filter((kind) => unread.has(panelUnreadKey(task.id, kind)))
    : []
  const zoomed = props.zoomed === leaf.id
  const flip = (to: string | null) => editBlocks(task.id, (blocks) => zoom(blocks, to))
  const shown = leaf.tabs.flatMap((id) => items.get(id) ?? [])
  const active = leaf.active ? items.get(leaf.active) : undefined
  const chat = active?.kind === "chat" ? active : undefined
  const more = (e: MouseEvent) => {
    const closable = shown.filter((item) => item.closable)
    menuAtEnd(e.currentTarget, [
      ...(active ? splitItems(task.id, leaf, active.id) : []),
      ...(several
        ? [
            {
              label: zoomed ? t("panel.blockUnzoom") : t("panel.blockZoom"),
              section: "zoom",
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
      ...(chat ? [pinMenu(model, task)].flatMap((item) => item ?? []) : []),
    ])
  }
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
      </div>
      <Button
        variant="icon"
        title={t("panel.blockOpen")}
        aria-label={t("panel.blockOpen")}
        aria-haspopup="menu"
        data-block-add={leaf.id}
        onClick={(e) => menuUnder(e.currentTarget, openItems(model, task, leaf, items, unread))}
      >
        <Icon name="add" />
        {kinds[0] && (
          <span
            className={ICON_BUTTON_DOT}
            data-panel-unread={kinds[0]}
            data-browser-unread={kinds.includes("browser") ? "" : undefined}
            aria-hidden="true"
          />
        )}
      </Button>
      <span className={BLOCK_HEAD_END}>
        {chat && (
          <>
            {chatsAsBot(task) && <BotButtons model={model} task={task} />}
            <ContextButton model={model} task={task} tabId={chat.id.slice("chat:".length)} />
            <ShareButton model={model} task={task} />
          </>
        )}
        <Button
          variant="icon"
          title={t("panel.blockMenu")}
          aria-label={t("panel.blockMenu")}
          aria-haspopup="menu"
          data-block-more={leaf.id}
          onClick={more}
        >
          <Icon name="more" />
        </Button>
        {props.corner !== null && (
          <Button
            variant={props.zoomed === null ? "icon" : "iconOn"}
            title={props.zoomed ? t("panel.blockUnzoom") : t("panel.blockSolo")}
            aria-label={props.zoomed ? t("panel.blockUnzoom") : t("panel.blockSolo")}
            aria-pressed={props.zoomed !== null}
            data-block-corner=""
            onClick={() => flip(props.zoomed ? null : props.corner)}
          >
            <Icon name="layout-sidebar-right" />
          </Button>
        )}
      </span>
    </div>
  )
}
