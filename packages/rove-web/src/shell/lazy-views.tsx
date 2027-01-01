import { type ComponentType, useEffect, useReducer, useState } from "react"
import { loadAhead, requireChunk } from "../lib/chunk-load.ts"
import type { AppModel } from "../model.ts"
import { railFolded } from "../rail/rail-layout.ts"
import { prefsStore } from "../settings/prefs.ts"
import { FIRST_SECTION, type SettingsSection } from "../settings/settings-sections.ts"
import { closeDialog, dialog, dismissSessionAction, inboxBot, settingsAt } from "../ui.ts"
import { isNarrow, openPage } from "./layout.ts"
import { registerOpenActions } from "./open-actions.ts"

interface Chunk<M> {
  mod?: M
  load(early?: boolean): Promise<void>
}

export function chunk<M>(importer: () => Promise<M | undefined>): Chunk<M> {
  let pending: Promise<M | undefined> | undefined
  const c: Chunk<M> = {
    load(early = false) {
      pending ??= importer().then(
        (m) => {
          c.mod = m
          return m
        },
        (e: unknown) => {
          pending = undefined
          throw e
        },
      )
      return (early ? loadAhead : requireChunk)(pending).then(() => {})
    },
  }
  return c
}

function useChunk<M>(c: Chunk<M>): { readonly error: unknown } | undefined {
  const [, loaded] = useReducer((n: number) => n + 1, 0)
  const [failed, setFailed] = useState<{ error: unknown }>()
  const ready = c.mod !== undefined
  useEffect(() => {
    if (!ready) void c.load().then(loaded, (error: unknown) => setFailed({ error }))
  }, [ready, c])
  return failed
}

export function view<M, K extends keyof M>(c: Chunk<M>, key: K): M[K] {
  function View(props: Record<string, unknown>) {
    const failed = useChunk(c)
    if (failed) throw failed.error
    if (!c.mod) return null
    const C = c.mod[key] as ComponentType<Record<string, unknown>>
    return <C {...props} />
  }
  return View as M[K]
}

const settings = chunk(() => import("./lazy-settings.tsx"))
const pages = chunk(() => import("./lazy-pages.tsx"))
export const panels = chunk(() => import("../panels/lazy-panels.tsx"))
const bots = chunk(() => import("./boot/lazy-bots.tsx"))
const auth = chunk(() => import("./boot/lazy-auth.tsx"))
const overlays = chunk(() => import("./boot/lazy-overlays.tsx"))
const inbox = chunk(() => import("../inbox/inbox-view.tsx"))
const newSession = chunk(() => import("../new-session/new-session-page.tsx"))

export function preloadSettings(): void {
  void settings.load(true).catch(() => {})
}

export function preloadChat(): void {
  void panels.load(true).catch(() => {})
}

export function useChatArrived(): boolean {
  const failed = useChunk(panels)
  return failed !== undefined || panels.mod !== undefined
}

export function preloadViews(): void {
  const warm = () => {
    for (const c of [overlays, panels, settings, inbox, newSession, pages]) void c.load(true).catch(() => {})
  }
  if (typeof requestIdleCallback === "function") requestIdleCallback(warm, { timeout: 3500 })
  else window.setTimeout(warm, 1500)
}

export const BotPanel = view(bots, "BotPanel")
export const PhoneBotButton = view(bots, "PhoneBotButton")
export const PhoneBotHead = view(bots, "PhoneBotHead")
export const ConnectScreen = view(auth, "ConnectScreen")
export const LoginScreen = view(auth, "LoginScreen")
export const ToastHost = view(overlays, "ToastHost")
export const QuoteSelection = view(overlays, "QuoteSelection")
export const SpaceChecks = view(overlays, "SpaceChecks")
export const PinnedPages = view(overlays, "PinnedPages")

export const SettingsPaneBody = view(settings, "SettingsPaneBody")
export const SettingsSearchPane = view(settings, "SettingsSearchPane")
export const SettingsDialog = view(settings, "SettingsDialog")
export const ConnectorsView = view(settings, "ConnectorsView")
export const InboxDialog = view(inbox, "InboxDialog")
export const InboxPage = view(inbox, "InboxPage")
export const MorePage = view(pages, "MorePage")
export const NewSessionView = view(newSession, "NewSessionView")
export const CompareView = view(pages, "CompareView")
export const IssuesView = view(pages, "IssuesView")
export const KanbanView = view(pages, "KanbanView")
export const ModsView = view(pages, "ModsView")
export const RoutinesView = view(pages, "RoutinesView")
export const BotsView = view(pages, "BotsView")
export const SessionsView = view(pages, "SessionsView")
export const UpdateView = view(pages, "UpdateView")
export const UsageView = view(pages, "UsageView")
export const SpaceView = view(pages, "SpaceView")
export const WorktreesView = view(pages, "WorktreesView")
export const BrowserView = view(panels, "BrowserView")
export const DocView = view(panels, "DocView")
export const PreviewHost = view(panels, "PreviewHost")
export const FileView = view(panels, "FileView")
export const TranscriptView = view(panels, "TranscriptView")
export const FilesView = view(panels, "FilesView")
export const ContextView = view(panels, "ContextView")
export const RestingPane = view(panels, "RestingPane")
export const ExternalMessage = view(panels, "ExternalMessage")

export function openNewChannel(model: AppModel): void {
  void settings.load().then(() => {
    const NewTokenDialog = settings.mod?.NewTokenDialog
    if (NewTokenDialog) dialog.set(<NewTokenDialog model={model} />)
  })
}

export function openClaimDialog(model: AppModel, link: string, taskId?: string): void {
  void settings.load().then(() => {
    const ClaimDialog = settings.mod?.ClaimDialog
    if (ClaimDialog) dialog.set(<ClaimDialog model={model} link={link} taskId={taskId} />)
  })
}

export function openInbox(model: AppModel, botId?: string): void {
  if (!isNarrow()) {
    dialog.set(<InboxDialog model={model} botId={botId} />)
    return
  }
  inboxBot.set(botId ?? null)
  closeDialog()
  openPage("inbox")
}

export function openCommandPalette(model: AppModel): void {
  void pages.load().then(() => pages.mod?.openPalette(model))
}

export function openQuickOpen(model: AppModel, taskId: string): void {
  void panels.load().then(() => panels.mod?.openQuickOpen(model, taskId))
}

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

registerOpenActions({
  openSettings,
  preloadSettings,
  openNewChannel,
  openInbox,
  openClaimDialog,
  openCommandPalette,
  openQuickOpen,
  TranscriptView,
})
