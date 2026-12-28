import * as file from "./attachments-file.ts"
import * as picker from "./attachments-picker.ts"
import * as picture from "./attachments-picture.ts"

export function install() {
  for (const part of [file, picture, picker]) part.install()
}
