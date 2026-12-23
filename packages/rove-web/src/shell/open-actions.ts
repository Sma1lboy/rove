import type { ComponentType, ReactNode } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../model.ts"
import type { SettingsSection } from "../settings/settings-sections.ts"
import type { TranscriptShow } from "../transcript/transcript-parts.tsx"

export type TranscriptViewComponent = ComponentType<{
  model: AppModel
  task: TaskRow
  active: boolean
  show?: TranscriptShow
  footer?: ReactNode
}>

export interface OpenActions {
  readonly openSettings: (model: AppModel, section?: SettingsSection, focus?: string) => void
  readonly preloadSettings: () => void
  readonly openNewChannel: (model: AppModel) => void
  readonly openInbox: (model: AppModel, botId?: string) => void
  readonly openClaimDialog: (model: AppModel, link: string, taskId?: string) => void
  readonly openCommandPalette: (model: AppModel) => void
  readonly openQuickOpen: (model: AppModel, taskId: string) => void
  readonly TranscriptView: TranscriptViewComponent
}

let actions: OpenActions | null = null

export function registerOpenActions(next: OpenActions): void {
  actions = next
}

export function openSettings(model: AppModel, section?: SettingsSection, focus?: string): void {
  actions?.openSettings(model, section, focus)
}

export function preloadSettings(): void {
  actions?.preloadSettings()
}

export function openNewChannel(model: AppModel): void {
  actions?.openNewChannel(model)
}

export function openInbox(model: AppModel, botId?: string): void {
  actions?.openInbox(model, botId)
}

export function openClaimDialog(model: AppModel, link: string, taskId?: string): void {
  actions?.openClaimDialog(model, link, taskId)
}

export function openCommandPalette(model: AppModel): void {
  actions?.openCommandPalette(model)
}

export function openQuickOpen(model: AppModel, taskId: string): void {
  actions?.openQuickOpen(model, taskId)
}

export function getTranscriptView(): TranscriptViewComponent | null {
  return actions?.TranscriptView ?? null
}
