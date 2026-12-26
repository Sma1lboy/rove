import type { ReactNode } from "react"
import type { AppModel } from "../model.ts"
import { SandboxConnector, type SandboxStatus } from "../settings/settings-sandbox-connector.tsx"

export type DaytonaStatus = SandboxStatus

export function DaytonaConnector({ model, example }: { model: AppModel; example?: ReactNode }) {
  return <SandboxConnector model={model} example={example} provider="daytona" />
}
