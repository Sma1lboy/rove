/** The session list as a phone draws it: two-line rows with a status mark, group headers with a + (a long press opens their actions), and the line under the wordmark. */

import { useEffect, useState } from "react"
import { t, useLocale } from "./i18n/index.ts"
import { listReturns, openPage } from "./layout.ts"
import { CloudMark } from "./machines-view.tsx"
import type { AppModel } from "./model.ts"
import { useCopy, useReload } from "./pages-kit.ts"
import { extPages, lastExtPage, rememberExtPage, sessionLine2 } from "./phone-rows.ts"
import { PrChip } from "./pr-chip.tsx"
import { agentless } from "./rail-glyphs.ts"
import { groupSlotData, rowSlotData } from "./rail-row.tsx"
import type { RailRowProps } from "./rail-view.tsx"
import { lastReply, requestRemembered } from "./remembered.ts"
import { type RoutinesReply, routineNeedsYou } from "./routines-data.ts"
import { SettingsDialog } from "./settings-view.tsx"
import { PHONE_DOWN_GRACE_MS, useDownFor } from "./status-bar.tsx"
import { useStore } from "./store.ts"
import { useMode } from "./task-colors.ts"
import { ThemeSlot } from "./theme-package/declarative.tsx"
import { useActiveThemePackage } from "./theme-package/runtime.ts"
import { dialog } from "./ui.ts"
import { EngineIcon } from "./ui/engine-icon.tsx"
import { ComputerSwitch, ExtensionsButton, PhoneGroupHead, PhoneStatusRow, RoutinesButton } from "./ui/phone-rows.tsx"
import { CHILD_INDENT, guideClass, projectHead } from "./ui/rail.ts"
import { SHEET_LIST, SHEET_SEP, Sheet, SheetRow } from "./ui/sheet.tsx"
import { StatusDots } from "./ui/status-dots.tsx"
import { SwipeRow } from "./ui/swipe-row.tsx"

export function PhoneRailRow(props: RailRowProps) {
  const { row } = props
  const returns = useStore(listReturns)
  const pack = useActiveThemePackage()
  const mode = useMode()
  if (row.kind === "project" || row.kind === "state") {
    const head = (
      <h2
        className={`${projectHead({ moving: props.moving, dragging: false, grab: false })} narrow:mb-0`}
        onContextMenu={props.onMenu}
        {...props.place}
      >
        <PhoneGroupHead
          label={row.label}
          collapsed={!!props.collapsed}
          foldLabel={t(props.collapsed ? "rail.expandGroup" : "rail.collapseGroup", { name: row.label })}
          onToggle={props.onClick}
          add={props.onNewTask ? { label: t("rail.newTask"), onClick: props.onNewTask } : undefined}
        />
      </h2>
    )
    return <ThemeSlot slot="phone.groupHeader" data={groupSlotData(props)} fallback={head} />
  }
  const task = row.task
  const line = sessionLine2(task)
  const status = row.fold?.collapsed ? props.rollup : task.rowStatus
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
      mark={<EngineIcon icon={props.engineIcon} name={task.engine?.name} blank={agentless(task, props.tabs)} />}
      title={row.attempt ?? task.label}
      dim={props.stale}
      flash={props.selected ? returns : 0}
      line2={
        <>
          {props.repo && <span className="max-w-24 flex-none truncate text-subtle">{props.repo}</span>}
          {line.branch && <span className="min-w-0 truncate">{line.branch}</span>}
          {line.behind && <span className="flex-none tabular-nums">{line.behind}</span>}
          {row.fold?.collapsed && <span className="flex-none text-subtle">+{row.fold.count}</span>}
          {task.pinned && <span className="flex-none text-subtle">▴</span>}
          {props.cloud && <CloudMark label={props.cloud} />}
        </>
      }
      trail={<PrChip tasks={props.prTasks ?? [task]} sheet />}
      status={<StatusDots status={status} />}
      onClick={props.onClick}
      onContextMenu={props.onMenu}
      {...props.place}
    />
  )
  // A package's row keeps the swipe actions: they wrap whatever is drawn.
  const button = <ThemeSlot slot="phone.row" data={rowSlotData(props, pack?.manifest, mode)} fallback={native} />
  return props.swipe ? (
    <SwipeRow left={props.swipe.left} right={props.swipe.right} ground="paper">
      {button}
    </SwipeRow>
  ) : (
    button
  )
}

