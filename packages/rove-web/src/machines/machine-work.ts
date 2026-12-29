import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { toast } from "../ui.ts"
import { useConnect } from "./machine-connect.tsx"
import { removalLines } from "./machines-overview.ts"
import type { MachineRow } from "./machines-view.tsx"

export const errText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const reload = (model: AppModel) => requestRemembered(model, "machines.list").catch(() => {})

type UpdateReply =
  | { ok: true; result: { from: string | null; to: string | null; changed: boolean } }
  | { ok: false; message: string }

export function useStartSandbox(model: AppModel, alias: string) {
  const [state, setState] = useState<{ busy: boolean; note?: string }>({ busy: false })
  const start = () => {
    setState({ busy: true, note: t("machines.startingSandbox") })
    /* act-ok: 3 sandbox start shows busy */
    model.client.request("machines.sandboxStart", { machine: alias }).then(
      () => void reload(model).then(() => setState({ busy: false })),
      (err: unknown) => setState({ busy: false, note: t("machines.startSandboxFailed", { message: errText(err) }) }),
    )
  }
  return { ...state, start }
}

export function useMachineWork(model: AppModel, row: MachineRow) {
  const name = row.hostLabel || row.alias
  const connect = useConnect(model)
  const [update, setUpdate] = useState<{ busy: boolean; note?: string }>({ busy: false })
  const [closing, setClosing] = useState<"ask" | "busy" | null>(null)
  const closeSandbox = () => {
    setClosing("busy")
    /* act-ok: 3 sandbox close shows busy */
    model.client.request("machines.sandboxClose", { machine: row.alias }).then(
      () => void reload(model),
      (err: unknown) => {
        setClosing(null)
        setUpdate({ busy: false, note: t("machines.closeFailed", { message: errText(err) }) })
      },
    )
  }
  const runUpdate = () => {
    setUpdate({ busy: true })
    /* act-ok: 3 machine update shows busy */
    model.client.request<UpdateReply>("machines.update", { machine: row.alias }).then(
      (out) =>
        setUpdate({
          busy: false,
          note: !out.ok
            ? t("machines.updateFailed", { message: out.message })
            : t(out.result.changed ? "machines.updated" : "machines.upToDate", {
                from: out.result.from ?? "?",
                to: out.result.to ?? "?",
              }),
        }),
      (err: unknown) => setUpdate({ busy: false, note: t("machines.updateFailed", { message: errText(err) }) }),
    )
  }
  const starting = useStartSandbox(model, row.alias)
  const stopped = row.keptUntil !== undefined
  const connected = connect.state?.step?.step === "added"
  const down = row.address !== undefined && (row.state === "offline" || row.state === "unsupported")
  return {
    name,
    connect,
    connected,
    checkable: stopped ? !starting.busy : down && (!connect.state || connected),
    checkLabel: stopped ? "machines.startSandbox" : "machines.checkAgain",
    check: stopped ? starting.start : () => connect.start(row.address ?? name, { machine: row.alias }),
    starting,
    update,
    runUpdate,
    closing,
    setClosing,
    closeSandbox,
  }
}

export function useSandbox(model: AppModel, provider: "e2b" | "daytona" = "e2b") {
  const [state, setState] = useState<{ busy: boolean; note?: string }>({ busy: false })
  const open = () => {
    setState({
      busy: true,
      note: t(provider === "daytona" ? "machines.openingSandboxDaytona" : "machines.openingSandbox"),
    })
    /* act-ok: 3 sandbox open shows busy */
    model.client.request("machines.sandboxNew", { provider }).then(
      () => {
        setState({ busy: false })
        void reload(model)
      },
      (err: unknown) => setState({ busy: false, note: t("machines.sandboxFailed", { message: errText(err) }) }),
    )
  }
  return { ...state, open }
}

export function useRename(model: AppModel, row: MachineRow, onDone: () => void) {
  const [name, setName] = useState(row.hostLabel || row.alias)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const save = async () => {
    if (busy) return
    setBusy(true)
    try {
      /* act-ok: 3 rename dialog has busy */
      await model.client.request("machines.rename", { machine: row.alias, name: name.trim() })
      await reload(model)
      onDone()
    } catch (err) {
      setBusy(false)
      setError(t("machines.renameFailed", { message: errText(err) }))
    }
  }
  return { name, setName, busy, error, save }
}

export function useRemoval(model: AppModel, row: MachineRow, tasks: readonly TaskRow[], onDone: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const machine = row.hostLabel || row.alias
  const remove = async () => {
    setBusy(true)
    setError("")
    try {
      /* act-ok: 3 machine action has busy */
      const out = await model.client.request<{ toldHost?: boolean }>("machines.remove", { machine: row.alias })
      toast(t(out.toldHost === false ? "machines.removedUntold" : "machines.removed", { machine }))
      await reload(model)
      onDone()
    } catch (err) {
      setBusy(false)
      setError(t("machines.removeFailed", { message: errText(err) }))
    }
  }
  return {
    busy,
    error,
    remove,
    title: t("machines.removeTitle", { machine }),
    body: removalLines(tasks, row.alias)
      .map(([key, count]) => t(key, { machine, count }))
      .join(" "),
  }
}
