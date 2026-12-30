import { BLANK, HATCH, filesOf } from "./files.ts"
import { type Face, type Used, facesIn, fitting, fontCss, hasUnread } from "./fonts.ts"
import { type Edges, type Matrix, areaOf, hull, meet, touches } from "./geometry.ts"
import { type Part, escaped, sheetOf } from "./sheet.ts"

export const LOST = ["image", "video", "canvas", "frame", "part", "tilt", "font"] as const
export type Lost = (typeof LOST)[number]

export interface Gap {
  readonly what: Lost
  readonly share: number
  readonly marked: boolean
}

export interface Drawing {
  readonly svg: string
  readonly width: number
  readonly height: number
  readonly gaps: readonly Gap[]
}

export interface Scene {
  readonly desk: Desk
  readonly doc: Document
  readonly view: Edges
  readonly top: Matrix
  readonly styleOf: (el: Element, pseudo?: string) => CSSStyleDeclaration
}

export interface Place {
  readonly m: Matrix
  readonly part: Part
  readonly up: Place | null
  readonly holds: boolean
  readonly pins: boolean
  readonly clips: boolean
  readonly flex: boolean
  readonly flips: boolean
  readonly lines: readonly string[]
  readonly cut: Cut | null
  readonly letter: CSSStyleDeclaration | null
}

export interface Cut {
  readonly left: number
  readonly right: number
  readonly bottom: number
  readonly clamps: boolean
}

export type Pair = readonly [x: number, y: number]

interface Job {
  readonly token: string
  readonly load: () => Promise<string | null>
  readonly or: string
  readonly lost: () => void
}

export const SVG = "http://www.w3.org/2000/svg"
export const FIRST: Omit<Place, "m" | "part"> = {
  up: null,
  holds: true,
  pins: true,
  clips: false,
  flex: false,
  flips: false,
  lines: [],
  cut: null,
  letter: null,
}
const NESTED = /^(symbol|linearGradient|radialGradient|clipPath|mask|pattern|marker|filter)$/
const RESET =
  "*{grid-area:1/1;place-self:start;box-sizing:border-box;min-width:0;min-height:0;animation:none!important;transition:none!important}div,span,li{margin:0;padding:0;border:0 solid}div{display:grid;grid:100%/100%}span{white-space:pre;width:max-content}img{display:block;max-width:none}"

export type Desk = ReturnType<typeof deskOf>

