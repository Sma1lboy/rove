import { appendFileSync } from "node:fs"
let line = ""
const log = (at, data) => appendFileSync("/tmp/lab-keys.log", `${JSON.stringify({ t: Date.now(), at, data })}\n`)
process.stdin.setRawMode(true)
process.stdout.write("bash-3.2$ ")
log("engine-start", String(process.pid))
process.stdin.on("data", (chunk) => {
  const text = chunk.toString("latin1")
  log("engine", text)
  for (const c of text) {
    if (c === "\x15") {
      process.stdout.write("\r\x1b[J\x1b[K")
      line = ""
      process.stdout.write("bash-3.2$ ")
    } else if (c >= " " && c <= "~") {
      line += c
      process.stdout.write(c)
    }
  }
})
