import { readFileSync } from "node:fs"
import { join } from "node:path"

const file = join(process.env.ROVE_MOD_STATE_DIR, "todo.md")
let text
try {
  text = readFileSync(file, "utf8")
} catch {
  // A missing file is not an empty list: exit non-zero, and the phone keeps the last result instead of showing 0.
  console.error(`Put your checklist in ${file}, one "- [ ] thing to do" per line.`)
  process.exit(1)
}

const todos = [...text.matchAll(/^\s*[-*] \[([ xX])\] (.+)$/gm)].map(([, box, title]) => ({ done: box !== " ", title }))
const open = todos.filter((todo) => !todo.done)
console.log(
  JSON.stringify({
    total: todos.length,
    done: todos.length - open.length,
    remaining: open.length,
    items: open.slice(0, 3).map((todo) => todo.title),
  }),
)
