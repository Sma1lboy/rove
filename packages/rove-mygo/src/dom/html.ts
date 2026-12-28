import { Nd, Txt } from "./node.ts"
const G = globalThis as any

export function html(root: Nd, s: string) {
  let at: Nd = root
  const un = (t: string) =>
    t.replace(
      /&(lt|gt|amp|quot|#39|nbsp);/g,
      (_, k) => (({ lt: "<", gt: ">", amp: "&", quot: '"', "#39": "'", nbsp: "\u00a0" }) as any)[k],
    )
  for (const m of s.matchAll(
    /<!--[\s\S]*?-->|<(\/?)([\w:-]+)((?:\s+[\w:@.-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g,
  )) {
    if (m[5]) at.appendChild(new Txt(un(m[5])))
    else if (m[1]) {
      if (at !== root) at = at.parentNode
    } else if (m[2]) {
      const svg = m[2] === "svg" || (at as any).namespaceURI?.endsWith("svg")
      const e = svg ? G.document.createElementNS("http://www.w3.org/2000/svg", m[2]) : G.document.createElement(m[2])
      for (const a of m[3]!.matchAll(/([\w:@.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g))
        e.setAttribute(a[1], un(a[2] ?? a[3] ?? a[4] ?? ""))
      at.appendChild(e)
      if (!m[4] && !/^(br|img|input|hr|meta|link)$/.test(m[2])) at = e
    }
  }
}
