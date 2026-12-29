import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ContextWedge } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { iconButton } from "@sma1lboy/rove-ui/recipes.ts"
import { memo, useCallback, useRef } from "react"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { inviteBot } from "../bots/bot-group-dialog.tsx"
import { canGroup } from "../bots/bot-groups.ts"
import { chatsAsBot } from "../bots/bots.ts"
import { mainChatOf, startConversation } from "../bots/conversations/conversations.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { ICONS } from "../panels/panel-icons.ts"
import { panelUnreadKey, usePanelUnreadSet } from "../panels/panel-marks.ts"
import type { PanelKind } from "../panels/panel-model.ts"
import { closePanelColumn, hideBrowser, showPanel } from "../panels/panel-state.ts"
import { canShare, openShare } from "../relay/share/share-button.tsx"
import { showsView } from "../review/code-home.ts"
import { pinMenu } from "../spaces/pinned/pin-menu.ts"
import { pins } from "../spaces/pinned/pins.ts"
import { spacesOf } from "../spaces/space-list.ts"
import { useSelector, useStore } from "../store.ts"
import { useContextPercent } from "../transcript/context/context-percent.ts"
import { type MenuItem, menu } from "../ui.ts"
import { ICON_BUTTON_DOT } from "../ui/shell/panel.ts"
import type { BlockItem } from "./block-items.tsx"

const VIEWS = ["bot", "quota", "files", "diff", "browser"] as const satisfies readonly PanelKind[]
const FOLDS_FIRST = ["share", "invite", "quota", "bot", "diff", "browser", "files", "new"]
const ONE: Readonly<Record<string, IconName>> = { zoom: "maximize", pin: "layout-navbar", close: "close" }
const SLOT = 30
const TAB_ROOM = 104

interface Launch {
  readonly key: string
  readonly label: string
  readonly icon: IconName
  readonly on?: boolean
  readonly ring?: number
  readonly unread?: PanelKind
  readonly popup?: true
  readonly run: () => void
}

export const launchRoom = (width: number, tabs: number, corner: boolean): number =>
  Math.max(0, Math.floor((width - 76 - Math.min(tabs, 3) * TAB_ROOM - (corner ? SLOT : 0)) / SLOT))

export function menuAtEnd(button: Element, items: readonly MenuItem[]): void {
  const box = button.getBoundingClientRect()
  menu.set({ x: box.left, y: box.bottom + 2, right: box.right, items, target: button, fromKeyboard: true })
}

function folded(list: readonly Launch[], room: number, more: number): ReadonlySet<string> {
  const over = list.length - room
  if (over <= 0 || (over === 1 && more === 0)) return new Set()
  return new Set(FOLDS_FIRST.filter((key) => list.some((one) => one.key === key)).slice(0, over))
}

export function BlockMore(props: {
  leaf: string
  items: readonly MenuItem[]
  unread?: PanelKind | undefined
  pinned?: boolean
}) {
  const [only] = props.items
  if (!only) return null
  const one = props.items.length === 1 && !only.children ? ONE[only.section ?? ""] : undefined
  const pins = props.items.some((item) => item.section === "pin") ? "" : undefined
  if (one) {
    const pin = only.section === "pin"
    const on = pin && props.pinned === true
    return (
      <Button
        variant="row"
        className={iconButton({ on })}
        title={only.label}
        aria-label={only.label}
        aria-pressed={pin ? on : undefined}
        data-block-one={props.leaf}
        data-spaces-open={pins}
        onClick={() => only.run?.()}
      >
        <Icon name={one} size="md" />
      </Button>
    )
  }
  return (
    <Button
      variant="row"
      className={iconButton()}
      title={t("panel.blockMenu")}
      aria-label={t("panel.blockMenu")}
      aria-haspopup="menu"
      data-block-more={props.leaf}
      data-spaces-open={pins}
      onClick={(e) => menuAtEnd(e.currentTarget, props.items)}
    >
      <Icon name="more" size="md" />
      {props.unread && <span className={ICON_BUTTON_DOT} data-panel-unread={props.unread} aria-hidden="true" />}
    </Button>
  )
}

type Shown = Omit<Launch, "run">

const SAME: readonly (keyof Shown)[] = ["key", "label", "icon", "on", "ring", "unread", "popup"]

