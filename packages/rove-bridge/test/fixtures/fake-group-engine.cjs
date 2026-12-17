const fs = require("node:fs")
const cp = require("node:child_process")
const readline = require("node:readline")

const [, , , , mode, botId] = process.argv
const log = (row) => fs.appendFileSync(process.env.FAKE_LOG, `${JSON.stringify(row)}\n`)
const ask = (card) =>
  process.stderr.write(`\u0000rove-group-ask:${Buffer.from(JSON.stringify(card)).toString("base64")}\n`)
const closed = (id) => process.stderr.write(`\u0000rove-group-ask:-${Buffer.from(id).toString("base64")}\n`)
const lines = readline.createInterface({ input: process.stdin })
let started = false

lines.on("line", (line) => {
  if (!started) {
    started = true
    const prompt = Buffer.from(line, "base64").toString()
    log({ pid: process.pid, mode, botId, cwd: process.cwd(), prompt: prompt.slice(0, 40) })
    if (mode === "judge") {
      process.stdout.write(JSON.stringify({ speak: false, why: "nothing-new", fit: 0, ask: false }))
      process.exit(0)
    }
    if (process.env.FAKE_TOOL) log({ tool: cp.spawn("sleep", ["300"], { detached: true, stdio: "ignore" }).pid })
    ask({
      id: "ask-1",
      title: "Run a command?",
      body: ["echo probe"],
      options: [
        { key: "allow", label: "Allow" },
        { key: "deny", label: "Deny" },
      ],
    })
    return
  }
  const answer = JSON.parse(line)
  log({ answer })
  closed(answer.id)
  if (process.env.FAKE_TWO && answer.id === "ask-1") {
    ask({ id: "ask-2", title: "And this one?", body: [], options: [{ key: "allow", label: "Allow" }] })
    closed("ask-1")
    return
  }
  if (process.env.FAKE_SILENT_DENY && answer.key === "deny") process.exit(1)
  process.stdout.write(`answered ${answer.key}`)
  process.exit(0)
})
