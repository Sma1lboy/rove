import { readFileSync } from "node:fs"
import { join } from "node:path"

const file = join(process.env.ROVE_MOD_STATE_DIR, "waiting.json")
let text
try {
  text = readFileSync(file, "utf8")
} catch {
  console.error(`Have your chat script write ${file}.`)
  process.exit(1)
}

const waiting = JSON.parse(text)
console.log(
  JSON.stringify({
    waiting: waiting.length,
    messages: waiting.slice(0, 6).map(({ from, where, text: said }) => ({ text: `${from} · ${where}`, note: said })),
  }),
)