export function deskOf(win: Window & typeof globalThis, width: number, height: number) {
  const files = filesOf(win)
  const sheet = sheetOf()
  const gaps: { what: Lost; box: Edges }[] = []
  const marks: Edges[] = []
  const used = new Map<string, Used>()
  const docs = new Set<Document>()
  const jobs = new Map<string, Job>()
  const refs = new Map<string, Document | ShadowRoot>()
  const drawnIds = new Set<string>()
  const sprites = new Map<string, readonly [name: string, token: string]>()
  const numbers = new WeakMap<Element, number>()
  let last = 0
  const url = (to: string, doc: Document) => new URL(to, doc.baseURI).href

  const later = (key: string, load: Job["load"], or: string, lost: () => void): string => {
    const had = jobs.get(key)
    if (had) return had.token
    const token = `@@rove${jobs.size}@@`
    jobs.set(key, { token, load, or, lost })
    return token
  }
  const miss = (what: Lost, r: Edges, { top, view }: Pick<Scene, "top" | "view">) => {
    const box = meet(hull(top, meet(r, view)), { left: 0, top: 0, right: width, bottom: height })
    if (areaOf(meet(r, view)) > 0 && areaOf(box) > 0) gaps.push({ what, box })
  }

  return {
    win,
    files,
    sheet,
    later,
    miss,
    nth: (el: Element): number => {
      const n = numbers.get(el) ?? ++last
      numbers.set(el, n)
      return n
    },
    mark: (r: Edges, { top }: Scene) => void marks.push(hull(top, r)),
    seen: (doc: Document) => void docs.add(doc),
    refer: (id: string, from: Node) => void refs.set(id, from.getRootNode() as Document | ShadowRoot),
    has: (id: string) => void drawnIds.add(id),
    picture: (to: string, r: Edges, scene: Scene, or = HATCH) =>
      later(
        `file ${to}`,
        () => files.data(url(to, scene.doc)),
        or,
        () => miss("image", r, scene),
      ),
    linked: (css: string, scene: Scene, r: Edges): string =>
      css.includes("url(")
        ? css.replace(/url\("((?:[^"\\]|\\.)*)"\)/g, (_, raw: string) => {
            const to = raw.replace(/\\(.)/g, "$1")
            const [page, id] = to.split("#")
            if (id && (page === "" || page === scene.doc.URL.split("#")[0])) {
              refs.set(id, scene.doc)
              return `url("#${id}")`
            }
            if (to.startsWith("data:")) return `url("${to.replaceAll('"', "%22")}")`
            return `url("${later(
              `file ${to}`,
              () => files.data(url(to, scene.doc)),
              BLANK,
              () => miss("image", r, scene),
            )}")`
          })
        : css,
    fontUse: (cs: CSSStyleDeclaration, text: string) => {
      const key = `${cs.fontFamily}|${cs.fontWeight}|${cs.fontStyle}`
      const one = used.get(key) ?? {
        families: cs.fontFamily,
        weight: cs.fontWeight,
        style: cs.fontStyle,
        points: new Set<number>(),
      }
      used.set(key, one)
      for (const c of cs.textTransform === "none" ? text : text + text.toUpperCase() + text.toLowerCase())
        one.points.add(c.codePointAt(0) as number)
    },
    sprite: (to: string, id: string, r: Edges, scene: Scene): string => {
      const file = url(to, scene.doc)
      const key = `${file}#${id}`
      const name = sprites.get(key)?.[0] ?? `rove-${sprites.size}-${id}`
      const load = async () => {
        const text = await files.text(file)
        const found = text && new win.DOMParser().parseFromString(text, "image/svg+xml").getElementById(id)
        if (!found) return null
        found.setAttribute("id", name)
        return new win.XMLSerializer().serializeToString(found)
      }
      sprites.set(key, [name, later(`sprite ${key}`, load, "", () => miss("image", r, scene))])
      return name
    },
    finish: async (home: Part): Promise<Drawing> => {
      const defs: string[] = []
      for (let more = true; more; ) {
        more = false
        for (const [id, owner] of [...refs]) {
          if (drawnIds.has(id)) continue
          drawnIds.add(id)
          const found = owner.getElementById?.(id) ?? win.document.getElementById(id)
          if (!found) continue
          more = true
          for (const one of [found, ...found.querySelectorAll("*")])
            for (const { value } of one.attributes)
              for (const [, next = ""] of value.matchAll(/(?:url\(["']?|^)#([^"')\s]+)/g)) refs.set(next, owner)
          const text = new win.XMLSerializer().serializeToString(found)
          defs.push(NESTED.test(found.localName) ? text : `<defs>${text}</defs>`)
        }
      }
      const body = sheet.write(home)
      const faces: Face[] = []
      const answers = new Map<string, string>()
      await Promise.all([
        ...[...docs].map(async (doc) => faces.push(...(await facesIn(doc, files)))),
        ...[...jobs.values()].map(async ({ token, load, or, lost }) => {
          const got = await load().catch(() => null)
          if (got === null) lost()
          answers.set(token, got ?? or)
        }),
      ])
      const wanted = new Set([...used.values()].flatMap((one) => fitting(faces, one)))
      const fonts = await fontCss([...wanted], files)
      if (fonts.lost || [...docs].some((doc) => hasUnread(doc, faces, used.values())))
        gaps.push({ what: "font", box: { left: 0, top: 0, right: 0, bottom: 0 } })
      const fill = (text: string) =>
        text.replace(/@@rove\d+@@/g, (token) => {
          const got = answers.get(token) ?? ""
          return got.startsWith("data:") ? escaped(got) : got
        })
      const store = [...defs, ...[...sprites.values()].map(([, token]) => token)].join("")
      const hidden = store
        ? `<svg xmlns="${SVG}" xmlns:xlink="http://www.w3.org/1999/xlink" width="0" height="0" style="position:absolute">${store}</svg>`
        : ""
      const page = `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${width}px;height:${height}px;overflow:hidden;font:16px serif;color:#000"><style>${RESET}\n${escaped(fonts.css)}\n${fill(escaped(sheet.text()))}</style>${fill(hidden)}${fill(body)}</div>`
      return {
        svg: `<svg xmlns="${SVG}" width="${Math.ceil(width)}" height="${Math.ceil(height)}"><foreignObject x="0" y="0" width="${width}" height="${height}">${page}</foreignObject></svg>`,
        width,
        height,
        gaps: gaps.map(({ what, box }) => ({
          what,
          share: areaOf(box) / (width * height),
          marked: marks.some((one) => touches(one, box)),
        })),
      }
    },
  }
}
