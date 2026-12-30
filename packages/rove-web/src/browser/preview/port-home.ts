import { type Site, originOf } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import type { TaskRow } from "rove-bridge/protocol"

export interface PortHome {
  readonly taskId: string
  readonly machine: string
  readonly label: string
}

export function portHome(
  task: Pick<TaskRow, "id" | "machine" | "workspaceOn"> | null | undefined,
): PortHome | undefined {
  const machine = task?.machine?.id ?? task?.workspaceOn
  return task && machine ? { taskId: task.id, machine, label: task.machine?.label ?? machine } : undefined
}

export const askedOf = ({ host, port, tls }: Site, home: PortHome | undefined) => ({
  port,
  ...(host === "localhost" ? {} : { host }),
  ...(tls ? { tls } : {}),
  ...(home ? { taskId: home.taskId, machine: home.machine } : {}),
})

export const siteKey = (site: Site, home: PortHome | undefined): string => `${home?.machine ?? ""}\n${originOf(site)}`