/**
 * Under the wordmark once the page has been unable to reach the computer for a while; the computer's name is in
 * Settings → About. It floats over the list's top rather than pushing it down.
 */
export function PhoneRailNote({ model }: { model: AppModel }) {
  useLocale()
  const conn = useStore(model.client.conn)
  if (!useDownFor(model.client, PHONE_DOWN_GRACE_MS)) return null
  return (
    <div className="relative z-1 h-0">
      <p
        className="absolute inset-x-0 top-0 m-0 truncate bg-paper px-4 pb-2 font-sans text-meta text-muted"
        data-rail-note
      >
        {t(conn.state === "retrying" ? "rail.reconnecting" : "status.connecting")}
      </p>
    </div>
  )
}

/** A routine's last run can change with no task changing, so the count is read again this often. */
const ROUTINES_POLL_MS = 30_000

/** Top right of the list, left of Extensions: Routines, with how many need you. */
export function PhoneRoutines({ model }: { model: AppModel }) {
  const { nav } = useCopy()
  const c = model.client
  const [tick] = useReload(ROUTINES_POLL_MS)
  const [reply, setReply] = useState(() => lastReply<RoutinesReply>(c, "routine.list") ?? null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: tick is a trigger the body doesn't read
  useEffect(() => {
    let live = true
    const read = () =>
      requestRemembered<RoutinesReply>(c, "routine.list")
        .then((res) => live && setReply(res))
        .catch(() => {})
    // Runs now when the socket is up, and on every (re)connect: the list mounts before it is.
    const off = c.onOpen(read)
    return () => {
      live = false
      off()
    }
  }, [c, tick])
  const count = (reply?.automations ?? []).filter((routine) => routineNeedsYou(reply, routine.id)).length
  return <RoutinesButton label={nav.automations} count={count} onClick={() => openPage("routines")} />
}

/**
 * Top right of the list: a sheet of the pages extensions add, the one opened last first, then the way to add one.
 * Shown with none installed too: the sheet is then that one row.
 */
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
                  dialog.set(<SettingsDialog model={model} section="plugins" />)
                }}
              >
                <span className="w-4 flex-none text-center text-accent">+</span>
                <span className="min-w-0 flex-1 truncate">{t("rail.addExtension")}</span>
              </SheetRow>
            </div>
          )}
        </Sheet>
      )}
    </>
  )
}

/** The iPhone app's shell channel (`WebShellView.swift`): `computers` opens its list, `host:<name>` names this one. */
function iosShell(): { postMessage(body: string): void } | undefined {
  return Reflect.get(globalThis, "webkit")?.messageHandlers?.shell
}

/** Beside the wordmark, in the iPhone app only: which computer this is, and the way to another. */
export function PhoneComputer({ model }: { model: AppModel }) {
  useLocale()
  const hello = useStore(model.client.conn).hello
  // An older bridge sends only the network name: `Mac.lan` reads as `Mac`.
  const host = hello ? (hello.name ?? hello.host.replace(/\.(local|lan|home|localdomain)$/i, "")) : undefined
  const shell = iosShell()
  useEffect(() => {
    if (host) shell?.postMessage(`host:${host}`)
  }, [host, shell])
  if (!shell) return null
  return (
    <ComputerSwitch
      name={host ?? t("rail.computer")}
      label={t("rail.switchComputer")}
      onClick={() => shell.postMessage("computers")}
    />
  )
}
