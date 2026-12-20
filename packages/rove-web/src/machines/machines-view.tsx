import type { en as tasksEn } from "@sma1lboy/rove-core/i18n/messages/tasks.ts"
import { useEffect, useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { everyVisible } from "../lib/every-visible.ts"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import { hideTip, showTip } from "../lib/tooltip.ts"
import type { AppModel } from "../model.ts"
import type { NavRow } from "../rail/rail.ts"
import { tc } from "../shell/tui-copy.ts"
import { useStore } from "../store.ts"
import { Button } from "../ui/button.tsx"
import { Icon } from "../ui/icon.tsx"
import { CLOUD_MARK } from "../ui/rail.ts"
import { REMOTE_NOTICE } from "../ui/shell.ts"

export interface MachineRow {
  readonly alias: string
  readonly hostLabel: string
  readonly state: "connecting" | "online" | "offline" | "unsupported" | "mismatch"
  readonly version: string | null
  readonly reason?: string | null
  readonly behind?: boolean
  readonly sandbox?: boolean
  /** Paired through the Rove relay: no SSH, so its sessions' agents always run there. */
  readonly relay?: boolean
  readonly closeFailed?: string
}

const POLL_MS = 10_000

export const e2bReady = (model: AppModel): boolean =>
  lastReply<{ sandboxes?: string[] }>(model, "machines.list")?.sandboxes?.includes("e2b") === true

export function machineLabel(row: MachineRow, words: (typeof tasksEn)["machine"]): string {
  const name = row.hostLabel || row.alias
  if (row.state === "online") return row.version ? `${name} · v${row.version}` : name
  const word = words[row.state]
  if (row.state === "mismatch") return row.version ? `${name} · ⚠ v${row.version} (${word})` : `${name} · ⚠ ${word}`
  return `${name} · ${word}`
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

export function RemoteNotice({ host, onMachines }: { host: string; onMachines: () => void }) {
  useLocale()
  return (
    <div className={REMOTE_NOTICE}>
      <p className="text-muted-foreground">{tc("tasks", "machine.filesElsewhere", { host })}</p>
      <p className="text-muted-foreground">{tc("tasks", "machine.filesHint", { host })}</p>
      <div>
        <Button hit="tight" onClick={onMachines}>
          {t("machines.open")}
        </Button>
      </div>
    </div>
  )
}

export function useMachines(model: AppModel): readonly MachineRow[] {
  const conn = useStore(model.client.conn)
  const remote = useStore(model.remote)
  const [rows, setRows] = useState<readonly MachineRow[]>(
    () => lastReply<{ machines: MachineRow[] }>(model, "machines.list")?.machines ?? [],
  )
  const reachability = [...new Set(remote.map((task) => `${task.machine?.id}:${task.machine?.stale ?? false}`))].join()
  // biome-ignore lint/correctness/useExhaustiveDependencies: reachability is a refetch trigger the body doesn't read
  useEffect(() => {
    if (conn.state !== "open") return
    let live = true
    const load = () =>
      requestRemembered<{ machines: MachineRow[] }>(model, "machines.list").then(
        (r) => live && setRows(r.machines),
        () => {},
      )
    void load()
    const stop = everyVisible(POLL_MS, load)
    return () => {
      live = false
      stop()
    }
  }, [model.client, conn.state, reachability])
  return rows
}
