import type { en as tasksEn } from "@sma1lboy/rove-core/i18n/messages/tasks.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useEffect } from "react"
import { locale, t, useLocale } from "../i18n/index.ts"
import { everyVisible } from "../lib/every-visible.ts"
import { lastReply, requestRemembered, useLastReply } from "../lib/remembered.ts"
import { hideTip, showTip } from "../lib/tooltip.ts"
import type { AppModel } from "../model.ts"
import { capital } from "../mods/pages-kit.ts"
import type { NavRow } from "../rail/rail.ts"
import { tc } from "../shell/tui-copy.ts"
import { useStore } from "../store.ts"
import { CLOUD_MARK } from "../ui/rail/rail.ts"
import { REMOTE_NOTICE } from "../ui/shell/shell.ts"
import { useStartSandbox } from "./machine-work.ts"

export interface MachineRow {
  readonly alias: string
  readonly hostLabel: string
  readonly address?: string
  readonly state: "connecting" | "online" | "offline" | "unsupported" | "mismatch"
  readonly version: string | null
  readonly reason?: string | null
  readonly behind?: boolean
  readonly sandbox?: boolean
  readonly sandboxProvider?: string
  readonly relay?: boolean
  readonly closeFailed?: string
  readonly keptUntil?: string
}

const POLL_MS = 10_000
const NO_MACHINES: readonly MachineRow[] = []

export const sandboxReady = (model: AppModel, provider: string): boolean =>
  lastReply<{ sandboxes?: string[] }>(model, "machines.list")?.sandboxes?.includes(provider) === true

export const e2bReady = (model: AppModel): boolean => sandboxReady(model, "e2b")

export const daytonaReady = (model: AppModel): boolean => sandboxReady(model, "daytona")

export function machineLabel(row: MachineRow, words: (typeof tasksEn)["machine"]): string {
  const name = row.hostLabel || row.alias
  if (row.state === "online") return row.version ? `${name} · v${row.version}` : name
  const word = row.keptUntil ? t("machines.stopped") : words[row.state]
  if (row.state === "mismatch") return row.version ? `${name} · ⚠ v${row.version} (${word})` : `${name} · ⚠ ${word}`
  return `${name} · ${word}`
}

export function machineStatus(row: MachineRow, words: (typeof tasksEn)["machine"]): string {
  if (row.state === "online") return row.version ? `v${row.version}` : ""
  return row.keptUntil ? capital(t("machines.stopped")) : capital(words[row.state])
}

export function remoteLabel(
  alias: string,
  row: MachineRow | undefined,
  words: (typeof tasksEn)["machine"],
  fallback = alias,
): string {
  const host = row?.hostLabel && row.hostLabel !== alias ? ` (${row.hostLabel})` : ""
  const on = words.runsOn.replace("{host}", row ? `${alias}${host}` : fallback)
  if (!row || row.state === "online") return on
  const full = machineLabel(row, words)
  return `${on}${full.slice((row.hostLabel || row.alias).length)}`
}

export function rowCloud(
  row: NavRow,
  machines: readonly MachineRow[],
  words: (typeof tasksEn)["machine"],
): string | null {
  if (row.kind !== "task") return null
  const alias = row.machine ?? row.task.workspaceOn
  if (alias === undefined) return null
  return remoteLabel(
    alias,
    machines.find((m) => m.alias === alias),
    words,
    row.task.machine?.label,
  )
}

export function CloudMark({ label, onOpen }: { label: string; onOpen?: () => void }) {
  return (
    <span
      className={CLOUD_MARK}
      data-cloud
      role="img"
      aria-label={label}
      onPointerEnter={(e) => {
        if (e.pointerType === "touch") return
        onOpen?.()
        showTip(e.currentTarget, label, "right")
      }}
      onPointerLeave={hideTip}
    >
      <Icon name="cloud" />
    </span>
  )
}

export function stoppedNote(row: MachineRow | undefined): string | null {
  if (!row?.keptUntil) return null
  const time = new Date(row.keptUntil).toLocaleString(locale.get(), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
  return t("machines.sandboxStopped", { time })
}

export function RemoteNotice(props: { model: AppModel; host: string; alias: string; onMachines: () => void }) {
  const { model, host, alias, onMachines } = props
  useLocale()
  const rows = useMachines(model)
  const stopped = stoppedNote(rows.find((row) => row.alias === alias))
  const sandbox = useStartSandbox(model, alias)
  return (
    <div className={REMOTE_NOTICE}>
      <p className="text-muted-foreground">{tc("tasks", "machine.filesElsewhere", { host })}</p>
      <p className="text-muted-foreground">
        {(sandbox.busy && sandbox.note) || (stopped ?? tc("tasks", "machine.filesHint", { host }))}
      </p>
      <div className="flex gap-2">
        {stopped && (
          <Button hit="tight" tone="primary" busy={sandbox.busy} onClick={sandbox.start}>
            {t("machines.startSandbox")}
          </Button>
        )}
        <Button hit="tight" onClick={onMachines}>
          {t("machines.open")}
        </Button>
      </div>
      {!sandbox.busy && sandbox.note && <p className="text-muted-foreground">{sandbox.note}</p>}
    </div>
  )
}

export function useMachines(model: AppModel): readonly MachineRow[] {
  const conn = useStore(model.client.conn)
  const remote = useStore(model.remote)
  const rows = useLastReply<{ machines: MachineRow[] }>(model, "machines.list")?.machines ?? NO_MACHINES
  const reachability = [...new Set(remote.map((task) => `${task.machine?.id}:${task.machine?.stale ?? false}`))].join()
  // biome-ignore lint/correctness/useExhaustiveDependencies: reachability is a refetch trigger the body doesn't read
  useEffect(() => {
    if (conn.state !== "open") return
    const load = () =>
      requestRemembered(model, "machines.list").then(
        () => {},
        () => {},
      )
    void load()
    return everyVisible(POLL_MS, load)
  }, [model.client, conn.state, reachability])
  return rows
}
