import { BridgeRequestError } from "../bridge.ts"
import { type DiffRow, codeRows, parseUnifiedDiff } from "../diff/diff.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { orderByGroup } from "../review/review-shape.ts"
import type { Preview } from "../ui.ts"

export type Loaded =
  | { readonly kind: "rows"; readonly rows: DiffRow[]; readonly diff: boolean }
  | { readonly kind: "text"; readonly text: string; readonly error?: boolean }

export function load(data: unknown, path: string, foreignBase: boolean): Loaded {
  if (!data || typeof data !== "object" || !("kind" in data)) return { kind: "text", text: t("preview.unknown") }
  const text = "text" in data && typeof data.text === "string" ? data.text : ""
  switch (data.kind) {
    case "diff": {
      const parsed = parseUnifiedDiff(text, path === "." ? null : path, foreignBase)
      return { kind: "rows", rows: path === "." ? orderByGroup(parsed) : parsed, diff: true }
    }
    case "code":
      return { kind: "rows", rows: codeRows(text, path), diff: false }
    case "binary":
      return { kind: "text", text: t("preview.binary") }
    case "empty":
      return { kind: "text", text: t("preview.empty") }
    case "error":
      return { kind: "text", text: "message" in data ? String(data.message) : t("preview.unknown"), error: true }
    default:
      return { kind: "text", text: t("preview.noHunks", { kind: String(data.kind) }) }
  }
}

export function bridgeError(err: unknown): Error {
  return err instanceof BridgeRequestError && err.code === "UNKNOWN_OP"
    ? new Error(t("review.notSupported"))
    : err instanceof Error
      ? err
      : new Error(String(err))
}

export function diffCacheId(model: AppModel, taskId: string): string {
  const row = model.tasks.get()?.tasks.find((task) => task.id === taskId)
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
