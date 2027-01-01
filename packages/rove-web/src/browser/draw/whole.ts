import type { Lost, Pair, Place, Scene } from "./desk.ts"
import { BLANK, HATCH } from "./files.ts"
import { drawBars } from "./frame.ts"
import { type Edges, placed, px } from "./geometry.ts"
import { boxLook, outlineOf, textLook } from "./looks.ts"
import { drawPseudos } from "./pseudo.ts"
import { copied, escaped, part } from "./sheet.ts"
import { FIELDS, schemeOf } from "./tree.ts"

const HEAVY = 2_000_000
const ALWAYS_NATIVE = /^(checkbox|radio|range|color|file)$/
const probes = new WeakMap<Document, Map<string, string>>()

const faceOf = (cs: CSSStyleDeclaration) =>
  [
    cs.borderTopWidth,
    cs.borderTopStyle,
    cs.borderTopColor,
    cs.borderTopLeftRadius,
    cs.backgroundColor,
    cs.backgroundImage,
    cs.boxShadow,
  ].join()

export function isNative(el: Element, cs: CSSStyleDeclaration, scene: Scene): boolean {
  const { doc, styleOf } = scene
  const tag = el.localName
  if (tag !== "button" && tag !== "textarea" && !FIELDS.has(tag)) return false
  if (cs.appearance === "none") return false
  const { type = "", disabled = false } = el as HTMLInputElement
  if (tag === "progress" || tag === "meter" || (tag === "input" && ALWAYS_NATIVE.test(type))) return true
  const scheme = schemeOf(cs, doc)
  const known = probes.get(doc) ?? new Map<string, string>()
  probes.set(doc, known)
  const key = `${tag} ${type} ${disabled} ${scheme}`
  let face = known.get(key)
  if (face === undefined) {
    const host = doc.createElement("div")
    host.style.cssText = `all:initial;position:fixed;visibility:hidden;color-scheme:${scheme}`
    const probe = doc.createElement(tag) as HTMLInputElement
    if (tag !== "textarea" && tag !== "select") probe.type = type
    probe.disabled = disabled
    host.attachShadow({ mode: "closed" }).append(probe)
    doc.documentElement.append(host)
    face = faceOf(styleOf(probe))
    host.remove()
    known.set(key, face)
  }
  return face === faceOf(cs)
}

const penned = (from: CanvasImageSource, w: number, h: number, doc: Document): HTMLCanvasElement | null => {
  const copy = doc.createElement("canvas")
  copy.width = Math.max(1, Math.round(w))
  copy.height = Math.max(1, Math.round(h))
  const pen = copy.getContext("2d")
  pen?.drawImage(from, 0, 0, copy.width, copy.height)
  return pen && copy
}

const nextFrame = (win: Window) =>
  new Promise<void>((done) => {
    const late = win.setTimeout(done, 100)
    win.requestAnimationFrame(() => {
      win.clearTimeout(late)
      done()
    })
  })

async function canvasData(canvas: HTMLCanvasElement, { doc, desk }: Scene): Promise<string | null> {
  for (let tries = 0; tries < 4; tries++) {
    const seen = penned(canvas, 48, 48, doc)?.getContext("2d")?.getImageData(0, 0, 48, 48).data
    if (seen?.some((n) => n !== 0)) return penned(canvas, canvas.width, canvas.height, doc)?.toDataURL() ?? null
    if (canvas.getContext("2d")) return BLANK
    await nextFrame(desk.win)
  }
  return null
}

async function imageData(
  img: HTMLImageElement,
  wide: number,
  fills: boolean,
  { doc, desk }: Scene,
): Promise<string | null> {
  const shrunk = (most: number) => {
    const scale = Math.min(1, (most * Math.max(wide, 1)) / img.naturalWidth)
    return penned(img, img.naturalWidth * scale, img.naturalHeight * scale, doc)?.toDataURL("image/webp", 0.95) ?? null
  }
  const data = await desk.files.data(img.currentSrc || img.src)
  if (data && data !== BLANK && data.length < HEAVY) return data
  try {
    return data && data !== BLANK && !fills ? data : shrunk(2 * desk.win.devicePixelRatio)
  } catch {
    return data
  }
}

async function videoData(video: HTMLVideoElement, { doc, desk }: Scene): Promise<string | null> {
  const waits = video.readyState < 2 || (video.paused && video.currentTime === 0 && video.played.length === 0)
  const cover = waits && video.poster ? await desk.files.data(video.poster) : null
  if (cover || video.readyState < 2) return cover ?? (video.poster ? null : BLANK)
  return penned(video, video.videoWidth, video.videoHeight, doc)?.toDataURL("image/webp", 0.95) ?? null
}

