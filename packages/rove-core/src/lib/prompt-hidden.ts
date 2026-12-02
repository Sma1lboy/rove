export function promptHidden(question: string, opts?: { nonTtyError?: string }): Promise<string> {
  const stdin = process.stdin
  if (!stdin.isTTY) {
    return Promise.reject(new Error(opts?.nonTtyError ?? "secret prompt requires an interactive terminal"))
  }
  process.stdout.write(question)
  stdin.setRawMode(true)
  stdin.setEncoding("utf8")
  stdin.resume()
  return new Promise((resolve, reject) => {
    let value = ""
    const finish = (): void => {
      stdin.off("data", onData)
      stdin.setRawMode(false)
      stdin.pause()
      process.stdout.write("\n")
    }
    const onData = (chunk: string): void => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          finish()
          resolve(value)
          return
        }
        if (ch === "\u0003" || ch === "\u0004") {
          finish()
          reject(new Error("cancelled"))
          return
        }
        if (ch === "\u007f" || ch === "\b") value = [...value].slice(0, -1).join("")
        else if (ch >= " ") value += ch
      }
    }
    stdin.on("data", onData)
  })
}
