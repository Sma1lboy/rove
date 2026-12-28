import * as file from "./attachments-file.ts"
import * as picker from "./attachments-picker.ts"

export function install() {
  for (const part of [file, picker]) part.install()
}
