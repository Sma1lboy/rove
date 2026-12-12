import { lazy } from "react"
import { isNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { prefsStore } from "./prefs.ts"
import { railFolded } from "./rail-layout.ts"
import { FIRST_SECTION, type SettingsSection } from "./settings-sections.ts"
import { dialog, dismissSessionAction, settingsAt } from "./ui.ts"
import { requireChunk } from "./version-reload.ts"

const loadSettings = () => requireChunk(import("./lazy-settings.tsx"))
const loadPages = () => requireChunk(import("./lazy-pages.tsx"))
const loadPanels = () => requireChunk(import("./lazy-panels.tsx"))
const loadInbox = () => requireChunk(import("./inbox-view.tsx"))
const loadNewSession = () => requireChunk(import("./new-session-page.tsx"))

export function preloadSettings(): void {
  void loadSettings().catch(() => {})
}

export const SettingsPaneBody = lazy(() => loadSettings().then((m) => ({ default: m.SettingsPaneBody })))
export const SettingsSearchPane = lazy(() => loadSettings().then((m) => ({ default: m.SettingsSearchPane })))
export const SettingsDialog = lazy(() => loadSettings().then((m) => ({ default: m.SettingsDialog })))
export const ConnectorsView = lazy(() => loadSettings().then((m) => ({ default: m.ConnectorsView })))
export const InboxDialog = lazy(() => loadInbox().then((m) => ({ default: m.InboxDialog })))
export const NewSessionView = lazy(() => loadNewSession().then((m) => ({ default: m.NewSessionView })))
export const CompareView = lazy(() => loadPages().then((m) => ({ default: m.CompareView })))
export const IssuesView = lazy(() => loadPages().then((m) => ({ default: m.IssuesView })))
export const KanbanView = lazy(() => loadPages().then((m) => ({ default: m.KanbanView })))
export const ModsView = lazy(() => loadPages().then((m) => ({ default: m.ModsView })))
export const RoutinesView = lazy(() => loadPages().then((m) => ({ default: m.RoutinesView })))
export const BotsView = lazy(() => loadPages().then((m) => ({ default: m.BotsView })))
export const SessionsView = lazy(() => loadPages().then((m) => ({ default: m.SessionsView })))
export const UpdateView = lazy(() => loadPages().then((m) => ({ default: m.UpdateView })))
export const UsageView = lazy(() => loadPages().then((m) => ({ default: m.UsageView })))
export const WorktreesView = lazy(() => loadPages().then((m) => ({ default: m.WorktreesView })))
export const BrowserView = lazy(() => loadPanels().then((m) => ({ default: m.BrowserView })))
export const PreviewHost = lazy(() => loadPanels().then((m) => ({ default: m.PreviewHost })))
export const TranscriptView = lazy(() => loadPanels().then((m) => ({ default: m.TranscriptView })))
export const FilesView = lazy(() => loadPanels().then((m) => ({ default: m.FilesView })))
export const ContextView = lazy(() => loadPanels().then((m) => ({ default: m.ContextView })))
export const ArchivedPane = lazy(() => loadPanels().then((m) => ({ default: m.ArchivedPane })))
export const ExternalMessage = lazy(() => loadPanels().then((m) => ({ default: m.ExternalMessage })))

export function openSettings(model: AppModel, section?: SettingsSection, focus?: string): void {
  dismissSessionAction()
  preloadSettings()
  if (isNarrow() || prefsStore.get().prefs.settingsStyle === "window") {
    settingsAt.set(null)
    dialog.set(<SettingsDialog model={model} section={section} focus={focus} />)
    return
  }
  if (railFolded.get()) railFolded.set(false)
  settingsAt.set({ section: section ?? settingsAt.get()?.section ?? FIRST_SECTION, focus })
}
