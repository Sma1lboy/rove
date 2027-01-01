import { El } from "../dom/element.ts"
import { hooks } from "../dom/hooks.ts"
import { compute, get } from "./cascade.ts"
import { candidates, matched } from "./match.ts"

export function pseudos(el: El) {
  const had: any[] = [el.pb, el.pa]
  for (const [w, k] of [
    ["before", "pb"],
    ["after", "pa"],
  ] as const) {
    if (!candidates(el, w).list.length) {
      el[k] = undefined
      continue
    }
    const mk = matched(el, w),
      C = mk && compute(mk, undefined, el.C!, /flex|grid/.test(el.C!.display)),
      content = C && get(C, "content")
    const was = el[k]
    el[k] =
      C && content && content !== "none" && content !== "normal" && C.display !== "none"
        ? Object.assign(was ?? {}, {
            pseudo: true,
            parentElement: el,
            isConnected: true,
            C,
            text: /^(["'])(.*)\1$/.exec(content)?.[2] ?? "",
            up: el,
            bd: true,
          })
        : undefined
  }
  if (el.localName === "li" && !el.pb && /^(block|list-item)$/.test(el.C!.display)) el.pb = marker(el)
  if (el.localName === "textarea" || el.localName === "input") {
    const mk = matched(el, "placeholder")
    el.pp = mk ? compute(mk, undefined, el.C!, false) : undefined
  }
  for (const pseudo of had)
    if (pseudo && pseudo !== el.pb && pseudo !== el.pa) {
      pseudo.isConnected = false
      hooks.gone(pseudo)
    }
}

function marker(el: any) {
  const list = el.parentElement,
    type = list?.C && get(list.C, "list-style-type")
  if (type !== "disc" && type !== "decimal") return
  const { fs, v } = el.C.inh,
    lh = v["line-height"],
    rise = Math.round(fs * 0.967),
    off = Math.floor((rise * 2) / 3),
    d = Math.floor((off + 1) / 2),
    dot = type === "disc"
  const lead = lh === "normal" ? 0 : ((/px$/.test(lh) ? Number.parseFloat(lh) : +lh * fs) - fs * 1.19) / 2
  const css = dot
    ? {
        left: `${-off - 8}px`,
        top: `${Math.round(lead + (3 * (rise - off)) / 2)}px`,
        width: `${d}px`,
        height: `${d}px`,
        "background-color": "currentcolor",
        ...Object.fromEntries(
          ["top-left", "top-right", "bottom-left", "bottom-right"].map((c) => [`border-${c}-radius`, "99px"]),
        ),
      }
    : { right: "100%", top: "0px", "white-space": "pre" }
  const n =
    (+(list.getAttribute("start") ?? 1) || 1) + [...list.children].filter((x: any) => x.localName === "li").indexOf(el)
  return {
    pseudo: true,
    marker: true,
    parentElement: el,
    isConnected: true,
    C: compute("", new Map(Object.entries({ display: "block", position: "absolute", ...css })), el.C, true),
    text: dot ? "" : `${n}. `,
    up: el,
    bd: true,
  }
}
