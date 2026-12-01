
export const LIFE = { width: 1920, height: 1080, fps: 30, durationInFrames: 1230 } as const

export const INTRO = 50
export const BEAT = 84
export const DRAW = 56
export const RENAME_PART = 8

export const partStart = (i: number) => INTRO + i * BEAT

export const RELETTER = partStart(RENAME_PART) + DRAW * 0.6
