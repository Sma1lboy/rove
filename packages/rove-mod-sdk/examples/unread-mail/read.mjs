import { readFileSync } from "node:fs"
import { join } from "node:path"

const file = join(process.env.ROVE_MOD_STATE_DIR, "unread.json")
let text
try {
  text = readFileSync(file, "utf8")
} catch {
  console.error(`Have your mail script write ${file}.`)
  process.exit(1)
}

const mail = JSON.parse(text)
console.log(
  JSON.stringify({
    unread: mail.length,
    mail: mail.slice(0, 6).map(({ from, subject }) => ({ text: from, note: subject })),
  }),
)
