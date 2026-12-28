import { ALIGN } from "./align.ts"

const LH = {
  sans: [11, 12, 13, 15, 16, 17, 18, 18, 20, 21, 22, 23, 24, 26, 27, 28, 29, 30, 32, 33, 34, 35, 37, 38],
  mono: [12, 13, 14, 16, 17, 18, 20, 21, 22, 23, 25, 26, 27, 29, 30, 31, 34, 35, 36, 37, 39, 40, 41, 43],
}

export const normal = (fs: number, family: string) =>
  (MONO.test(family) ? LH.mono : LH.sans)[Math.round(fs) - 9] ?? Math.round(fs * (MONO.test(family) ? 1.32 : 1.19))

export const MONO = /mono|menlo|courier|consolas/i

const font = (f: string) => /KaTeX_\w+/.exec(f)?.[0] ?? (MONO.test(f) ? "JetBrains Mono, Menlo" : "")

export function textStyle(o: any, v: any, fs: number, ref: any, rfs: number) {
  if (v.color !== ref.color) o.color = v.color
  if (fs !== rfs) o.fs = fs
  if (v["font-family"] !== ref["font-family"] && font(v["font-family"]) !== font(ref["font-family"]))
    o.ff = font(v["font-family"])
  if (v["font-weight"] !== ref["font-weight"]) o.fw = +v["font-weight"]
  if (v["font-style"] !== ref["font-style"]) o.it = v["font-style"] === "italic"
  if (v["letter-spacing"] !== ref["letter-spacing"]) o.ls = Number.parseFloat(v["letter-spacing"]) || 0
  if (v["text-align"] !== ref["text-align"])
    o.ta = ALIGN[v["text-align"].replace("left", "start").replace("right", "end")] ?? "start"
  if (
    v["line-height"] !== ref["line-height"] ||
    fs !== rfs ||
    (v["line-height"] === "normal" && v["font-family"] !== ref["font-family"])
  ) {
    const l = v["line-height"]
    o.lh = l === "normal" ? normal(fs, v["font-family"]) : l.endsWith("px") ? Number.parseFloat(l) : +l * fs
  }
  const tn = (x: any) => /tabular/.test(x["font-variant-numeric"] ?? "")
  if (tn(v) !== tn(ref)) o.ft = tn(v) ? "tnum" : ""
  const nw = (x: any) => /^(nowrap|pre)$/.test(x["white-space"])
  if (nw(v) !== nw(ref)) o.nw = nw(v)
  if (v["user-select"] !== ref["user-select"]) o.us = v["user-select"]
}

export const ROOTREF: any = {
  color: "",
  "font-family": "",
  "font-weight": "400",
  "font-style": "normal",
  "letter-spacing": "normal",
  "text-align": "start",
  "line-height": "normal",
  "white-space": "normal",
  "user-select": "auto",
}
