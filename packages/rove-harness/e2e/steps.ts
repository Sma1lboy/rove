import { expect as playwrightExpect } from "@playwright/test"

let ran = 0
let planned = 0
let skipped = 0

export const plan = (count: number): void => void (planned += count)
export const done = (): void => void ran++
export const step = (): void => {
  plan(1)
  done()
}
export const skip = (why: string): void => {
  skipped++
  console.log(`skipped: ${why}`)
}

export function matching<T>(all: readonly T[], asked: string | undefined, matches: (one: T, asked: string) => boolean): readonly T[] {
  const found = asked ? all.filter((one) => matches(one, asked)) : all
  if (found.length === 0) throw new Error(`nothing in this walk matches "${asked}"`)
  return found
}

export const expect = new Proxy(playwrightExpect, {
  apply(target, self, args) {
    step()
    return Reflect.apply(target, self, args)
  },
})

process.on("exit", () => {
  console.log(`walk steps: ${ran} of ${planned}, ${skipped} skipped`)
  if (ran > 0 && ran >= planned) return
  console.error(ran === 0 ? "no step ran" : `${planned - ran} steps did not finish`)
  process.exitCode ||= 1
})
