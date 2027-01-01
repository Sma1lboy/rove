export function whichNow(program: string): string | null | undefined {
  return globalThis.Bun?.which(program, { PATH: process.env.PATH ?? "" })
}
