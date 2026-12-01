import type { BridgeClient } from "./bridge.ts"
import { t } from "./i18n/index.ts"

export const MAX_ATTACHMENT_BYTES = 500 * 1024 * 1024
export const PART_BYTES = 1024 * 1024

export function attachmentLabel(path: string, index: number): string {
  if (/\.pdf$/i.test(path)) return `pdf[${index}]`
  return /\.(png|jpe?g|gif|webp)$/i.test(path) ? `images[${index}]` : `files[${index}]`
}

export function nextPlaceholderIndex(body: string): number {
  let max = -1
  for (const m of body.matchAll(/^(?:images|pdf|files)\[(\d+)\]:/gm)) {
    const n = Number.parseInt(m[1] as string, 10)
    if (n > max) max = n
  }
  return max + 1
}

export function withImagePlaceholders(body: string, paths: readonly string[]): string {
  let next = body.replace(/\s+$/, "")
  let index = nextPlaceholderIndex(body)
  for (const path of paths) {
    const line = `${attachmentLabel(path, index)}: ${path}`
    next = next.length > 0 ? `${next}\n${line}` : line
    index += 1
  }
  return next
}

function base64(bytes: Uint8Array): string {
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

export async function storeAttachment(
  client: BridgeClient,
  file: File,
  task?: string,
): Promise<{ path: string; kind: string }> {
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error(t("pages.attachTooLarge", { name: file.name }))
  const meta = { mime: file.type, name: file.name, ...(task ? { task } : {}) }
  const read = async (from: number, to: number) => base64(new Uint8Array(await file.slice(from, to).arrayBuffer()))
  if (file.size <= PART_BYTES) return client.request("attachment.put", { ...meta, data: await read(0, file.size) })
  let upload: string | undefined
  for (let offset = 0; ; ) {
    const end = Math.min(offset + PART_BYTES, file.size)
    const res = await client.request<{ upload?: string; path?: string; kind?: string }>("attachment.part", {
      ...meta,
      ...(upload ? { upload } : {}),
      offset,
      data: await read(offset, end),
      done: end === file.size,
    })
    if (res.path !== undefined) return { path: res.path, kind: res.kind ?? "file" }
    upload = res.upload
    offset = end
  }
}

export async function putAttachment(client: BridgeClient, file: File, task?: string): Promise<string> {
  return (await storeAttachment(client, file, task)).path
}
