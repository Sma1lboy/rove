const top = (v: string, by: RegExp = /\s/): string[] => {
  const out: string[] = []
  let d = 0,
    cur = "",
    q = ""
  for (const c of v) {
    if (q) {
      cur += c
      if (c === q) q = ""
      continue
    }
    if (c === '"' || c === "'") q = c
    if (c === "(") d++
    if (c === ")") d--
    if (d === 0 && by.test(c)) {
      if (cur) out.push(cur)
      cur = ""
    } else cur += c
  }
  if (cur) out.push(cur)
  return out
}
const SIDES = ["top", "right", "bottom", "left"]
const four = (v: string) => {
  const [a, b = a, c = a, d = b] = top(v)
  return [a, b, c, d] as string[]
}
const STYLE = /^(none|hidden|solid|dashed|dotted|double)$/
const WIDTH = /^(-?[\d.]|calc|var\(--(hairline|tw-border)|thin|medium|max|min)/
function line(p: string, v: string): [string, string][] {
  if (/^(inherit|initial)$/.test(v))
    return [
      [`${p}-width`, v],
      [`${p}-style`, v],
      [`${p}-color`, v],
    ]
  let w = "3px",
    s = "none",
    c = "currentcolor"
  for (const x of top(v))
    if (STYLE.test(x)) s = x
    else if (WIDTH.test(x)) w = x
    else c = x
  return [
    [`${p}-width`, w],
    [`${p}-style`, s],
    [`${p}-color`, c],
  ]
}
export function expand(p: string, v: string): [string, string][] {
  const all = (names: string[], vals: string[]) => names.map((n, i) => [n, vals[i]!] as [string, string])
  const pair = (a: string, b: string): [string, string][] => {
    const [x, y = x] = top(v)
    return [
      [a, x!],
      [b, y!],
    ]
  }
  switch (p) {
    case "margin":
    case "padding":
      return all(
        SIDES.map((s) => `${p}-${s}`),
        four(v),
      )
    case "inset":
      return all(SIDES, four(v))
    case "margin-inline":
    case "padding-inline": {
      const b = p.split("-")[0]
      return pair(`${b}-left`, `${b}-right`)
    }
    case "margin-block":
    case "padding-block": {
      const b = p.split("-")[0]
      return pair(`${b}-top`, `${b}-bottom`)
    }
    case "inset-inline":
      return pair("left", "right")
    case "inset-block":
      return pair("top", "bottom")
    case "border-width":
    case "border-style":
    case "border-color": {
      const k = p.slice(7)
      return all(
        SIDES.map((s) => `border-${s}-${k}`),
        four(v),
      )
    }
    case "border":
      return SIDES.flatMap((s) => line(`border-${s}`, v))
    case "border-top":
    case "border-right":
    case "border-bottom":
    case "border-left":
      return line(p, v)
    case "border-inline-width":
    case "border-inline-style": {
      const k = p.slice(14)
      return [
        [`border-left-${k}`, v],
        [`border-right-${k}`, v],
      ]
    }
    case "outline":
      return line("outline", v)
    case "border-radius":
      return all(
        [
          "border-top-left-radius",
          "border-top-right-radius",
          "border-bottom-right-radius",
          "border-bottom-left-radius",
        ],
        four(v.split("/")[0]!),
      )
    case "gap":
      return pair("row-gap", "column-gap")
    case "overflow":
      return pair("overflow-x", "overflow-y")
    case "place-items":
      return pair("align-items", "justify-items")
    case "container": {
      const [a, b] = v.split("/").map((x) => x.trim())
      return [
        ["container-name", a!],
        ["container-type", b ?? "normal"],
      ]
    }
    case "block-size":
      return [["height", v]]
    case "flex": {
      if (v === "none")
        return [
          ["flex-grow", "0"],
          ["flex-shrink", "0"],
          ["flex-basis", "auto"],
        ]
      if (v === "initial" || v === "0 auto")
        return [
          ["flex-grow", "0"],
          ["flex-shrink", "1"],
          ["flex-basis", "auto"],
        ]
      if (v === "auto")
        return [
          ["flex-grow", "1"],
          ["flex-shrink", "1"],
          ["flex-basis", "auto"],
        ]
      const x = top(v),
        n = x.filter((y) => /^[\d.]+$/.test(y)),
        b = x.find((y) => !/^[\d.]+$/.test(y))
      return [
        ["flex-grow", n[0] ?? "1"],
        ["flex-shrink", n[1] ?? "1"],
        ["flex-basis", b ?? (n[2] !== undefined ? "0px" : "0%")],
      ]
    }
    case "background":
      return /gradient\(/.test(v)
        ? [
            ["background-image", v],
            ["background-color", "transparent"],
          ]
        : [
            [
              "background-color",
              v === "0 0" || v === "none"
                ? "transparent"
                : top(v)
                    .filter((x) => !/^(padding|border|content)-box$/.test(x))
                    .join(" "),
            ],
            ["background-image", "none"],
          ]
    case "grid-column":
    case "grid-row": {
      const [a, b = "auto"] = v.split("/").map((x) => x.trim())
      return [
        [`${p}-start`, a!],
        [`${p}-end`, b],
      ]
    }
    case "grid-area": {
      const [a, b = a, c = "auto", d = "auto"] = v.split("/").map((x) => x.trim())
      return [
        ["grid-row-start", a!],
        ["grid-column-start", b!],
        ["grid-row-end", c],
        ["grid-column-end", d],
      ]
    }
    case "font": {
      const n = ["font-size", "line-height", "font-family", "font-weight", "font-style"]
      if (v === "inherit") return n.map((x) => [x, v])
      const m = /^(.*?)\s*\/\s*(\S+)\s+(.*)$/.exec(v)
      const size = top(m?.[1] ?? "")
      return m
        ? [
            ["font-size", size.at(-1)!],
            ["line-height", m[2]!],
            ["font-family", m[3]!],
            ["font-weight", size.length > 1 ? size[0]! : "normal"],
            ["font-style", "normal"],
          ]
        : (([size, ...family]) =>
            [
              ["font-size", size!],
              ["line-height", "normal"],
              ["font-family", family.join(" ")],
              ["font-weight", "normal"],
              ["font-style", "normal"],
            ] as [string, string][])(top(v))
    }
    default:
      return [[p, v]]
  }
}
