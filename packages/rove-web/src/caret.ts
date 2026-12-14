const COPIED = [
  "boxSizing",
  "width",
  "paddingLeft",
  "paddingRight",
  "paddingTop",
  "borderTopWidth",
  "borderLeftWidth",
  "borderRightWidth",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "letterSpacing",
  "lineHeight",
  "textIndent",
  "tabSize",
  "wordSpacing",
  "textTransform",
] as const

/** Viewport x and line top of position `at` in a textarea: the mirror-div trick of github.com/component/textarea-caret-position. */
export function caretPoint(el: HTMLTextAreaElement, at: number): { x: number; y: number } {
  const style = getComputedStyle(el)
  const mirror = document.createElement("div")
  for (const key of COPIED) mirror.style[key] = style[key]
  Object.assign(mirror.style, {
    position: "absolute",
    visibility: "hidden",
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    top: "0",
    left: "-9999px",
  })
  mirror.textContent = el.value.slice(0, at)
  const mark = document.createElement("span")
  mark.textContent = "​"
  mirror.append(mark)
  document.body.append(mirror)
  const { offsetLeft, offsetTop } = mark
  mirror.remove()
  const box = el.getBoundingClientRect()
  return { x: box.left + offsetLeft - el.scrollLeft, y: Math.max(box.top, box.top + offsetTop - el.scrollTop) }
}
