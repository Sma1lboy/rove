export type Scheme = "light" | "dark"
export interface Look {
  readonly colours: Record<string, string>
  readonly texts: number
  readonly thin: string[]
  readonly wrong: string[]
}

export function readLook(scheme: Scheme): Look {
  const root = document.documentElement
  const probe = document.body.appendChild(document.createElement("i"))
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 1
  const brush = canvas.getContext("2d", { willReadFrequently: true })!
  type Paint = readonly [colour: string, alpha: number]
  const mixed = new Map<string, number[]>()
  const mix = (paints: readonly Paint[]): number[] => {
    const key = paints.join("|")
    const known = mixed.get(key)
    if (known) return known
    brush.globalAlpha = 1
    brush.fillStyle = scheme === "light" ? "#fff" : "#000"
    brush.fillRect(0, 0, 1, 1)
    for (const [colour, alpha] of paints) {
      brush.fillStyle = colour
      brush.globalAlpha = alpha
      brush.fillRect(0, 0, 1, 1)
    }
    const got = [...brush.getImageData(0, 0, 1, 1).data].slice(0, 3)
    mixed.set(key, got)
    return got
  }
  const light = (rgb: readonly number[]): number => {
    const [r = 0, g = 0, b = 0] = rgb.map((n) => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const contrast = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  const hex = (rgb: readonly number[]): string => `#${rgb.map((n) => n.toString(16).padStart(2, "0")).join("")}`

  const names = new Set([...root.style].filter((name) => name.startsWith("--")))
  const collect = (rules: CSSRuleList): void => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule && rule.selectorText.includes(":root"))
        for (const name of rule.style) if (name.startsWith("--")) names.add(name)
      if ("cssRules" in rule) collect(rule.cssRules as CSSRuleList)
    }
  }
  for (const sheet of document.styleSheets) collect(sheet.cssRules)
  const colours: Record<string, string> = {}
  const set = getComputedStyle(root)
  for (const name of [...names].sort()) {
    const value = set.getPropertyValue(name).trim()
    if (!value || !CSS.supports("color", value)) continue
    probe.style.color = `var(${name})`
    colours[name] = getComputedStyle(probe).color
  }
  probe.remove()

  const seen = new Map<Element, number>()
  const opacity = (el: Element | null): number => {
    if (!el) return 1
    const known = seen.get(el)
    if (known !== undefined) return known
    const got = Number(getComputedStyle(el).opacity) * opacity(el.parentElement)
    seen.set(el, got)
    return got
  }
  const under = (stack: readonly Element[]): Paint[] | null => {
    const paints: Paint[] = []
    for (const el of [...stack].reverse()) {
      const { backgroundColor, backgroundImage } = getComputedStyle(el)
      if (backgroundImage !== "none" || el.matches("img,video,iframe")) return null
      paints.push([backgroundColor, opacity(el)])
    }
    return paints
  }
  const name = (el: Element): string => {
    const part = el.closest("[data-tp-part],[data-doc],[role=dialog],[role=menu],nav,aside,main,header")
    const mark = part?.getAttribute("data-tp-part") ?? part?.getAttribute("role") ?? part?.tagName.toLowerCase() ?? "page"
    return `<${el.tagName.toLowerCase()}> in ${mark}`
  }

  const opaque = (colour: string): boolean => {
    brush.clearRect(0, 0, 1, 1)
    brush.globalAlpha = 1
    brush.fillStyle = colour
    brush.fillRect(0, 0, 1, 1)
    return brush.getImageData(0, 0, 1, 1).data[3] === 255
  }

  const wrong: string[] = []
  const thin: string[] = []
  const UNREADABLE = 3
  const SURFACE = innerWidth * innerHeight * 0.05
  const surfaces = new Set<Element>()
  for (let x = 1; x < 16; x++)
    for (let y = 1; y < 16; y++) {
      const stack = document.elementsFromPoint((innerWidth * x) / 16, (innerHeight * y) / 16)
      const top = stack.findIndex((el) => opaque(getComputedStyle(el).backgroundColor))
      const el = stack[top]
      if (!el || surfaces.has(el)) continue
      const box = el.getBoundingClientRect()
      if (box.width * box.height < SURFACE) continue
      surfaces.add(el)
      const paints = under(stack.slice(top))
      if (!paints) continue
      const rgb = mix(paints)
      if (light(rgb) > 0.4 !== (scheme === "light")) wrong.push(`${name(el)}, ${Math.round(box.width)}×${Math.round(box.height)}, is painted ${hex(rgb)}`)
    }

  let texts = 0
  const range = document.createRange()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement
    const said = node.textContent?.trim()
    if (!el || !said || el.closest("svg,.xterm,[aria-hidden=true],[aria-disabled=true],:disabled")) continue
    range.selectNodeContents(node)
    const box = [...range.getClientRects()].find((r) => r.width > 1 && r.height > 1)
    if (!box) continue
    const stack = document.elementsFromPoint(box.left + Math.min(box.width / 2, 40), box.top + box.height / 2)
    const at = stack.indexOf(el)
    if (at < 0) continue
    const paints = under(stack.slice(at))
    const style = getComputedStyle(el)
    if (!paints || style.webkitTextFillColor === "rgba(0, 0, 0, 0)") continue
    texts++
    const paper = mix(paints)
    const ink = mix([...paints, [style.color, opacity(el)]])
    const size = Number.parseFloat(style.fontSize)
    const good = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5
    const got = contrast(light(ink), light(paper))
    if (got < good - 0.05) (got < UNREADABLE ? wrong : thin).push(`"${said.replace(/\s+/g, " ").slice(0, 40)}" (${name(el)}) is ${hex(ink)} on ${hex(paper)}, a contrast of ${got.toFixed(1)}`)
  }
  return { colours, texts, thin, wrong }
}
