const HOST_ANSWERED =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: matching raw terminal replies is the point
  /\x1b\[\?[0-9;]*c|\x1b\[\??[0-9;]*\$y|\x1b\[\?997;[12]n|\x1b\](?:10|11);[^\x07\x1b]*(?:\x07|\x1b\\)/g
const XTERM_REPORTS =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: matching raw terminal replies is the point
  /\x1b\[[?>=]?[0-9;]*(?:[cnRt]|\$y)|\x1b\[\?[0-9;]*u|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[P_][^\x1b]*\x1b\\/g

export interface ReplyGate {
  readonly forward: (data: string) => void
  readonly replay: (write: (parsed: () => void) => void) => void
  readonly replaying: () => boolean
}

export function createReplyGate(send: (data: string) => void): ReplyGate {
  let replaying = 0
  return {
    forward(data) {
      const live = (replaying > 0 ? data.replace(XTERM_REPORTS, "") : data).replace(HOST_ANSWERED, "")
      if (live) send(live)
    },
    replaying: () => replaying > 0,
    replay(write) {
      replaying++
      write(() => {
        replaying--
      })
    },
  }
}
