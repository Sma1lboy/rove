export type Frames = [number, Record<string, string>][]

export function keyframesOf(rule: any, gen: (n: any) => string): Frames {
  const frames: Frames = []
  rule.block?.children.forEach((frame: any) => {
    if (frame.type !== "Rule") return
    const values: Record<string, string> = {}
    frame.block.children.forEach((d: any) => {
      if (d.type === "Declaration") values[d.property] = gen(d.value).trim()
    })
    for (const at of gen(frame.prelude).split(",")) {
      const s = at.trim()
      const offset = s === "from" ? 0 : s === "to" ? 1 : Number.parseFloat(s) / 100
      if (offset >= 0 && offset <= 1) frames.push([offset, values])
    }
  })
  return frames.sort((a, b) => a[0] - b[0])
}
