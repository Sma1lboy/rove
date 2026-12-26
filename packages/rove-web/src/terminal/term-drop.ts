import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { PART_BYTES, putAttachment } from "../transcript/uploads/engine.ts"
import { toast } from "../ui.ts"
import type { TermHandle } from "./term-contract.ts"

export async function dropFiles(client: BridgeClient, handle: TermHandle, files: File[]): Promise<void> {
  for (const file of files) {
    if (file.size > PART_BYTES) toast(t("layout.dropUploading", { name: file.name }))
    try {
      handle.term.paste(`${await putAttachment(client, file, handle.stream.split("::")[0])} `)
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error")
    }
  }
  handle.term.focus()
}
