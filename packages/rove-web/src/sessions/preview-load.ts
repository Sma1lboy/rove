import type { PatchNote } from "@sma1lboy/rove-core/lib/pure/diff-patch.ts"
import { artifactKind, isDataKind } from "../artifacts/artifact.ts"
import { BridgeRequestError } from "../bridge.ts"
import { type DiffRow, codeRows, parseUnifiedDiff } from "../diff/diff.ts"
import { patchNoteText } from "../diff/patch-note.ts"
import { t } from "../i18n/index.ts"
import { requireChunk } from "../lib/chunk-load.ts"
import { rowOf } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { orderByGroup } from "../review/review-shape.ts"
import type { Preview } from "../ui.ts"

export type Loaded =
  | { readonly kind: "rows"; readonly rows: DiffRow[]; readonly diff: boolean }
  | { readonly kind: "text"; readonly text: string; readonly error?: boolean }

const loadedCache = new WeakMap<object, Map<string, Loaded>>()

export function load(data: unknown, path: string, foreignBase: boolean): Loaded {
  if (!data || typeof data !== "object" || !("kind" in data)) return { kind: "text", text: t("preview.unknown") }
  const cacheKey = `${path}\0${foreignBase ? "1" : "0"}`
  const byKey = loadedCache.get(data)
  const hit = byKey?.get(cacheKey)
  if (hit) return hit
  const text = "text" in data && typeof data.text === "string" ? data.text : ""
  let out: Loaded
  switch (data.kind) {
    case "diff": {
      const parsed = parseUnifiedDiff(text, path === "." ? null : path, foreignBase)
      out = { kind: "rows", rows: path === "." ? orderByGroup(parsed) : parsed, diff: true }
      break
    }
    case "code":
      out = { kind: "rows", rows: codeRows(text, path), diff: false }
      break
    case "binary":
      out = { kind: "text", text: t("preview.binary") }
      break
    case "empty":
      out = { kind: "text", text: t("preview.empty") }
      break
    case "error":
      out = { kind: "text", text: "message" in data ? String(data.message) : t("preview.unknown"), error: true }
      break
    case "patch-note":
      out = {
        kind: "text",
        text: "note" in data ? patchNoteText(data.note as PatchNote) : t("preview.unknown"),
      }
      break
    default:
      out = { kind: "text", text: t("preview.unknown") }
      break
  }
  const map = byKey ?? new Map<string, Loaded>()
  map.set(cacheKey, out)
  if (!byKey) loadedCache.set(data, map)
  return out
}

const sameRow = (a: DiffRow, b: DiffRow | undefined): boolean =>
  b !== undefined &&
  a.kind === b.kind &&
  a.text === b.text &&
  a.oldNo === b.oldNo &&
  a.newNo === b.newNo &&
  a.path === b.path &&
  a.foreignOld === b.foreignOld &&
  a.stub === b.stub

export function keepSame(was: Loaded | null, now: Loaded): Loaded {
  if (was?.kind !== "rows" || now.kind !== "rows" || was.diff !== now.diff) return now
  const same = was.rows.length === now.rows.length && was.rows.every((row, i) => sameRow(row, now.rows[i]))
  return same ? was : now
}

export function bridgeError(err: unknown): Error {
  return err instanceof BridgeRequestError && err.code === "UNKNOWN_OP"
    ? new Error(t("review.notSupported"))
    : err instanceof Error
      ? err
      : new Error(String(err))
}

export function diffCacheId(model: AppModel, taskId: string): string {
  const row = rowOf(model, taskId)
  return row?.workspace ? `${row.machine?.id ?? ""}:${row.workspace}` : taskId
}

export function diffParams(
  view: Preview,
  { file, ws, base, turn }: { file: boolean; ws: boolean; base: string | null; turn: number | null },
) {
  return {
    taskId: view.taskId,
    path: view.path,
    scope: view.scope,
    ...(file ? { content: true } : {}),
    ...(ws ? { ignoreWhitespace: true } : {}),
    ...(base ? { base } : {}),
    ...(turn !== null ? { turn } : {}),
  }
}

type PartReader = { request<T>(op: string, args?: Record<string, unknown>): Promise<T> }

export async function readableSource(
  client: PartReader,
  { taskId, path }: { readonly taskId: string; readonly path: string },
  data: unknown,
): Promise<unknown> {
  const got = data as { kind?: string; text?: string; image?: boolean } | null
  const kind = artifactKind(path)
  const garbled =
    (got?.kind === "code" && got.text?.includes("\ufffd")) || (got?.kind === "binary" && !got.image && isDataKind(kind))
  if (!garbled) return data
  try {
    const { sourceText } = await requireChunk(import("../artifacts/data/source-text.ts"))
    const text = await sourceText(client, { taskId, path })
    return text === null ? data : { kind: "code", text }
  } catch {
    return data
  }
}
