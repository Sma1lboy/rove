import type { CellPixelSize } from "../../contracts/channels-events.ts"
import { optionalString, requireNumber, requireString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"

const MAX_GRAPHICS_BYTES = 4 * 1024 * 1024

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

export function agreedCellSize(
  sizes: readonly CellPixelSize[],
): { cell: CellPixelSize } | { unsupported: "no-cell-size" | "mixed-cell-size" } {
  const first = sizes[0]
  if (!first) return { unsupported: "no-cell-size" }
  for (const size of sizes) {
    if (size.width !== first.width || size.height !== first.height) return { unsupported: "mixed-cell-size" }
  }
  return { cell: first }
}

export const GRAPHICS_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "graphics.write",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const tabId = requireString(payload, "tabId")
      const data = optionalString(payload, "data")
      if (!ctx.orch.getTask(taskId)) throw new Error(`task not found: ${taskId}`)
      const ids = ctx.graphics
      if (!ids) throw new Error("graphics unavailable")
      if (data !== undefined) {
        if (!BASE64.test(data)) throw new Error("data must be base64")
        const bytes = Math.floor((data.length * 3) / 4)
        if (bytes > MAX_GRAPHICS_BYTES) {
          throw new Error(`payload too large: ${bytes} bytes (max ${MAX_GRAPHICS_BYTES})`)
        }
      }

      const agreed = agreedCellSize(ctx.daemon.guiCellSizes?.() ?? [])
      if ("unsupported" in agreed) {
        return { ok: false, unsupported: agreed.unsupported, clients: ctx.daemon.clientCount() }
      }

      const reuse = (payload as { imageId?: unknown }).imageId
      let imageId: number
      if (reuse === undefined) {
        imageId = ids.allocate(taskId, tabId)
      } else {
        imageId = requireNumber(payload, "imageId")
        if (!ids.owns(taskId, tabId, imageId)) throw new Error(`imageId not allocated to this tab: ${imageId}`)
      }

      if (data !== undefined) ctx.bus.publish("graphics.write", { taskId, tabId, imageId, data, at: Date.now() })
      return {
        ok: true,
        wrote: data !== undefined,
        imageId,
        cellWidth: agreed.cell.width,
        cellHeight: agreed.cell.height,
        clients: ctx.daemon.clientCount(),
      }
    },
  },
]