export function drawWhole(
  el: Element,
  cs: CSSStyleDeclaration,
  r: Edges,
  place: Place,
  scene: Scene,
  content: Pair,
  room: Pair,
  size: Pair,
  edge: Pair,
): void {
  const { desk } = scene
  const tag = el.localName
  const fit = `object-fit:${cs.objectFit};object-position:${cs.objectPosition};image-rendering:${cs.imageRendering};`
  const picture = (src: string, css = fit, alt = "") =>
    void place.part.kids.push(part("img", css, placed(...content, ...room), true, [], { src, alt }))
  const taken = (what: Lost, load: () => Promise<string | null>) =>
    picture(desk.later(`${what} ${desk.nth(el)}`, load, HATCH, () => desk.miss(what, r, scene)))
  if (tag === "img") {
    const img = el as HTMLImageElement
    if (!(img.currentSrc || img.src) || (img.complete && img.naturalWidth === 0)) {
      if (img.alt || img.src) picture("data:,", `${textLook(cs)}display:inline-block;`, img.alt)
      return
    }
    taken("image", () => imageData(img, room[0], cs.objectFit === "fill", scene))
    return
  }
  if (tag === "canvas") {
    const canvas = el as HTMLCanvasElement
    if (canvas.width * canvas.height > 0) taken("canvas", () => canvasData(canvas, scene))
    return
  }
  if (tag === "video" || tag === "textarea" || FIELDS.has(tag)) {
    if (tag === "video") taken("video", () => videoData(el as HTMLVideoElement, scene))
    else if (tag === "textarea") drawArea(el as HTMLTextAreaElement, cs, place, scene, content, size)
    else drawField(el as HTMLInputElement, cs, r, place, scene, size, edge)
    return
  }
  if (tag === "math") {
    place.part.kids.push(part("div", `${textLook(cs)}display:block;`, placed(...content, ...room), true, [copied(el)]))
    return
  }
  desk.miss(/frame$/.test(tag) ? "frame" : "part", r, scene)
  picture(HATCH, "object-fit:fill;")
}

function drawArea(
  area: HTMLTextAreaElement,
  cs: CSSStyleDeclaration,
  place: Place,
  scene: Scene,
  content: Pair,
  size: Pair,
): void {
  const text = area.value || area.placeholder
  const hint = area.value ? "" : `color:${scene.styleOf(area, "::placeholder").color};`
  const [left, top, right] = [cs.paddingLeft, cs.paddingTop, cs.paddingRight].map(px) as [number, number, number]
  scene.desk.fontUse(cs, text)
  if (isNative(area, cs, scene))
    place.part.kids.push(
      part("textarea", `color-scheme:${schemeOf(cs, scene.doc)};resize:none;`, placed(0, 0, ...size), true),
    )
  const css = `${textLook(cs)}${hint}display:block;line-height:${cs.lineHeight};white-space:${cs.whiteSpace};overflow-wrap:${cs.overflowWrap};text-align:${cs.textAlign};tab-size:${cs.tabSize};`
  const at = placed(left - area.scrollLeft, top - area.scrollTop, area.clientWidth - left - right)
  const view = placed(content[0] - left, content[1] - top, area.clientWidth, area.clientHeight)
  place.part.kids.push(part("div", "overflow:hidden;", view, false, [part("div", css, at, true, [escaped(text)])]))
  drawBars(area, cs, place, scene)
}

function drawField(
  el: HTMLInputElement,
  cs: CSSStyleDeclaration,
  r: Edges,
  place: Place,
  scene: Scene,
  size: Pair,
  edge: Pair,
): void {
  const { desk } = scene
  const tag = el.localName
  if (tag === "input" && cs.appearance === "none" && /^(checkbox|radio)$/.test(el.type)) {
    drawPseudos(el, cs, r, size, place, scene, edge)()
    return
  }
  const attrs: Record<string, string> = {}
  const kids: string[] = []
  if (tag === "input") {
    attrs.type = el.type
    if (el.type === "password") attrs.value = "x".repeat(el.value.length)
    else if (el.type === "image") Object.assign(attrs, { src: desk.picture(el.src, r, scene), alt: el.alt })
    else if (el.type !== "file" && (el.value || el.hasAttribute("value"))) attrs.value = el.value
    for (const name of ["min", "max", "step"]) if (el.hasAttribute(name)) attrs[name] = el.getAttribute(name) ?? ""
    if (el.checked) attrs.checked = ""
    if (el.placeholder && !el.value) attrs.placeholder = el.placeholder
    desk.fontUse(cs, el.value || el.placeholder || el.alt || el.type)
  } else if (tag === "select") {
    const select = el as unknown as HTMLSelectElement
    const list = select.multiple || select.size > 1
    if (list) attrs.size = String(select.size || 4)
    if (select.multiple) attrs.multiple = ""
    for (const one of list ? select.options : select.selectedOptions) {
      kids.push(`<option${one.selected ? ' selected=""' : ""}>${escaped(one.label)}</option>`)
      desk.fontUse(cs, one.label)
    }
  } else
    for (const name of ["value", "max", "min", "low", "high", "optimum"])
      if (el.hasAttribute(name)) attrs[name] = el.getAttribute(name) ?? ""
  if (el.disabled) attrs.disabled = ""
  const native = isNative(el, cs, scene)
  const bare = native ? "" : `border:0 solid transparent;border-width:${cs.borderWidth};background:none;`
  const css = `${textLook(cs)}padding:${cs.padding};text-align:${cs.textAlign};line-height:${cs.lineHeight};text-indent:${cs.textIndent};appearance:${cs.appearance};accent-color:${cs.accentColor};color-scheme:${schemeOf(cs, scene.doc)};${bare}${native ? outlineOf(cs) : ""}`
  if (attrs.placeholder) {
    const hint = scene.styleOf(el, "::placeholder")
    desk.sheet.rule(css, "placeholder", `opacity:${hint.opacity};${textLook(hint)}`)
  }
  const at = native || boxLook(cs) === "" ? placed(0, 0, ...size) : placed(-edge[0], -edge[1], ...size)
  place.part.kids.push(part(tag, css, at, true, kids, attrs))
}
