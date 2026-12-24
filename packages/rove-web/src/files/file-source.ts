import type { DiskText, TaskRow, TextWrite } from "rove-bridge/protocol"
import { artifactKind, isMedia } from "../artifacts/artifact.ts"
import { ENCODINGS, ENCODING_NAMES, type Encoding } from "../artifacts/data/decode.ts"
import { fileViewKey } from "../artifacts/file-view-state.ts"
import { BridgeRequestError } from "../bridge.ts"
import { loadIgnoreWs } from "../diff/diff-viewed.ts"
import { TextRefused, type TextSource } from "../editor/text-doc.ts"
import { t } from "../i18n/index.ts"
import { keptMap } from "../lib/kept/kept-map.ts"
import { lastReply, replyOnItsWay } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { diffCacheId, diffParams } from "../sessions/preview-load.ts"
import { createStore } from "../store.ts"

export interface FileSource extends TextSource {
  path(): string
  picked(): Encoding | undefined
  pick(encoding: Encoding): void
}

type Part = DiskText & { readonly more?: true }

export const TEXT_PART_CHARS = 1024 * 1024
const OLDER_ROVE_CHARS = 4 * TEXT_PART_CHARS
const MAX_PICKED = 200
const MAX_RESTARTS = 3

const pickedEncodings = keptMap("rove.web.fileEncodings", MAX_PICKED, (raw): raw is Encoding =>
  ENCODINGS.includes(raw as Encoding),
)

export const savedFiles = createStore<ReadonlyMap<string, string>>(new Map())

export function canEdit(path: string, task: TaskRow | undefined): boolean {
  const kind = artifactKind(path)
  return path !== "." && kind !== "image" && kind !== "pdf" && !isMedia(kind) && !task?.repo.startsWith("ssh://")
}

export function fileSource(model: AppModel, taskId: string, path: string): FileSource {
  const at = fileViewKey(taskId, path)
  let full = path
  let encoding: Encoding | undefined

  const part = async (from: number, known?: string) => {
    type Reply = { path: string; file: Part | "unchanged" | null }
    const picked = pickedEncodings.get(at)
    const how = { ...(known ? { known } : {}), ...(picked ? { encoding: picked } : {}) }
    const got = await model.client.request<Reply>("files.text", { taskId, path, from, ...how })
    full = got.path
    return got.file
  }
  const rest = async (first: Part): Promise<string | null> => {
    const texts = [first.text]
    let last = first
    for (let length = first.text.length; last.more; length += last.text.length) {
      const next = await part(length, first.rev)
      if (!next || next === "unchanged" || next.rev !== first.rev || next.text === "") return null
      texts.push(next.text)
      last = next
    }
    return texts.join("")
  }
  const viewed = async (): Promise<DiskText | undefined> => {
    if (pickedEncodings.get(at)) return undefined
    const view = { taskId: diffCacheId(model, taskId), path, scope: "working" } as const
    const asked = diffParams(view, { file: true, ws: loadIgnoreWs(), base: null, turn: null })
    type View = { kind?: string; text?: string; rev?: string } | null
    const coming = replyOnItsWay<View>(model, "diff.file", asked)?.catch(() => undefined)
    const got = (await coming) ?? lastReply<View>(model, "diff.file", asked)
    return got?.kind === "code" && got.rev && got.text !== undefined ? { text: got.text, rev: got.rev } : undefined
  }
  const whole = async (known?: string): Promise<DiskText | "unchanged" | null> => {
    const shown = known ? undefined : await viewed()
    for (let tries = 0; tries < MAX_RESTARTS; tries++) {
      const first = await part(0, known ?? shown?.rev)
      if (first === "unchanged") return shown ?? first
      if (!first) return first
      const text = await rest(first)
      const { more: _, ...disk } = first
      if (text !== null) return { ...disk, text }
    }
    throw new Error(t("editor.keepsChanging"))
  }
  const read = async (known?: string) => {
    const got = await whole(known)
    if (got && got !== "unchanged") encoding = got.encoding
    return got
  }
  const send = async (text: string, base: string | null): Promise<TextWrite> => {
    const how = { taskId, path, ...(base === null ? {} : { base }), ...(encoding ? { encoding } : {}) }
    let sent = {}
    let offset = 0
    for (; text.length - offset > TEXT_PART_CHARS; offset += TEXT_PART_CHARS) {
      const args = { ...how, ...sent, text: text.slice(offset, offset + TEXT_PART_CHARS), more: true }
      const got = await model.client.request<{ staged: string }>("files.save", args).catch((err) => {
        const older = err instanceof BridgeRequestError && err.code === "MACHINE_VERSION_SKEW"
        if (!older || offset > 0 || encoding || text.length > OLDER_ROVE_CHARS) throw err
        return null
      })
      if (!got) return model.client.request<TextWrite>("files.save", { ...how, text })
      const { staged } = got
      sent = { staged, offset: offset + TEXT_PART_CHARS }
    }
    return model.client.request<TextWrite>("files.save", { ...how, ...sent, text: text.slice(offset) })
  }

  return {
    key: `file:${at}`,
    name: path.slice(path.lastIndexOf("/") + 1),
    path: () => full,
    picked: () => pickedEncodings.get(at),
    pick: (next) => pickedEncodings.set(at, next),
    read,
    async write(text, base) {
      const done = await send(text, base).catch((err) => {
        if (!(err instanceof BridgeRequestError) || err.code !== "NOT_IN_ENCODING") throw err
        const chars = err.message.split(" has no ")[1] ?? ""
        throw new TextRefused(t("editor.notInEncoding", { encoding: ENCODING_NAMES[encoding ?? "utf-8"], chars }))
      })
      if ("rev" in done) savedFiles.set(new Map(savedFiles.get()).set(at, done.rev))
      else if (done.conflict && (encoding || done.conflict.readOnly)) {
        const disk = await read()
        return { ...done, conflict: disk === "unchanged" ? done.conflict : disk }
      }
      return done
    },
  }
}
