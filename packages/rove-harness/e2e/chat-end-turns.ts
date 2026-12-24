import { spawn } from "node:child_process"
import { join } from "node:path"
import { createInterface } from "node:readline"

const [dir, from, to] = [process.argv[2]!, Number(process.argv[3]), Number(process.argv[4])]
const names = process.argv.slice(5)
const sides = []
for (const name of names) {
  const proc = spawn("bun", ["e2e/chat-end.ts", name], { cwd: join(dir, name, "packages/rove-harness"), stdio: ["pipe", "pipe", "inherit"] })
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]()
  const until = async (word: string) => {
    for (;;) {
      const { value, done } = await lines.next()
      if (done) throw new Error(`${name} ended`)
      if (value === word) return
      console.log(value)
    }
  }
  await until("READY")
  sides.push({ proc, until })
}
for (let n = from; n <= to; n++)
  for (let i = 0; i < sides.length; i++) {
    const side = sides[(i + n) % sides.length]!
    side.proc.stdin.write(`${n}\n`)
    await side.until("DONE")
  }
for (const side of sides) side.proc.stdin.end("stop\n")
await Promise.all(sides.map((side) => new Promise((done) => side.proc.on("exit", done))))
