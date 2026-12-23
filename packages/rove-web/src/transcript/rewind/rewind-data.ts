import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { BridgeRequestError } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import type { SetAside } from "./set-aside.ts"

type Owner = "mine" | "mixed" | "hand" | "other" | "upstream" | "ignored" | "missing"

export interface RewindFile {
  readonly path: string
  readonly change: "added" | "modified" | "deleted"
  readonly owner: Owner
  readonly reverts: boolean
  readonly staged?: true
  readonly added?: number
  readonly removed?: number
}

type Part = { readonly available: true } | { readonly available: false; readonly reason: string }

export interface RewindPreview {
  readonly running: boolean
  readonly commands?: true
  readonly conversation: Part
  readonly files:
    | {
        readonly available: true
        readonly token: string
        readonly commits: number
        readonly pushed: number
        readonly list: readonly RewindFile[]
        readonly old?: true
        readonly repos?: readonly string[]
        readonly cut?: number
        readonly aside?: readonly string[]
      }
    | { readonly available: false; readonly reason: string }
}

export interface RewindReply {
  readonly text?: string
  readonly files: readonly RewindFile[]
  readonly queued: readonly SetAside[]
  readonly aside?: readonly string[]
}

export type RewindPart = "both" | "files" | "conversation"

export const codeOf = (err: unknown): string => (err instanceof BridgeRequestError ? err.code : "")

export function rewindError(err: unknown): string {
  const code = codeOf(err)
  if (code === "MESSAGE_NOT_FOUND") return t("rewind.noPlace")
  if (code === "ENGINE_STILL_RUNNING") return t("rewind.notStopped")
  if (code === "PLAN_CHANGED") return t("rewind.changed")
  if (code === "NOTHING_CHANGED") return t("rewind.nothing")
  return errorText(err)
}

export function whyNot(reason: string): string {
  if (reason === "ENGINE_UNSUPPORTED") return t("rewind.engineCannot")
  if (reason === "EARLIER_ENGINE") return t("rewind.earlierEngine")
  if (reason === "NO_CHECKPOINT") return t("rewind.noSnapshot")
  return t("rewind.filesCannot")
}

export function sortFiles(list: readonly RewindFile[]) {
  const of = (...owners: Owner[]) => list.filter((file) => owners.includes(file.owner))
  return {
    mine: of("mine"),
    mixed: of("mixed"),
    hand: of("hand"),
    missing: of("missing"),
    kept: of("other", "upstream", "ignored"),
  }
}

export const withAside = (text: string, { aside = [] }: RewindReply): string =>
  aside.length > 0 ? `${text} ${t("rewind.aside", { count: aside.length })} ${aside.join(", ")}` : text

export function choicesOf(preview: RewindPreview): readonly RewindPart[] {
  const files = preview.files.available && preview.files.list.some((file) => file.reverts || file.owner === "hand")
  if (preview.conversation.available) return files ? ["both", "files", "conversation"] : ["conversation"]
  return files ? ["files"] : []
}
