import type { ReactNode } from "react"
import type { AppModel } from "../model.ts"
import { SandboxConnector, type SandboxStatus } from "./settings-sandbox-connector.tsx"

export type E2bStatus = SandboxStatus

export function E2bConnector({ model, example }: { model: AppModel; example?: ReactNode }) {
  return <SandboxConnector model={model} example={example} provider="e2b" />
}
