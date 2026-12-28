// A computed transform as a browser gives it, for one that only moves by pixels;
// any other stays as written.
const MOVE = /\s*translate(X|Y|3d)?\(\s*(-?[\d.e+-]+)(?:px)?(?:\s*,\s*(-?[\d.e+-]+)(?:px)?)?(?:\s*,\s*0(?:px)?)?\s*\)/gy

export const matrix = (said: string) => {
  let x = 0
  let y = 0
  let read = 0
  for (const [all, axis, a, b] of said.matchAll(MOVE)) {
    if (axis === "Y") y += +a!
    else {
      x += +a!
      y += +(b ?? 0)
    }
    read += all.length
  }
  return read && read === said.trimEnd().length ? `matrix(1, 0, 0, 1, ${x}, ${y})` : said
}
