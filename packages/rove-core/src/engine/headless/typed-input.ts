const PASTE_START = "\x1b[200~"
const PASTE_END = "\x1b[201~"

export interface TypedInput {
  line(text: string): void
  interrupt(hard: boolean): void
  cycle(): void
  echo(text: string): void
  draft?(active: boolean): void
}

export function typedInput(on: TypedInput): (chunk: string) => void {
  let typed = ""
  let pasting = false
  let pasted = ""
  let held = ""
  const feed = (chunk: string) => {
    let data = held + chunk
    held = ""
    while (data.length > 0) {
      if (pasting) {
        const end = data.indexOf(PASTE_END)
        if (end === -1) {
          let keep = Math.min(PASTE_END.length - 1, data.length)
          while (keep > 0 && !PASTE_END.startsWith(data.slice(-keep))) keep--
          pasted += data.slice(0, data.length - keep)
          held = data.slice(data.length - keep)
          return
        }
        typed += pasted + data.slice(0, end)
        on.echo(pasted + data.slice(0, end))
        pasted = ""
        data = data.slice(end + PASTE_END.length)
        pasting = false
        continue
      }
      if (data.startsWith(PASTE_START)) {
        pasting = true
        data = data.slice(PASTE_START.length)
        continue
      }
      const ch = data[0] as string
      if (ch === "\x1b") {
        if (data === "\x1b") return on.interrupt(false)
        const rest = data.slice(1)
        const csi = /^\[[0-9;?]*[ -/]*[@-~]/.exec(rest)
        if (csi) {
          if (csi[0] === "[Z") on.cycle()
          data = rest.slice(csi[0].length)
          continue
        }
        if (/^\[[0-9;?]*$/.test(rest)) {
          held = data
          return
        }
        on.interrupt(false)
        data = data.slice(1)
        continue
      }
      data = data.slice(1)
      if (ch === "\r") {
        const text = typed
        typed = ""
        on.line(text)
      } else if (ch === "\n") {
        typed += ch
        on.echo(ch)
      } else if (ch === "\x03") on.interrupt(true)
      else if (ch === "\x7f" || ch === "\b") {
        if (typed.length > 0) {
          typed = typed.slice(0, -1)
          on.echo("\b \b")
        }
      } else if (ch >= " " || ch === "\t") {
        typed += ch
        on.echo(ch)
      }
    }
  }
  let draft = false
  return (chunk) => {
    feed(chunk)
    const active = typed.length > 0 || pasting || held.length > 0
    if (active === draft) return
    draft = active
    on.draft?.(active)
  }
}
