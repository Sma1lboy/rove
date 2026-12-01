
export const FPS = 60

export const INTRO = 300
export const CARD = 54
export const WIPE = 12
export const DEMO = [170, 170, 240, 200, 190, 130, 170, 170] as const
export const FINALE = 270

export const CHAPTERS = DEMO.length

export const cardStart = (i: number) => {
  let f = INTRO
  for (let j = 0; j < i; j++) f += CARD + DEMO[j]
  return f
}

export const cutAt = (i: number) => cardStart(i) + WIPE

export const at = (i: number, t: number) => cardStart(i) + CARD + t

export const FINALE_START = cardStart(CHAPTERS)

export const TYPED = { width: 1920, height: 1080, fps: FPS, durationInFrames: FINALE_START + FINALE } as const

export const chapterAt = (frame: number) => {
  let ch = -1
  for (let i = 0; i < CHAPTERS; i++) if (frame >= cutAt(i)) ch = i
  return ch
}
