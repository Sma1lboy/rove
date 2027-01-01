import { hostname } from "node:os"
import { resolve } from "node:path"
import { startFileWatchTrigger } from "../../automations/file-watch-trigger.ts"
import { PANEL_VIEWS, validPath, validUrl } from "../../contracts/panel-target.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import { checkFrame, isLoopbackHost, refusedAddress } from "../../infra/frame-check.ts"
import { type Viewer, type ViewerInfo, onPhone } from "../../stores/viewers.ts"
import { keepPanel, keptForPhone, takeKeptPanels } from "../../tasks/kept-panels.ts"
import { objectPayload, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"

function onLan({ hostname: host, protocol }: URL): boolean {
  if (refusedAddress(host) === "private address" || host.endsWith(".local")) return true
  const own = hostname().toLowerCase()
  return protocol === "http:" && (host === own || host === own.split(".")[0])
}

async function judgeUrl(url: URL, viewers: readonly Viewer[], elsewhere: boolean) {
  const [loopback, lan] = [isLoopbackHost(url.hostname), onLan(url)]
  const webViewers = viewers
    .filter((v) => v.surface === "web")
    .map((v) => (elsewhere && (loopback || lan) ? { ...v, local: false, nativeBrowser: undefined } : v))
  if (!loopback && !lan) {
    const nativeViewers = webViewers.filter((v) => v.nativeBrowser === true)
    if (nativeViewers.length > 0) {
      const nonNativePanel = webViewers.filter((v) => v.panel && !v.nativeBrowser)
      if (nonNativePanel.length === 0) return { reachable: true, frameable: true, via: "native" as const }
      const probe = await checkFrame(url.href)
      return {
        reachable: true,
        frameable: true,
        via: "native" as const,
        ...(!probe.frameable ? { iframeBlocked: true, ...(probe.reason ? { reason: probe.reason } : {}) } : {}),
      }
    }
    const { reachable, frameable, reason } = await checkFrame(url.href)
    return { reachable, frameable, ...(reason ? { reason } : {}) }
  }
  const direct = (v: Viewer) => v.nativeBrowser || (loopback && url.protocol === "http:" && v.local)
  const through = webViewers.filter((v) => !direct(v))
  const without = through.filter((v) => v.localProxy !== true && !(loopback && v.local)).length
  if (without > 0) {
    return {
      reachable: false,
      frameable: false,
      reason: `${loopback ? "localhost is the agent's machine" : `${url.hostname} is on the network of the agent's machine`}; ${without} viewing page(s) are remote`,
    }
  }
  return { reachable: true, frameable: true, ...(through.length > 0 ? { via: "proxy" as const } : {}) }
}

const NOTES = {
  shown: "open in the side panel beside this session",
  closed:
    "not opened: the person closed this view in this session. It is there when they press its icon, which now has a dot",
  kept: "kept, and opens when the person looks at this session in Rove Web (on a phone, this step in the chat is a button that shows it); nothing else is needed",
  phone:
    "ready: the person has this session open on a phone, where a page never opens over the chat. A button for it stands in the chat just above your answer, and one tap shows it",
}

function noteFor(shown: number, seen: boolean, phones: number): string {
  if (phones === 0) return shown > 0 ? NOTES.shown : seen ? NOTES.closed : NOTES.kept
  return seen ? `${shown > 0 ? NOTES.shown : NOTES.closed}. Also, ${NOTES.phone}` : NOTES.phone
}

export function showKeptPanels(ctx: DaemonHandlerContext, taskId: string, viewer: ViewerInfo): void {
  const waiting = viewer.panel ? takeKeptPanels : onPhone(viewer) ? keptForPhone : null
  for (const panel of waiting?.(ctx.daemon.homeDir, taskId) ?? [])
    ctx.bus.publish("panel.show", { ...panel, at: Date.now() })
}

const RELOAD_DEBOUNCE_MS = 250
const watchers = new Map<string, () => void>()

export const PANEL_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "panel.show",
    async handle(payload, ctx) {
      const p = objectPayload(payload)
      const taskId = requireString(p, "taskId")
      const view = requireString(p, "view")
      if (!(PANEL_VIEWS as readonly string[]).includes(view))
        throw new Error(`view must be one of: ${PANEL_VIEWS.join(", ")}`)
      const rawUrl = optionalString(p, "url")
      const rawPath = optionalString(p, "path")
      if (rawUrl !== undefined && view !== "browser") throw new Error("url is for the browser view only")
      if (rawPath !== undefined && view === "browser") throw new Error("path is for the files and diff views only")
      const task = ctx.orch.getTask(taskId)
      if (!task) throw new Error(`task not found: ${taskId}`)
      const url = rawUrl === undefined ? undefined : validUrl(rawUrl)
      const path = rawPath === undefined ? undefined : validPath(rawPath, view === "files")
      const event = {
        taskId,
        view: view as (typeof PANEL_VIEWS)[number],
        ...(url ? { url: url.href } : {}),
        ...(path ? { path } : {}),
      }
      watchers.get(taskId)?.()
      watchers.delete(taskId)
      if (view === "files" && path && task.worktreePath && !task.repo.startsWith("ssh://"))
        watchers.set(
          taskId,
          startFileWatchTrigger({
            filePath: resolve(task.worktreePath, path),
            debounceMs: RELOAD_DEBOUNCE_MS,
            onTrigger: () => ctx.bus.publish("panel.show", { ...event, reload: true, at: Date.now() }),
            onError: (err) => logDaemonError("panel-reload", err),
          }),
        )
      const at = Date.now()
      ctx.bus.publish("panel.show", { ...event, at })
      const all = ctx.rowStatus?.viewers() ?? []
      const here = (v: Viewer) => v.taskId === taskId && v.surface === "web" && v.panel
      const opens = (v: Viewer) => here(v) && !v.panelClosed?.includes(view)
      const viewers = all.filter((v) => v.taskId === taskId).map((v) => (opens(v) ? { ...v, panelOpen: true } : v))
      const shown = viewers.filter(opens).length
      const seen = viewers.some(here)
      const phones = viewers.filter(onPhone).length
      if (!seen)
        keepPanel(
          ctx.daemon.homeDir,
          { ...event, at, ...(phones > 0 ? { onPhone: true as const } : {}) },
          (id) => ctx.orch.getTask(id) !== undefined,
        )
      return {
        target: event,
        shown,
        phones,
        note: noteFor(shown, seen, phones),
        remembered: all.filter((v) => v.surface === "web").length,
        viewers,
        ...(url ? { url: await judgeUrl(url, viewers, task.workspace?.backend === "remote") } : {}),
      }
    },
  },
]
