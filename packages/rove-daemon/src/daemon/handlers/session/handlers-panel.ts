import { type FSWatcher, watch } from "node:fs"
import { basename, dirname, isAbsolute, join, normalize } from "node:path"
import { checkFrame, isLoopbackHost } from "../../infra/frame-check.ts"
import type { Viewer } from "../../stores/viewers.ts"
import { objectPayload, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"

export const PANEL_VIEWS = ["browser", "files", "diff"] as const

function validPath(path: string): string {
  const clean = normalize(path)
  if (
    path.includes("\0") ||
    isAbsolute(path) ||
    clean === ".." ||
    clean.startsWith("../") ||
    path.split(/[\\/]/).includes("..")
  ) {
    throw new Error("path must be relative to the task's worktree, without `..`")
  }
  return clean
}

function validUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error("url must be an http(s) URL")
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("url must be an http(s) URL")
  return url
}

async function judgeUrl(url: URL, viewers: readonly Viewer[]) {
  const webViewers = viewers.filter((v) => v.surface === "web")
  if (!isLoopbackHost(url.hostname)) {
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
  const canProxy = url.protocol === "http:"
  const unproxiedRemote = webViewers.filter(
    (v) => !v.local && !v.nativeBrowser && !(canProxy && v.localProxy === true),
  ).length
  if (unproxiedRemote > 0) {
    return {
      reachable: false,
      frameable: false,
      reason: `localhost is the agent's machine; ${unproxiedRemote} viewing page(s) are remote`,
    }
  }
  const proxiedRemote = webViewers.filter(
    (v) => !v.local && !v.nativeBrowser && canProxy && v.localProxy === true,
  ).length
  return {
    reachable: true,
    frameable: true,
    ...(proxiedRemote > 0 ? { via: "proxy" as const } : {}),
  }
}

const RELOAD_DEBOUNCE_MS = 150
const watchers = new Map<string, FSWatcher>()

function watchFile(taskId: string, file: string, publish: (at: number) => void): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const w = watch(dirname(file), (_event, name) => {
      if (name && basename(name.toString()) !== basename(file)) return
      clearTimeout(timer)
      timer = setTimeout(() => publish(Date.now()), RELOAD_DEBOUNCE_MS)
    })
    w.on("error", () => watchers.get(taskId) === w && watchers.delete(taskId))
    w.unref()
    watchers.set(taskId, w)
  } catch {}
}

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
      const path = rawPath === undefined ? undefined : validPath(rawPath)
      const event = {
        taskId,
        view: view as (typeof PANEL_VIEWS)[number],
        ...(url ? { url: url.href } : {}),
        ...(path ? { path } : {}),
      }
      watchers.get(taskId)?.close()
      watchers.delete(taskId)
      if (view === "files" && path && task.worktreePath && !task.repo.startsWith("ssh://"))
        watchFile(taskId, join(task.worktreePath, path), (at) =>
          ctx.bus.publish("panel.show", { ...event, reload: true, at }),
        )
      ctx.bus.publish("panel.show", { ...event, at: Date.now() })
      const all = ctx.rowStatus?.viewers() ?? []
      const viewers = all.filter((v) => v.taskId === taskId)
      return {
        shown: viewers.filter((v) => v.surface === "web" && v.panel).length,
        remembered: all.filter((v) => v.surface === "web").length,
        viewers,
        ...(url ? { url: await judgeUrl(url, viewers) } : {}),
      }
    },
  },
]
