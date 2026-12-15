import { REPLY_LIMIT } from "./group-prompt.ts"
import { GROUP_TEXT_MARK } from "./group.ts"

const RESTART = "-"
const HIGH_SURROGATE = /[\uD800-\uDBFF]$/

export function textFrames(write: (frame: string) => void): { show(soFar: string): void; restart(): void } {
  let sent = 0
  return {
    show(soFar) {
      const upTo = Math.min(soFar.length, REPLY_LIMIT + 1)
      const added = soFar.slice(sent, upTo).replace(HIGH_SURROGATE, "")
      if (!added) return
      sent += added.length
      write(`${GROUP_TEXT_MARK}${Buffer.from(added).toString("base64")}\n`)
    },
    restart() {
      if (sent > 0) write(`${GROUP_TEXT_MARK}${RESTART}\n`)
      sent = 0
    },
  }
}

export function textWatch(onText: (soFar: string) => void): (chunk: string) => void {
  let rest = ""
  let soFar = ""
  return (chunk) => {
    const lines = (rest + chunk).split("\n")
    rest = lines.pop() ?? ""
    let grew = false
    for (const line of lines) {
      const at = line.indexOf(GROUP_TEXT_MARK)
      if (at < 0) continue
      const body = line.slice(at + GROUP_TEXT_MARK.length)
      if (body === RESTART) soFar = ""
      else soFar += Buffer.from(body, "base64").toString()
      grew = true
    }
    if (grew && soFar.trim()) onText(soFar)
  }
}

export const cutReply = (output: string): string =>
  output.length > REPLY_LIMIT ? `${output.slice(0, REPLY_LIMIT).replace(HIGH_SURROGATE, "")}…` : output.trim()
