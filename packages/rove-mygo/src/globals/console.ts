import { host } from "./host.ts"
const G = globalThis as any

const text = (x: any): string =>
  x?.stack
    ? `${x.message}\n${x.stack}`
    : typeof x === "object" && x
      ? (() => {
          try {
            return JSON.stringify(x).slice(0, 400)
          } catch {
            return String(x)
          }
        })()
      : String(x)

G.console = Object.fromEntries(
  ["log", "warn", "error", "info", "debug", "trace", "group", "groupEnd"].map((k) => [
    k,
    (...a: any[]) => host("log", `${k}: ${a.map(text).join(" ")}`),
  ]),
)

const t0 = Date.now()

G.performance ??= {
  now: () => (G.__now ? G.__now() : Date.now() - t0),
  timeOrigin: t0,
  mark: () => ({}),
  measure: () => ({}),
  getEntriesByName: () => [],
  getEntriesByType: () => [],
  clearMarks() {},
  clearMeasures() {},
}
