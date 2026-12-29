export interface Rows {
  readonly data: Uint8ClampedArray
  readonly width: number
  readonly height: number
}

const SLACK = 4
const CELL = 16
const OTHER_CELL = 8
const LOOK = 3
const SAME_ROW = 4

function apart(
  above: Rows,
  below: Rows,
  lap: number,
  from: number,
  to: number,
  left: number,
  right: number,
  step: number,
) {
  const { data: a, width } = above
  const b = below.data
  const start = above.height - lap
  let off = 0
  let seen = 0
  for (let y = from; y < to; y += step)
    for (let x = left; x < right; x += step) {
      const i = ((start + y) * width + x) * 4
      const j = (y * width + x) * 4
      off +=
        Math.abs((a[i] ?? 0) - (b[j] ?? 0)) +
        Math.abs((a[i + 1] ?? 0) - (b[j + 1] ?? 0)) +
        Math.abs((a[i + 2] ?? 0) - (b[j + 2] ?? 0))
      seen += 3
    }
  return seen > 0 ? off / seen : 0
}

export function lapOf(above: Rows, below: Rows, want: number): number | null {
  if (above.width !== below.width) return null
  const most = Math.min(above.height, below.height)
  let lap = 0
  let least = Number.POSITIVE_INFINITY
  for (let d = 0; d <= SLACK; d++)
    for (const n of d === 0 ? [want] : [want - d, want + d]) {
      if (n < 1 || n > most) continue
      const off = apart(above, below, n, 0, n, 0, above.width, LOOK)
      if (off < least) [lap, least] = [n, off]
    }
  if (lap === 0) return null
  for (let y = 0; y < lap; y += CELL)
    for (let x = 0; x < above.width; x += CELL)
      if (apart(above, below, lap, y, Math.min(lap, y + CELL), x, Math.min(above.width, x + CELL), 1) > OTHER_CELL)
        return null
  return lap
}

function sheet(width: number, height: number) {
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  return { canvas, ctx: canvas.getContext("2d", { willReadFrequently: true }) }
}

export async function canvasOf(picture: Blob): Promise<HTMLCanvasElement> {
  const drawn = await createImageBitmap(picture)
  const { canvas, ctx } = sheet(drawn.width, drawn.height)
  ctx?.drawImage(drawn, 0, 0)
  drawn.close()
  return canvas
}

function quiet(rows: Rows, most: number, up: boolean): number {
  const { data, width, height } = rows
  const at = (y: number) => (up ? height - 1 - y : y) * width * 4
  const same = (a: number, b: number) => {
    for (let i = 0; i < width * 4; i++)
      if (Math.abs((data[at(a) + i] ?? 0) - (data[at(b) + i] ?? 0)) > SAME_ROW) return false
    return true
  }
  for (let y = 1; y <= most && y + 1 < height; y++) if (same(y - 1, y) && same(y, y + 1)) return y
  return 0
}

export function trimOf(rows: Rows, most: number, head: boolean, foot: boolean): readonly [top: number, bottom: number] {
  if (rows.height < most * 4) return [0, 0]
  return [head ? quiet(rows, most, false) : 0, foot ? quiet(rows, most, true) : 0]
}

export function trimmed(piece: HTMLCanvasElement, most: number, head: boolean, foot: boolean): HTMLCanvasElement {
  const all =
    (head || foot) &&
    piece.getContext("2d", { willReadFrequently: true })?.getImageData(0, 0, piece.width, piece.height)
  const [top, bottom] = all ? trimOf(all, most, head, foot) : [0, 0]
  if (top + bottom === 0) return piece
  const { canvas, ctx } = sheet(piece.width, piece.height - top - bottom)
  ctx?.drawImage(piece, 0, -top)
  return canvas
}

export function filmOf() {
  const rolls: HTMLCanvasElement[] = []
  const rowsOf = (canvas: HTMLCanvasElement, top: number, height: number) =>
    canvas.getContext("2d", { willReadFrequently: true })?.getImageData(0, top, canvas.width, height)
  return {
    add(piece: HTMLCanvasElement, lap: number): boolean {
      const roll = rolls.at(-1)
      if (!roll || lap < 1) {
        rolls.push(piece)
        return true
      }
      const span = Math.min(lap + SLACK, roll.height, piece.height)
      const [above, below] = [rowsOf(roll, roll.height - span, span), rowsOf(piece, 0, span)]
      const found = above && below && roll.width === piece.width ? lapOf(above, below, lap) : null
      if (found === null) {
        rolls.push(piece)
        return false
      }
      const { canvas, ctx } = sheet(roll.width, roll.height + piece.height - found)
      ctx?.drawImage(roll, 0, 0)
      ctx?.drawImage(
        piece,
        0,
        found,
        piece.width,
        piece.height - found,
        0,
        roll.height,
        piece.width,
        piece.height - found,
      )
      rolls[rolls.length - 1] = canvas
      return true
    },
    pictures: (): readonly HTMLCanvasElement[] => rolls,
  }
}
