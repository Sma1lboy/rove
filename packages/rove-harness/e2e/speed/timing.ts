import type { BrowserContext, Page } from "@playwright/test"

export interface Seen {
  readonly sel: string
  readonly text?: string
  readonly gone?: true
  readonly under?: number
}

export interface Timing {
  readonly name: string
  readonly p50: number
  readonly worst: number
  readonly rounds: readonly number[]
  readonly longTaskMs: number
}

interface Watch {
  armed: boolean
  pressed: number
  shown: number
  want: Seen | null
  long: number
}

function watch(): void {
  if (window !== window.top) return
  const seen: Watch = { armed: false, pressed: 0, shown: 0, want: null, long: 0 }
  Reflect.set(window, "__speed", seen)
  for (const type of ["pointerdown", "keydown"]) {
    addEventListener(
      type,
      () => {
        if (seen.armed && !seen.pressed) seen.pressed = performance.now()
      },
      true,
    )
  }
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (seen.armed) seen.long += entry.duration
    }).observe({ type: "longtask" })
  } catch {}
  const there = (want: Seen): boolean => {
    const found = [...document.querySelectorAll<HTMLElement>(want.sel)].some(
      (el) =>
        el.checkVisibility({ visibilityProperty: true }) &&
        (!want.text || (el.textContent ?? "").includes(want.text)) &&
        (want.under === undefined || el.getBoundingClientRect().width < want.under),
    )
    return want.gone ? !found : found
  }
  const look = () => {
    if (seen.armed && seen.pressed && !seen.shown && seen.want && there(seen.want)) seen.shown = performance.now()
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

export const watched = (context: BrowserContext): Promise<void> => context.addInitScript(watch)

export const settle = (page: Page, ms = 350): Promise<void> => page.waitForTimeout(ms)

async function once(page: Page, act: () => Promise<void>, seen: Seen): Promise<{ ms: number; long: number }> {
  await page.evaluate((want) => {
    const s = Reflect.get(window, "__speed") as Watch
    Object.assign(s, { armed: true, pressed: 0, shown: 0, want, long: 0 })
  }, seen)
  await act()
  await page.waitForFunction(() => (Reflect.get(window, "__speed") as Watch).shown > 0, undefined, { timeout: 12_000, polling: 25 })
  await settle(page, 120)
  return page.evaluate(() => {
    const s = Reflect.get(window, "__speed") as Watch
    s.armed = false
    return { ms: s.shown - s.pressed, long: s.long }
  })
}

const round1 = (n: number): number => Math.round(n * 10) / 10

export async function timed(
  page: Page,
  name: string,
  rounds: number,
  each: (round: number) => { before?: () => Promise<void>; act: () => Promise<void>; seen: Seen },
): Promise<Timing> {
  const took: number[] = []
  let long = 0
  for (let round = 0; round < rounds; round++) {
    const { before, act, seen } = each(round)
    await before?.()
    await settle(page)
    const one = await once(page, act, seen)
    took.push(round1(one.ms))
    long += one.long
  }
  const sorted = [...took].sort((a, b) => a - b)
  return {
    name,
    p50: sorted[Math.floor(sorted.length / 2)] as number,
    worst: sorted.at(-1) as number,
    rounds: took,
    longTaskMs: round1(long / rounds),
  }
}

export function table(rows: readonly Timing[]): string {
  const lines = rows.map((row) => `${row.name.padEnd(46)} ${String(row.p50).padStart(8)} ${String(row.worst).padStart(8)} ${String(row.longTaskMs).padStart(8)}`)
  return [`${"press to shown, ms".padEnd(46)} ${"p50".padStart(8)} ${"worst".padStart(8)} ${"longtask".padStart(8)}`, ...lines].join("\n")
}
