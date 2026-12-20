const query = new URLSearchParams(globalThis.location?.search ?? "")
export const imagesDemo = query.has("images")

const HOME = "/Users/demo/.rove/bots/yuzu"
const ATTACHMENT = "/Users/demo/.rove/attachments/attach-20260105-demo-board.png"
const HUES = [210, 150, 25, 280, 340]

export function demoUserImages(turn: number, total: number): string {
  return imagesDemo && turn === total - 1 ? `\nimages[0]: ${ATTACHMENT}` : ""
}

export function demoReplyImages(turn: number, total: number): string {
  if (!imagesDemo) return ""
  if (turn === total)
    return [
      "",
      `![chart ${turn}](${HOME}/shots/chart-${turn}.svg) ![wide](${HOME}/shots/wide.svg)`,
      "",
      "From the docs: ![diagram](https://upload.wikimedia.org/wikipedia/commons/4/47/PNG_transparency_demonstration_1.png)",
      "",
      `The full one is [this file](${HOME}/shots/tall.svg); the scratch copy ![tmp](/tmp/rove-shot.png) and ![gone](${HOME}/shots/missing.png) are not readable.`,
    ].join("\n")
  return turn % 2 === 0 ? `\n\n![chart ${turn}](${HOME}/shots/chart-${turn}.svg)` : ""
}

function svg(name: string): string | null {
  const size = name === "wide.svg" ? [960, 300] : name === "tall.svg" ? [400, 900] : [640, 400]
  const n = Number(/(\d+)/.exec(name)?.[1] ?? name.length)
  const hue = HUES[n % HUES.length]
  if (!/^(?:chart-\d+|wide|tall)\.svg$/.test(name)) return null
  const [w, h] = size
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="hsl(${hue} 45% 92%)"/><path d="M0 ${h * 0.8} ${[1, 2, 3, 4, 5, 6].map((i) => `L${(w / 6) * i} ${h * (0.75 - ((i * n) % 5) * 0.12)}`).join(" ")}" fill="none" stroke="hsl(${hue} 60% 40%)" stroke-width="6"/><text x="24" y="48" font-family="sans-serif" font-size="32" fill="hsl(${hue} 50% 25%)">${name}</text><script>document.title="svg ran"</script></svg>`
}

function png(): string {
  const canvas = document.createElement("canvas")
  canvas.width = 480
  canvas.height = 320
  const g = canvas.getContext("2d")
  if (!g) throw new Error("no canvas")
  const grad = g.createLinearGradient(0, 0, 480, 320)
  grad.addColorStop(0, "#f5c26b")
  grad.addColorStop(1, "#d9603b")
  g.fillStyle = grad
  g.fillRect(0, 0, 480, 320)
  g.fillStyle = "#fff"
  g.font = "28px sans-serif"
  g.fillText("attachment.png", 24, 48)
  return canvas.toDataURL("image/png").slice("data:image/png;base64,".length)
}

export function demoImageReply(op: string, args: Record<string, unknown>): { base64: string; size: number } | null {
  if (!imagesDemo) return null
  if (op === "attachment.get" && args.path === ATTACHMENT) {
    const base64 = png()
    return { base64, size: base64.length }
  }
  if (op !== "file.read" || typeof args.path !== "string") return null
  const body = args.path.startsWith("shots/") ? svg(args.path.slice("shots/".length)) : null
  if (!body) throw new Error("no such file")
  return { base64: btoa(body), size: body.length }
}
