import {
  attachmentLabel,
  nextPlaceholderIndex,
  withImagePlaceholders,
} from "@sma1lboy/rove-core/lib/pure/attachment-placeholders.ts"
import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"

export { attachmentLabel, nextPlaceholderIndex, withImagePlaceholders }

export const MAX_ATTACHMENT_BYTES = 500 * 1024 * 1024
export const PART_BYTES = 1024 * 1024

function base64(bytes: Uint8Array): string {
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

type PartReply = { upload?: string; path?: string; kind?: string }

export async function storeAttachment(
  client: BridgeClient,
  file: File,
  task?: string,
): Promise<{ path: string; kind: string }> {
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error(t("pages.attachTooLarge", { name: file.name }))
  const meta = { mime: file.type, name: file.name, ...(task ? { task } : {}) }
  const read = async (from: number, to: number) => base64(new Uint8Array(await file.slice(from, to).arrayBuffer()))
  if (file.size <= PART_BYTES) {
    const data = await read(0, file.size)
    return overDrops(() => client.request("attachment.put", { ...meta, data }))
  }
  let upload: string | undefined
  for (let offset = 0; ; ) {
    const end = Math.min(offset + PART_BYTES, file.size)
    const data = await read(offset, end)
    const part = () =>
      client.request<PartReply>("attachment.part", {
        ...meta,
        ...(upload ? { upload } : {}),
        offset,
        data,
        done: end === file.size,
      })
    const res = await overDrops(part).catch((err): PartReply => {
      const stands = err instanceof BridgeRequestError ? /stands at (\d+)/.exec(err.message) : null
      if (upload && stands && Number(stands[1]) === end && end < file.size) return { upload }
      throw err
    })
    if (res.path !== undefined) return { path: res.path, kind: res.kind ?? "file" }
    upload = res.upload
    offset = end
  }
}

const DROP_RETRIES = 3

async function overDrops<T>(send: () => Promise<T>): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      return await send()
    } catch (err) {
      if (!(err instanceof BridgeRequestError && err.code === "NOT_CONNECTED") || tries >= DROP_RETRIES) throw err
    }
  }
}

export async function putAttachment(client: BridgeClient, file: File, task?: string): Promise<string> {
  return (await storeAttachment(client, file, task)).path
}
