import { computeFresh, get } from "../css/cascade.ts"
import type { Comp } from "../css/computed.ts"
import { matchFresh, matched } from "../css/match.ts"
import { blockify } from "../css/restyle.ts"
import { document } from "../dom/document.ts"
import type { El } from "../dom/element.ts"

const G = globalThis as any

function snapshot(c: Comp) {
  return JSON.stringify([
    c.display,
    c.inh.fs,
    c.inh.v,
    [...c.sp].map(([name, value]) => [name, value, get(c, name)]),
    c.states.map(([name, diff]) => [name, [...diff]]),
  ])
}

G.__staleStyles = () => {
  G.__flushStyle()
  const first: string[] = []
  let elements = 0,
    wrong = 0
  const walk = (el: El, parent: Comp | null) => {
    elements++
    const mk = matchFresh(el)
    const fresh = computeFresh(mk, el.inline, parent, blockify(mk, parent))
    const pseudo = ["before", "after", "placeholder"].find((w) => matched(el, w) !== matchFresh(el, w))
    if (el.mk !== mk || matched(el) !== mk || pseudo || !el.C || snapshot(el.C) !== snapshot(fresh)) {
      wrong++
      if (first.length < 5)
        first.push(`${el.localName}.${el.className} ${pseudo ?? ""}: shows ${el.mk}, from scratch ${mk}`.slice(0, 400))
    }
    for (let c = el.firstElementChild; c; c = c.nextElementSibling) walk(c, fresh)
  }
  walk(document.documentElement, null)
  return { elements, wrong, first }
}
