export function screenRows(ansi: string, rows: number): any[] {
  let st: any = {}
  const color = (p: number[], i: number): [string, number] =>
    p[i + 1] === 5
      ? [`p${p[i + 2]}`, 2]
      : [
          `#${p
            .slice(i + 2, i + 5)
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("")}`,
          4,
        ]
  const out = ansi
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "")
    .split("\r\n")
    .map((line) => {
      const row: any[] = []
      let at = 0
      const put = (text: string) => {
        text = text.replace(/\x1b\[[\d;?<>=]*[A-Za-z]|\x1b[()][A-Z0-9]|\x1b[=>78cM]/g, "")
        if (text) row.push({ text, ...st })
      }
      for (const m of line.matchAll(/\x1b\[([\d;:]*)m/g)) {
        put(line.slice(at, m.index))
        at = m.index! + m[0].length
        const p = m[1]!.split(/[;:]/).map(Number)
        for (let i = 0; i < p.length; i++) {
          const c = p[i]!
          st = { ...st }
          if (!c) st = {}
          else if (c === 1) st.bold = true
          else if (c === 2) st.dim = true
          else if (c === 22) {
            delete st.bold
            delete st.dim
          } else if (c === 38 || c === 48) {
            const [v, n] = color(p, i)
            st[c === 38 ? "fg" : "bg"] = v
            i += n
          } else if (c === 39) delete st.fg
          else if (c === 49) delete st.bg
          else if (c >= 30 && c < 38) st.fg = `p${c - 30}`
          else if (c >= 40 && c < 48) st.bg = `p${c - 40}`
          else if (c >= 90 && c < 98) st.fg = `p${c - 82}`
          else if (c >= 100 && c < 108) st.bg = `p${c - 92}`
        }
      }
      put(line.slice(at))
      return row
    })
  return out.slice(-rows)
}
