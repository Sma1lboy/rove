import { type FileSource, readFileParts } from "../file-parts.ts"
import { decodeBytes } from "./decode.ts"
import { MOST_BYTES } from "./use-data-file.ts"

export async function sourceText(client: Parameters<typeof readFileParts>[0], source: FileSource) {
  const { bytes, whole } = await readFileParts(client, source, { maxBytes: MOST_BYTES })
  if (!whole) return null
  const { text, encoding } = decodeBytes(bytes)
  return encoding === "utf-8" || text.slice(0, 8192).includes("\0") ? null : text
}
