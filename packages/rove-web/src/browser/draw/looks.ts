import { px } from "./geometry.ts"

type Listed = readonly (readonly [name: string, initial: string])[]

const shaded = (value: string, by: number): string =>
  value.replace(
    /(-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px/g,
    (_, x, y, soft) => `${Number(x) * by}px ${Number(y) * -by}px ${Number(soft) * by}px`,
  )

let shade = 0
export const shadeBy = (by: number): void => {
  shade = by
}

const OUTLINES = /,(?![^(]*\))/

export const looseShadow = (cs: CSSStyleDeclaration): string => {
  if (shade === 0 || cs.boxShadow === "none" || !/^rgba|\/|^transparent/.test(cs.backgroundColor)) return ""
  const outer = cs.boxShadow.split(OUTLINES).filter((one) => !one.includes("inset"))
  return outer.length > 0 ? `background:#000;box-shadow:${shaded(outer.join(), shade)};` : ""
}

const listed = (cs: CSSStyleDeclaration, all: Listed): string => {
  let css = ""
  for (const [name, initial] of all) {
    const value = cs.getPropertyValue(name)
    if (value !== "" && value !== initial)
      css += `${name}:${shade > 0 && /shadow/.test(name) ? shaded(value, shade) : value};`
  }
  return css
}

const BOX: Listed = [
  ["background-color", "rgba(0, 0, 0, 0)"],
  ["border-top-left-radius", "0px"],
  ["border-top-right-radius", "0px"],
  ["border-bottom-right-radius", "0px"],
  ["border-bottom-left-radius", "0px"],
  ["box-shadow", "none"],
]
const EFFECTS: Listed = [
  ["opacity", "1"],
  ["filter", "none"],
  ["backdrop-filter", "none"],
  ["-webkit-backdrop-filter", "none"],
  ["mix-blend-mode", "normal"],
  ["isolation", "auto"],
  ["clip-path", "none"],
]
const BACKGROUND = ["image", "position", "size", "repeat", "origin", "clip", "blend-mode"]
const MASK = ["image", "position", "size", "repeat", "origin", "clip", "mode", "composite"]
const BORDER_IMAGE = ["source", "slice", "width", "outset", "repeat"]
const TEXT: Listed = [
  ["text-autospace", "no-autospace"],
  ["text-spacing-trim", "normal"],
  ["font-family", ""],
  ["font-size", ""],
  ["font-weight", "400"],
  ["font-style", "normal"],
  ["font-stretch", "100%"],
  ["font-variant-caps", "normal"],
  ["font-variant-numeric", "normal"],
  ["font-variant-ligatures", "normal"],
  ["font-variant-east-asian", "normal"],
  ["font-variant-position", "normal"],
  ["font-feature-settings", "normal"],
  ["font-variation-settings", "normal"],
  ["font-optical-sizing", "auto"],
  ["font-kerning", "auto"],
  ["font-synthesis", "weight style small-caps"],
  ["letter-spacing", "normal"],
  ["word-spacing", "0px"],
  ["color", ""],
  ["-webkit-text-stroke-width", "0px"],
  ["paint-order", "normal"],
  ["text-shadow", "none"],
  ["text-transform", "none"],
  ["text-rendering", "auto"],
  ["-webkit-font-smoothing", "auto"],
  ["direction", "ltr"],
  ["unicode-bidi", "normal"],
  ["writing-mode", "horizontal-tb"],
  ["text-orientation", "mixed"],
]
const LAYOUT: Listed = [
  "box-sizing",
  "float",
  "clear",
  "width",
  "height",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "vertical-align",
  "white-space",
  "text-align",
  "line-height",
  "text-indent",
  "order",
  "align-self",
  "justify-self",
  "z-index",
  "top",
  "right",
  "bottom",
  "left",
  "list-style-type",
  "object-fit",
  "text-overflow",
  "overflow-x",
  "overflow-y",
].map((name) => [name, ""] as const)
const INNER: Listed = [
  "flex-direction",
  "flex-wrap",
  "justify-content",
  "align-items",
  "align-content",
  "column-gap",
  "row-gap",
  "grid-template-columns",
  "grid-template-rows",
  "grid-auto-flow",
  "justify-items",
].map((name) => [name, ""] as const)
const VECTOR: Listed = [
  ["fill", ""],
  ["fill-opacity", "1"],
  ["fill-rule", "nonzero"],
  ["clip-rule", "nonzero"],
  ["stroke", "none"],
  ["stroke-width", "1px"],
  ["stroke-opacity", "1"],
  ["stroke-linecap", "butt"],
  ["stroke-linejoin", "miter"],
  ["stroke-miterlimit", "4"],
  ["stroke-dasharray", "none"],
  ["stroke-dashoffset", "0px"],
  ["stop-color", "rgb(0, 0, 0)"],
  ["stop-opacity", "1"],
  ["flood-color", "rgb(0, 0, 0)"],
  ["flood-opacity", "1"],
  ["lighting-color", "rgb(255, 255, 255)"],
  ["marker-start", "none"],
  ["marker-mid", "none"],
  ["marker-end", "none"],
  ["opacity", "1"],
  ["filter", "none"],
  ["clip-path", "none"],
  ["mix-blend-mode", "normal"],
  ["visibility", "visible"],
  ["color", ""],
  ["paint-order", "normal"],
  ["vector-effect", "none"],
  ["shape-rendering", "auto"],
  ["color-interpolation-filters", "linearrgb"],
]
const VECTOR_TEXT: Listed = [
  ["text-anchor", "start"],
  ["dominant-baseline", "auto"],
  ["alignment-baseline", "auto"],
  ["baseline-shift", "0px"],
  ["white-space", "normal"],
  ["text-decoration-line", "none"],
  ...TEXT.filter(([name]) => !/^(-webkit-text|color$|paint-order$)/.test(name)),
]
const CHROME = globalThis.navigator?.vendor === "Google Inc."
const SIDES = ["top", "right", "bottom", "left"] as const

const sideOf = (cs: CSSStyleDeclaration, side: string): string => {
  const [wide, style, color] = ["width", "style", "color"].map((name) => cs.getPropertyValue(`border-${side}-${name}`))
  const pale = CHROME && /set$/.test(style ?? "") && color === "rgb(0, 0, 0)" && cs.display.startsWith("table")
  return px(wide ?? "") > 0 ? `border-${side}:${wide} ${style} ${pale ? "#eee" : color};` : ""
}

export const bordersOf = (cs: CSSStyleDeclaration): string => {
  let css = SIDES.map((side) => sideOf(cs, side)).join("")
  if (css && cs.getPropertyValue("border-image-source") !== "none")
    for (const name of BORDER_IMAGE) css += `border-image-${name}:${cs.getPropertyValue(`border-image-${name}`)};`
  return css
}

export const backgroundOf = (cs: CSSStyleDeclaration): string => {
  if (cs.backgroundImage === "none")
    return cs.backgroundClip === "border-box" ? "" : `background-clip:${cs.backgroundClip};`
  let css = ""
  for (const name of BACKGROUND) css += `background-${name}:${cs.getPropertyValue(`background-${name}`)};`
  return /\btext\b/.test(cs.backgroundClip) ? `${css}-webkit-background-clip:text;` : css
}

const maskOf = (cs: CSSStyleDeclaration): string => {
  const from = cs.getPropertyValue("mask-image") ? "mask" : "-webkit-mask"
  if (!/url|gradient/.test(cs.getPropertyValue(`${from}-image`))) return ""
  let css = ""
  for (const name of MASK) {
    const value = cs.getPropertyValue(`${from}-${name}`)
    if (value) css += `${from}-${name}:${value};`
  }
  return css
}

export const outlineOf = (cs: CSSStyleDeclaration): string =>
  cs.outlineStyle === "none" || px(cs.outlineWidth) === 0
    ? ""
    : `outline:${cs.outlineWidth} ${cs.outlineStyle} ${cs.outlineColor};outline-offset:${cs.outlineOffset};`

export const boxLook = (cs: CSSStyleDeclaration, borders = true): string =>
  `${listed(cs, BOX)}${backgroundOf(cs)}${borders ? bordersOf(cs) : ""}${outlineOf(cs)}`

export const effectsOf = (cs: CSSStyleDeclaration): string => `${listed(cs, EFFECTS)}${maskOf(cs)}`

export const textLook = (cs: CSSStyleDeclaration): string => {
  const fill = cs.webkitTextFillColor
  const stroke = px(cs.webkitTextStrokeWidth) > 0 ? `-webkit-text-stroke-color:${cs.webkitTextStrokeColor};` : ""
  return `${listed(cs, TEXT)}${fill && fill !== cs.color ? `-webkit-text-fill-color:${fill};` : ""}${stroke}`
}

export const layoutOf = (cs: CSSStyleDeclaration): string =>
  `flex:none;grid-area:${cs.gridArea || "auto"};${listed(cs, LAYOUT)}`

export const innerOf = (cs: CSSStyleDeclaration): string => listed(cs, INNER)

export const vectorLook = (cs: CSSStyleDeclaration, words: boolean): string =>
  `${listed(cs, VECTOR)}${words ? listed(cs, VECTOR_TEXT) : ""}${maskOf(cs)}`

export const lineOf = (cs: CSSStyleDeclaration): string | null =>
  cs.textDecorationLine === "none" || cs.textDecorationLine === ""
    ? null
    : `text-decoration:${cs.textDecorationLine} ${cs.textDecorationStyle} ${cs.textDecorationColor};text-decoration-thickness:${cs.textDecorationThickness || "auto"};text-underline-offset:${cs.textUnderlineOffset || "auto"};`
