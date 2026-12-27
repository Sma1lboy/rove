import type { Bounds, Node } from "./native.ts"
import type { Page } from "./scenes.ts"

export interface Text {
  readonly text: string
  readonly box: Bounds
  readonly font?: string
  readonly color?: string
  readonly key?: string
}

export function webTexts(page: Page): Promise<Text[]> {
  return page.evaluate(() => {
    const seen: {
      text: string
      box: { x: number; y: number; width: number; height: number }
      font: string
      color: string
      key: string
    }[] = []
    const round = (n: number) => Math.round(n * 10) / 10
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      const own = [...el.childNodes].filter((node) => node.nodeType === 3 && node.textContent?.trim())
      const typed = el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement
      if (!own.length && !typed) continue
      const range = document.createRange()
      range.selectNodeContents(el)
      const r = (typed ? el : range).getBoundingClientRect()
      const style = getComputedStyle(el)
      if (
        r.width < 1 ||
        r.height < 1 ||
        r.bottom < 0 ||
        r.top > innerHeight ||
        r.right < 0 ||
        r.left > innerWidth ||
        style.visibility === "hidden"
      )
        continue
      const text = typed ? el.value || el.placeholder : own.map((node) => node.textContent).join("")
      seen.push({
        text: text.trim().replace(/\s+/g, " ").slice(0, 120),
        box: { x: round(r.x), y: round(r.y), width: round(r.width), height: round(r.height) },
        font: `${style.fontSize}/${style.lineHeight} ${style.fontWeight} ${style.fontFamily.split(",")[0]}`,
        color: style.color,
        key: el.closest("[data-tp-part]")?.getAttribute("data-tp-part") ?? (el.closest(".rail") ? "rail" : ""),
      })
    }
    return seen
  })
}

export function nativeTexts(nodes: readonly Node[]): Text[] {
  return nodes
    .filter((node) => node.bounds && (node.label || node.value))
    .map((node) => ({
      text: String(node.value || node.label)
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, 120),
      box: node.bounds!,
      key: node.key === undefined ? node.role : `${node.role} ${node.key}`,
    }))
}

export function matched(web: readonly Text[], native: readonly Text[]): { web: Text; native: Text }[] {
  const left = [...native]
  return web.flatMap((one) => {
    const at = left.findIndex((other) => other.text === one.text && !other.key?.startsWith("button"))
    return at < 0 ? [] : [{ web: one, native: left.splice(at, 1)[0]! }]
  })
}
