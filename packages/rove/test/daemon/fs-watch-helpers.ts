import { expect } from "vitest"

export async function pokeUntil(
  cond: () => boolean,
  poke: () => void,
  opts: { timeoutMs?: number; pokeEveryMs?: number } = {},
): Promise<void> {
  const timeoutMs = opts.timeoutMs ?? 8000
  const pokeEveryMs = opts.pokeEveryMs ?? 150
  const deadline = Date.now() + timeoutMs
  let lastPoke = 0
  while (!cond() && Date.now() < deadline) {
    if (Date.now() - lastPoke >= pokeEveryMs) {
      lastPoke = Date.now()
      poke()
    }
    await new Promise((r) => setTimeout(r, 20))
  }
  expect(cond()).toBe(true)
}

export async function waitUntil(cond: () => boolean, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!cond() && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 20))
  }
  expect(cond()).toBe(true)
}
