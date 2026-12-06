import headless from "@xterm/headless"

export function createScreen({ cols, rows }) {
  const term = new headless.Terminal({ cols, rows, scrollback: 0, allowProposedApi: true })
  return {
    output(data) {
      term.write(data)
    },
    resize(c, r) {
      term.resize(c, r)
    },
    dispose() {
      term.dispose()
    },
    async snapshot() {
      // xterm parses writes asynchronously; an empty write's callback fires after every queued byte.
      await new Promise((resolve) => term.write("", resolve))
      const buf = term.buffer.active
      const lines = []
      for (let y = 0; y < term.rows; y++) lines.push(buf.getLine(buf.viewportY + y)?.translateToString(true) ?? "")
      return { cols: term.cols, rows: term.rows, cursor: { x: buf.cursorX, y: buf.cursorY }, lines }
    },
  }
}
