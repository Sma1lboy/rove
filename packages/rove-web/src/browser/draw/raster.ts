import { t } from "../../i18n/index.ts"
import type { Capture, Cut } from "../browser-capture.ts"
import type { FrameLink } from "../preview/frame-link.ts"
import { type Drawing, type Gap, LOST, type Lost } from "./desk.ts"
import { pixelsOf, shadeAt } from "./pixels.ts"

const MOST_CHARS = 120_000_000
const MOST_PX = 10_000
const MOST_AREA = 32_000_000
const MOST_GAPS = 500
const LARGE = 0.25
const NAMES: Readonly<Record<Lost, string>> = {
  image: "browser.lostImage",
  video: "browser.lostVideo",
  canvas: "browser.lostCanvas",
  frame: "browser.lostFrame",
  part: "browser.lostPart",
  tilt: "browser.lostTilt",
  font: "browser.lostFont",
}

export function drawingOf(raw: unknown): Drawing | null {
  if (!raw || typeof raw !== "object") return null
  const { svg, width, height, gaps } = raw as Partial<Record<keyof Drawing, unknown>>
  const fits = (n: unknown): n is number => typeof n === "number" && n >= 1 && n <= MOST_PX
  if (typeof svg !== "string" || svg.length > MOST_CHARS || !svg.startsWith("<svg ")) return null
  if (!fits(width) || !fits(height) || width * height > MOST_AREA || !Array.isArray(gaps)) return null
  const known = gaps.slice(0, MOST_GAPS).flatMap((one: Partial<Gap> | null): Gap[] =>
    one && LOST.includes(one.what as Lost)
      ? [
          {
            what: one.what as Lost,
            share: Math.min(1, Math.max(0, Number(one.share) || 0)),
            marked: one.marked === true,
          },
        ]
      : [],
  )
  return { svg, width, height, gaps: known }
}

export const isPoor = (gaps: readonly Gap[]): boolean =>
  gaps.some((one) => one.marked && one.what !== "font") || gaps.reduce((sum, one) => sum + one.share, 0) > LARGE

export const lostWords = (gaps: readonly Gap[]): string =>
  t("browser.drawnWithout", {
    parts: LOST.filter((what) => gaps.some((one) => one.what === what))
      .map((what) => t(NAMES[what]))
      .join(t("browser.lostAnd")),
  })

export interface DrawnCapture extends Capture {
  readonly gaps: () => readonly Gap[]
}

export function drawnCapture(link: FrameLink, frame: HTMLElement): DrawnCapture {
  const all: Gap[] = []
  const { backgroundColor, colorScheme } = getComputedStyle(frame)
  return {
    gaps: () => all,
    look: async () => {},
    settled: async () => true,
    stop: () => {},
    grab: async (_, cut: Cut = { top: 0, bottom: 1, from: 0, to: 1 }) => {
      const { top, bottom, from, to } = cut
      const shade = await shadeAt(window.devicePixelRatio)
      const drawing = await link.draw({ top, bottom, from, to, dark: colorScheme === "dark", shade })
      if (!drawing) throw new Error(t("browser.drawStuck"))
      all.push(...drawing.gaps)
      return pixelsOf(drawing, backgroundColor, window.devicePixelRatio)
    },
  }
}
