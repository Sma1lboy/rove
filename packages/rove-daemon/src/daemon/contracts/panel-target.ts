import { isAbsolute, normalize } from "node:path"
import type { PanelShowPayload } from "./channels-events.ts"

export const PANEL_VIEWS = ["browser", "files", "diff"] as const

export function validPath(path: string, anywhere = false): string {
  const clean = normalize(path)
  if (
    path.includes("\0") ||
    (isAbsolute(path) && !anywhere) ||
    clean === ".." ||
    clean.startsWith("../") ||
    path.split(/[\\/]/).includes("..")
  ) {
    throw new Error("path must be relative to the task's worktree, without `..`")
  }
  return clean
}

export function validUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error("url must be an http(s) URL")
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("url must be an http(s) URL")
  return url
}

export function panelTarget(raw: unknown): PanelShowPayload | null {
  const { taskId, view, url, path, reload, at } = (raw ?? {}) as Record<keyof PanelShowPayload, unknown>
  const known = PANEL_VIEWS.find((name) => name === view)
  if (typeof taskId !== "string" || !known || typeof at !== "number") return null
  try {
    return {
      taskId,
      view: known,
      at,
      ...(typeof url === "string" && known === "browser" ? { url: validUrl(url).href } : {}),
      ...(typeof path === "string" && known !== "browser" ? { path: validPath(path, known === "files") } : {}),
      ...(reload === true ? { reload } : {}),
    }
  } catch {
    return null
  }
}
