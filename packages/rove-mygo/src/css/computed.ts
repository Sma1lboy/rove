export const INHERIT =
  "color font-size line-height font-family font-weight font-style letter-spacing text-align white-space cursor visibility user-select direction text-transform overflow-wrap word-break pointer-events caret-color font-variant-numeric tab-size text-wrap fill stroke stroke-width stroke-linecap stroke-linejoin".split(
    " ",
  )

export const inherits = new Set(INHERIT)

export interface Vars {
  own: Map<string, string>
  up: Vars | null
}

export interface Inh {
  id: number
  v: Record<string, string>
  fs: number
  vars: Vars
}

export interface Comp {
  id: number
  sp: Map<string, string>
  own: Map<string, string>
  inh: Inh
  up: Inh
  r: Map<string, string | undefined>
  states: [string, Map<string, string>][]
  display: string
  parent: Comp | null
}

export const ROOT: Inh = {
  id: 0,
  fs: 16,
  vars: { own: new Map(), up: null },
  v: {
    color: "#000",
    "font-size": "16",
    "line-height": "normal",
    "font-family": "sans-serif",
    "font-weight": "400",
    "font-style": "normal",
    "letter-spacing": "normal",
    "text-align": "start",
    "white-space": "normal",
    cursor: "auto",
    visibility: "visible",
    "user-select": "auto",
    direction: "ltr",
  },
}