const LaunchButton = memo(
  function LaunchButton({ one, press }: { one: Shown; press: (key: string) => void }) {
    const label = one.unread ? `${one.label} · ${t("panel.blockNews")}` : one.label
    return (
      <Button
        variant="row"
        className={iconButton(one.on ? { on: true } : {})}
        title={label}
        aria-label={label}
        aria-pressed={one.on}
        aria-haspopup={one.popup ? "dialog" : undefined}
        data-block-launch={one.key}
        data-share-open={one.key === "share" ? "" : undefined}
        onClick={() => press(one.key)}
      >
        {one.ring === undefined ? <Icon name={one.icon} size="md" /> : <ContextWedge percent={one.ring} />}
        {one.unread && (
          <span
            className={ICON_BUTTON_DOT}
            data-panel-unread={one.unread}
            data-browser-unread={one.unread === "browser" ? "" : undefined}
            aria-hidden="true"
          />
        )}
      </Button>
    )
  },
  (was, now) => was.press === now.press && SAME.every((key) => was.one[key] === now.one[key]),
)

export function BlockLauncher(props: {
  model: AppModel
  task: TaskRow
  tabs: readonly TabRow[]
  leaf: string
  items: ReadonlyMap<string, BlockItem>
  shown: ReadonlySet<string>
  room: number
  more: readonly MenuItem[]
}) {
  const { model, task, items, shown } = props
  useStore(spacesOf(model.client))
  const pinned = task.id in useStore(pins)
  const pin = pinMenu(model, task)
  const more = pin ? [...props.more, { ...pin, section: "pin" }] : props.more
  const unread = usePanelUnreadSet()
  const bot = chatsAsBot(task)
  const mainChat = useSelector(model.tasks, (payload) => (bot ? mainChatOf(payload?.tasks ?? [], task) : undefined))
  const picked = useSelector(model.selection, (now) => (now.taskId === task.id ? now.tabId : null))
  const engines = props.tabs.filter((tab) => tab.kind === "engine")
  const engine = (engines.find((tab) => tab.id === picked) ?? engines[0])?.id ?? null
  const percent = useContextPercent(model, task.id, engine, engine && task.tabStatus?.[engine]?.kind)
  const list: Launch[] = []
  if (bot && !task.machine)
    list.push({
      key: "new",
      label: t("bots.newConversation"),
      icon: "message-plus",
      run: () => startConversation(model, task),
    })
  for (const kind of VIEWS) {
    if (!showsView(task, kind) || (bot ? kind === "quota" : kind === "bot")) continue
    const on =
      kind === "browser"
        ? [...items.values()].some((item) => item.kind === "page" && !item.parked && shown.has(item.id))
        : shown.has(kind)
    const ring = kind === "quota" && percent !== null ? percent : undefined
    list.push({
      key: kind,
      label: ring === undefined ? t(`panel.${kind}`) : t("chatbar.context", { percent: Math.round(ring) }),
      icon: ICONS[kind],
      on,
      ...(ring === undefined ? {} : { ring }),
      ...(unread.has(panelUnreadKey(task.id, kind)) ? { unread: kind } : {}),
      run: () => {
        if (!on) showPanel(task.id, kind)
        else if (kind === "browser") hideBrowser(task.id)
        else closePanelColumn(task.id, kind)
      },
    })
  }
  const group = mainChat ?? task
  if (bot && canGroup(group))
    list.push({
      key: "invite",
      label: t("bots.addToGroup"),
      icon: "users-plus",
      popup: true,
      run: () => inviteBot(model, group),
    })
  if (canShare(task))
    list.push({
      key: "share",
      label: t("guest.menuShare"),
      icon: "share",
      popup: true,
      run: () => openShare(model, task),
    })
  const away = folded(list, props.room, more.length)
  const tucked = list.filter((one) => away.has(one.key))
  const runs = useRef(list)
  runs.current = list
  const press = useCallback((key: string) => runs.current.find((one) => one.key === key)?.run(), [])
  return (
    <>
      {list.map((one) => (away.has(one.key) ? null : <LaunchButton key={one.key} one={one} press={press} />))}
      <BlockMore
        leaf={props.leaf}
        unread={tucked.find((one) => one.unread)?.unread}
        pinned={pinned}
        items={[
          ...tucked.map((one) => ({
            label: one.label,
            section: "launch",
            ...(one.unread ? { note: t("panel.blockNews") } : {}),
            ...(one.on ? { checked: true } : {}),
            run: one.run,
          })),
          ...more,
        ]}
      />
    </>
  )
}
