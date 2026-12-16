import { useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { approveProxyPort } from "../browser/local-proxy-client.ts"
import { t, useLocale } from "../i18n/index.ts"
import { everyVisible } from "../lib/every-visible.ts"
import type { AppModel } from "../model.ts"
import { openBrowser } from "../panels/panel-state.ts"
import { useStore } from "../store.ts"
import { Button } from "../ui/button.tsx"

export interface PagePort {
  readonly port: number
  readonly url: string
  readonly command: string
}

const POLL_MS = 5000

function samePorts(a: readonly PagePort[], b: readonly PagePort[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.port !== b[i]?.port || a[i]?.url !== b[i]?.url || a[i]?.command !== b[i]?.command) return false
  }
  return true
}

export function usePagePorts(model: AppModel, taskId: string): PagePort[] {
  const [ports, setPorts] = useState<PagePort[]>([])
  useEffect(() => {
    setPorts([])
    let live = true
    const read = () =>
      model.client.request<{ ports: PagePort[] }>("browser.ports", { taskId }).then(
        (res) => live && setPorts((prev) => (samePorts(prev, res.ports) ? prev : res.ports)),
        () => {},
      )
    void read()
    const stop = everyVisible(POLL_MS, () => void read())
    return () => {
      live = false
      stop()
    }
  }, [model, taskId])
  return ports
}

export function PortsStrip({ model, task }: { model: AppModel; task: TaskRow }) {
  useLocale()
  const taskId = task.id
  const hostKey = useStore(model.client.conn).hello?.host
  const ports = usePagePorts(model, taskId)
  if (ports.length === 0) return null

  return (
    <div className="flex flex-wrap justify-end gap-x-3.5 gap-y-1 px-2 pb-2 font-mono text-meta whitespace-nowrap">
      {ports.map((p) => (
        <Button
          key={p.port}
          onClick={() => {
            approveProxyPort(p.port, hostKey)
            openBrowser(taskId, p.url)
          }}
        >
          {t("files.openPort", { port: p.port })}
        </Button>
      ))}
    </div>
  )
}
