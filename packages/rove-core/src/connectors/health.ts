import type {
  ConnectorFault,
  ConnectorHealth,
  ConnectorHealthMap,
} from "@sma1lboy/rove-daemon/daemon/contracts/connector-health.ts"

export type { ConnectorFault, ConnectorHealth, ConnectorHealthMap }

export interface ConnectorHealthTracker {
  starting(): void
  receiving(): void
  failed(fault: ConnectorFault, graceMs?: number): void
  clear(): void
}

export const NO_HEALTH_TRACKER: ConnectorHealthTracker = {
  starting() {},
  receiving() {},
  failed() {},
  clear() {},
}

export function trackConnectorHealth(
  report: (health: ConnectorHealth | null) => void,
  defaultGraceMs: number,
): ConnectorHealthTracker {
  let shown: ConnectorHealth | null = null
  let fault: ConnectorFault | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const show = (next: ConnectorHealth | null): void => {
    if (JSON.stringify(next) === JSON.stringify(shown)) return
    shown = next
    report(next)
  }
  const settle = (): void => {
    if (timer) clearTimeout(timer)
    timer = null
    fault = null
  }
  const showFault = (): void => {
    const now = fault
    settle()
    if (now) show({ state: "down", fault: now })
  }

  return {
    starting() {
      if (!shown) show({ state: "starting" })
    },
    receiving() {
      settle()
      show({ state: "receiving" })
    },
    failed(next, graceMs = defaultGraceMs) {
      fault = next
      if (shown?.state === "down" || graceMs <= 0) return showFault()
      if (timer) return
      timer = setTimeout(showFault, graceMs)
      timer.unref?.()
    },
    clear() {
      settle()
      show(null)
    },
  }
}

export function connectorHealthIn(id: string, map: ConnectorHealthMap | null | undefined): ConnectorHealth {
  if (!map) return { state: "down", fault: "daemon" }
  return map[id] ?? { state: "starting" }
}

type Translate = (key: string, params?: Record<string, string | number>) => string

const CONNECT_COMMAND: Readonly<Record<string, string>> = { lark: "rove lark connect", weixin: "rove weixin login" }
const SIGN_IN_COMMAND: Readonly<Record<string, string>> = { ...CONNECT_COMMAND, lark: "lark-cli config init" }

export function connectorSetUpText(id: string, t: Translate): string {
  return t("connectors.notSetUp", { command: CONNECT_COMMAND[id] ?? `rove ${id}` })
}

export function connectorHealthText(
  id: string,
  health: ConnectorHealth,
  t: Translate,
): { readonly state: string; readonly fix?: string } {
  return {
    state: t(`connectors.state.${health.state}`),
    ...(health.state === "down"
      ? {
          fix: t(`connectors.fix.${health.fault}`, {
            app: t(`connectors.app.${id}`),
            command: SIGN_IN_COMMAND[id] ?? `rove ${id}`,
          }),
        }
      : {}),
  }
}
