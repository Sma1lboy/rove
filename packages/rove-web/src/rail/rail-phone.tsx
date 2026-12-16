import type { ThemePackageManifest } from "@sma1lboy/rove-core/theme/package/index.ts"
import { type ReactNode, memo, useEffect, useState } from "react"
import { BotAvatar } from "../bot-avatar.tsx"
import { botLine, botMood, freshBots, isBot } from "../bots/bots.ts"
import type { Hello } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { lastReply, remember, useRemembered } from "../lib/remembered.ts"
import { openComputers } from "../machines/computers-dialog.tsx"
import { nameCurrentComputer } from "../machines/computers.ts"
import { CloudMark } from "../machines/machines-view.tsx"
import type { AppModel } from "../model.ts"
import { useCopy, useReload } from "../mods/pages-kit.ts"
import { relayed } from "../relay/relay-transport.ts"
import { PrChip } from "../review/pr-chip.tsx"
import { type RoutinesReply, routineNeedsYou } from "../routines/routines-data.ts"
import { useMode } from "../sessions/task-colors.ts"
import { listReturns, openPage, openSessions } from "../shell/layout.ts"
import { DOWN_GRACE_MS, useDownFor } from "../shell/status-bar.tsx"
import { useSelector, useStore } from "../store.ts"
import { ThemeSlot } from "../theme-package/declarative.tsx"
import { useActiveThemePackage } from "../theme-package/runtime.ts"
import { BOT_AVATAR_LAND, BOT_AVATAR_ROW } from "../ui/bot.ts"
import { EngineIcon } from "../ui/engine-icon.tsx"
import { Mark } from "../ui/glyph.tsx"
import { Icon } from "../ui/icon.tsx"
import { ComputerSwitch, ExtensionsButton, PhoneGroupHead, PhoneStatusRow, RoutinesButton } from "../ui/phone-rows.tsx"
import { CHILD_INDENT, guideClass, projectHead } from "../ui/rail.ts"
import { SHEET_LIST, SHEET_SEP, Sheet, SheetRow } from "../ui/sheet.tsx"
import { StatusGlyph } from "../ui/status-orb.tsx"
import { SwipeRow } from "../ui/swipe-row.tsx"
import { extPages, lastExtPage, modPane, rememberExtPage, sessionLine2 } from "./phone-rows.ts"
import { openArchive } from "./rail-archive.tsx"
import { agentless } from "./rail-glyphs.ts"
import { BotLineText, BotUnread, groupSlotData, rowSlotData, sameRailRowProps } from "./rail-row.tsx"
import { openViewMenu } from "./rail-sort.ts"
import type { RailRowProps } from "./rail-view.tsx"
import { BOTS_KEY } from "./rail.ts"

function PhoneRowThemedSlot({
  props,
  manifest,
  fallback,
}: {
  props: RailRowProps
  manifest: ThemePackageManifest
  fallback: ReactNode
}) {
  const mode = useMode()
  return <ThemeSlot slot="phone.row" data={rowSlotData(props, manifest, mode)} fallback={fallback} />
}

function PhoneRailRowInner(props: RailRowProps) {
  useLocale()
  const { row } = props
  const returns = useStore(listReturns)
  const pack = useActiveThemePackage()
  if (row.kind === "project" || row.kind === "state") {
    const bots = row.id === `project:${BOTS_KEY}`
    const repo = row.kind === "project" && !row.noProject ? row.repo : undefined
    const section = row.kind === "state" && row.parent !== undefined
    const head = (
      <h2
        className={`${projectHead({ moving: props.moving, dragging: false, grab: false, section })} narrow:mb-0`}
        onContextMenu={props.onMenu}
        {...props.place}
      >
        <PhoneGroupHead
          label={row.label}
          onOpen={bots ? () => openPage("bots") : repo ? () => openSessions(repo) : undefined}
          collapsed={!!props.collapsed}
          foldLabel={t(props.collapsed ? "rail.expandGroup" : "rail.collapseGroup", { name: row.label })}
          onToggle={props.onClick}
          view={
            section
              ? undefined
              : {
                  label: t("rail.view.title"),
                  onClick: (e) => openViewMenu(e, row.kind === "project" ? row.id : undefined),
                }
          }
          add={props.onNewTask ? { label: t(bots ? "bots.add" : "rail.newTask"), onClick: props.onNewTask } : undefined}
          addGroup={props.onNewGroup ? { label: t("bots.newGroup"), onClick: props.onNewGroup } : undefined}
        />
      </h2>
    )
    if (!pack?.manifest.slots?.["phone.groupHeader"]) return head
    return <ThemeSlot slot="phone.groupHeader" data={groupSlotData(props)} fallback={head} />
  }
  const task = row.task
  const line = sessionLine2(task)
  const status = row.fold?.collapsed ? props.rollup : task.rowStatus
  const bot = isBot(task)
  const fresh = useSelector(freshBots, (ids) => ids.has(task.id))
  const action = botMood(task, props.asks, status)
  const said = bot ? botLine(task, props.asks, status) : null
  const native = (
    <PhoneStatusRow
      lead={
        props.guides && (
          <span className={CHILD_INDENT} aria-hidden="true">
            {props.guides.map((guide, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity
              <span key={i} className={guideClass(guide)} />
            ))}
          </span>
        )
      }
      mark={
        bot ? (
          <BotAvatar
            task={task}
            action={action}
            className={fresh ? `${BOT_AVATAR_ROW} ${BOT_AVATAR_LAND}` : BOT_AVATAR_ROW}
          />
        ) : (
          <EngineIcon icon={props.engineIcon} name={task.engine?.name} blank={agentless(task, props.tabs)} />
        )
      }
      title={row.attempt ?? task.label}
      dim={props.stale}
      flash={props.selected ? returns : 0}
      line2={
        <>
          {said && (
            <BotLineText
              line={said}
              className="min-w-0 truncate"
              onAsks={props.asks && props.onAsks ? () => props.onAsks?.(task.id) : undefined}
            />
          )}
          {props.repo && <span className="max-w-24 flex-none truncate text-subtle">{props.repo}</span>}
          {line.branch && <span className="min-w-0 truncate font-mono">{line.branch}</span>}
          {line.behind && <span className="flex-none tabular-nums">{line.behind}</span>}
          {row.fold?.collapsed && <span className="flex-none text-subtle">+{row.fold.count}</span>}
          {task.pinned && !bot && <Mark is="pin" className="text-subtle" />}
          {props.cloud && <CloudMark label={props.cloud} />}
        </>
      }
      trail={<PrChip tasks={props.prTasks ?? [task]} sheet />}
      status={said ? said.unread && <BotUnread /> : <StatusGlyph status={status} />}
      onClick={props.onClick}
      onContextMenu={props.onMenu}
      {...props.place}
    />
  )
  const button = pack?.manifest.slots?.["phone.row"] ? (
    <PhoneRowThemedSlot props={props} manifest={pack.manifest} fallback={native} />
  ) : (
    native
  )
  return props.swipe ? (
    <SwipeRow left={props.swipe.left} right={props.swipe.right} ground="paper">
      {button}
    </SwipeRow>
  ) : (
    button
  )
}

