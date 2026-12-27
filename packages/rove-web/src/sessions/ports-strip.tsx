import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { approveProxyPort } from "../browser/preview/approved-ports.ts"
import { portHome } from "../browser/preview/port-home.ts"
import { t, useLocale } from "../i18n/index.ts"
import { everyVisible } from "../lib/every-visible.ts"
import type { AppModel } from "../model.ts"
import { openBrowser } from "../panels/panel-state.ts"
import { useStore } from "../store.ts"
import { PaneLine } from "../ui/shell/pane.tsx"

export interface PagePort {
  readonly port: number
  readonly url: string
  readonly command: string
}

export const PAGE_PORTS_POLL_MS = 15_000

const inFlight = new Map<string, Promise<PagePort[]>>()

function fetchPagePorts(model: AppModel, taskId: string): Promise<PagePort[]> {
  const pending = inFlight.get(taskId)
  if (pending) return pending
  const job = model.client
    .request<{ ports: PagePort[] }>("browser.ports", { taskId })
    .then((res) => res.ports)
    .finally(() => {
      if (inFlight.get(taskId) === job) inFlight.delete(taskId)
    })
  inFlight.set(taskId, job)
  return job
}

function samePorts(a: readonly PagePort[], b: readonly PagePort[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.port !== b[i]?.port || a[i]?.url !== b[i]?.url || a[i]?.command !== b[i]?.command) return false
  }
  return true
}

function canPollPorts(): boolean {
  if (typeof document === "undefined") return true
  if (document.visibilityState !== "visible") return false
  return typeof document.hasFocus !== "function" || document.hasFocus()
}

export function usePagePorts(model: AppModel, taskId: string, active = true): PagePort[] {
  const [ports, setPorts] = useState<PagePort[]>([])
  useEffect(() => {
    if (!active) return
    setPorts([])
    let live = true
    const read = () =>
      fetchPagePorts(model, taskId).then(
        (next) => live && setPorts((prev) => (samePorts(prev, next) ? prev : next)),
        () => {},
      )
    void read()
    const stop = everyVisible(PAGE_PORTS_POLL_MS, () => {
      if (canPollPorts()) void read()
    })
    const onFocus = () => {
      if (canPollPorts()) void read()
    }
    window.addEventListener("focus", onFocus)
    return () => {
      live = false
      stop()
      window.removeEventListener("focus", onFocus)
    }
  }, [model, taskId, active])
  return ports
}

export function PortsStrip({ model, task }: { model: AppModel; task: TaskRow }) {
  useLocale()
  const taskId = task.id
  const hostKey = useStore(model.client.conn).hello?.host
  const ports = usePagePorts(model, taskId)
  if (ports.length === 0) return null

  return (
    <div className="flex-none pb-2" onKeyDown={(e) => e.stopPropagation()}>
      {ports.map((p) => (
        <PaneLine
          key={p.port}
          lead={<Icon name="world" />}
          text={t("files.openPort", { port: p.port })}
          hint={p.command}
          onPress={() => {
            approveProxyPort(p.port, hostKey, portHome(task)?.machine)
            openBrowser(taskId, p.url)
          }}
        />
      ))}
    </div>
  )
}
