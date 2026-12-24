import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { BridgeRequestError } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import type { SetAside } from "./set-aside.ts"

type Owner = "mine" | "mixed" | "hand" | "other" | "upstream" | "ignored" | "missing"

export interface LargeFiles {
  readonly count: number
  readonly names: readonly string[]
}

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
        readonly large?: LargeFiles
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
  if (code === "CHECKPOINT_UNREACHABLE") return t("rewind.unreachable")
  if (code === "NOTHING_CHANGED") return t("rewind.nothing")
  return errorText(err)
}

export function whyNot(reason: string): string {
  if (reason === "ENGINE_UNSUPPORTED") return t("rewind.engineCannot")
  if (reason === "EARLIER_ENGINE") return t("rewind.earlierEngine")
  if (reason === "NO_CHECKPOINT") return t("rewind.noSnapshot")
  if (reason === "CHECKPOINT_UNREACHABLE") return t("rewind.unreachable")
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

const NAMED = 3

const LONG = 40
const COPIES = /^.*?\/\.?rove-rewind-[^/]+(?=\/)/

const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1)

const folderOf = (path: string): string => COPIES.exec(path)?.[0] ?? path.slice(0, path.lastIndexOf("/"))

function withinFolder(path: string): string {
  const inside = path.slice(folderOf(path).length + 1)
  const parts = inside.split("/")
  return inside.length > LONG && parts.length > 2 ? `${parts[0]}/…/${parts.at(-1)}` : inside
}

function named(paths: readonly string[], show = nameOf): string {
  const names = paths.slice(0, NAMED).map(show).join(", ")
  return paths.length > NAMED ? t("rewind.andMore", { names, count: paths.length - NAMED }) : names
}

export function largeNames({ count, names }: LargeFiles): string {
  return count > names.length
    ? t("rewind.andMore", { names: names.join(", "), count: count - names.length })
    : names.join(", ")
}

export const asideMs = ({ aside = [] }: RewindReply): number | undefined => (aside.length > 0 ? 30_000 : undefined)

export function withAside(text: string, { aside = [] }: RewindReply): string {
  if (aside.length === 0) return text
  const folders = [...new Set(aside.map(folderOf))].join(", ")
  const said = t("rewind.aside", { count: aside.length })
  return `${text} ${t("rewind.asideIn", { said, folders, names: named(aside, withinFolder) })}`
}

export function flippedText(redone: boolean, reply: RewindReply): string {
  const edited = reply.files.filter((file) => file.reverts && (file.owner === "hand" || file.owner === "mixed"))
  const left = reply.files.filter((file) => !file.reverts).map((file) => file.path)
  const said = [t(redone ? "rewind.redone" : "rewind.undone")]
  if (edited.length > 0) said.push(t("rewind.flippedEdits", { count: edited.length }))
  if (left.length > 0) said.push(t("rewind.flippedLeft", { names: named(left) }))
  return withAside(said.join(" "), reply)
}

export function choicesOf(preview: RewindPreview): readonly RewindPart[] {
  const files = preview.files.available && preview.files.list.some((file) => file.reverts || file.owner === "hand")
  if (preview.conversation.available) return files ? ["both", "files", "conversation"] : ["conversation"]
  return files ? ["files"] : []
}