export const PhoneRailRow = memo(PhoneRailRowInner, sameRailRowProps)

export function PhoneRailNote({ model }: { model: AppModel }) {
  useLocale()
  const conn = useStore(model.client.conn)
  if (!useDownFor(model.client, DOWN_GRACE_MS)) return null
  return (
    <div className="relative z-1 h-0">
      <p
        className="absolute inset-x-0 top-0 m-0 truncate bg-paper px-4 pb-2 font-sans text-meta text-muted-foreground"
        data-rail-note
      >
        {t(conn.state === "retrying" ? "rail.reconnecting" : "status.connecting")}
      </p>
    </div>
  )
}

const ROUTINES_POLL_MS = 30_000

export function PhoneRoutines({ model }: { model: AppModel }) {
  const { nav } = useCopy()
  const c = model.client
  const [tick] = useReload(ROUTINES_POLL_MS)
  const reply = useRemembered<RoutinesReply>(c, "routine.list", undefined, { cue: tick }).value ?? null
  const count = (reply?.automations ?? []).filter((routine) => routineNeedsYou(reply, routine.id)).length
  return <RoutinesButton label={nav.automations} count={count} onClick={() => openPage("routines")} />
}

export function PhoneExtensions({ model }: { model: AppModel }) {
  const { nav } = useCopy()
  const [open, setOpen] = useState(false)
  const last = useStore(lastExtPage)
  const pages = extPages(useStore(model.installedMods), useStore(model.mods), nav)
  const ordered = [...pages].sort((a, b) => Number(b.id === last) - Number(a.id === last))
  const title = t("rail.extensions")
  return (
    <>
      <ExtensionsButton label={title} onClick={() => setOpen(true)} />
      {open && (
        <Sheet label={title} title={title} onClose={() => setOpen(false)}>
          {(close) => (
            <div className={SHEET_LIST}>
              <SheetRow
                onClick={() => {
                  close()
                  openArchive(model, [])
                }}
              >
                {t("menu.archiveTitle")}
              </SheetRow>
              {ordered.map((entry) => (
                <SheetRow
                  key={entry.id}
                  data-ext-row={entry.id}
                  onClick={() => {
                    close()
                    rememberExtPage(entry)
                    openPage(entry.page)
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                  <span className="flex-none font-mono text-meta text-subtle">
                    {entry.id === last ? t("rail.lastOpened") : entry.note}
                  </span>
                </SheetRow>
              ))}
              {ordered.length > 0 && <hr className={SHEET_SEP} />}
              <SheetRow
                data-ext-row="add"
                onClick={() => {
                  close()
                  modPane.set(null)
                  openPage("mods")
                }}
              >
                <span className="grid size-4 flex-none place-items-center text-primary" aria-hidden="true">
                  <Icon name="apps" size="md" />
                </span>
                <span className="min-w-0 flex-1 truncate">{t("rail.addExtension")}</span>
              </SheetRow>
            </div>
          )}
        </Sheet>
      )}
    </>
  )
}

function iosShell(): { postMessage(body: string): void } | undefined {
  return Reflect.get(globalThis, "webkit")?.messageHandlers?.shell
}

export function PhoneComputer({ model }: { model: AppModel }) {
  useLocale()
  const live = useStore(model.client.conn).hello
  const hello = live ?? lastReply<Hello>(model, "hello")
  const host = hello ? (hello.name ?? hello.host.replace(/\.(local|lan|home|localdomain)$/i, "")) : undefined
  const shell = iosShell()
  useEffect(() => {
    if (live) remember(model, "hello", undefined, live)
  }, [model, live])
  useEffect(() => {
    if (host) shell?.postMessage(`host:${host}`)
    if (host && relayed) nameCurrentComputer(host)
  }, [host, shell])
  if (!shell && !relayed && !hello?.relay) return null
  return (
    <ComputerSwitch
      name={host ?? t("rail.computer")}
      label={t("rail.switchComputer")}
      onClick={() => (shell ? shell.postMessage("computers") : openComputers(model))}
    />
  )
}
