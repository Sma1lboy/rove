import * as file from "./attachments-file.ts"
import * as picker from "./attachments-picker.ts"
import * as picture from "./attachments-picture.ts"
import * as transfer from "./attachments-transfer.ts"

export function install() {
  for (const part of [file, picture, picker, transfer]) part.install()
}
