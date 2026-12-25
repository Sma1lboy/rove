import { inspect } from "node:util"

const secrets = new Set<string>()

export function hide(...values: readonly (string | null | undefined)[]): void {
  for (const value of values) if (value && value.length >= 6) secrets.add(value)
}

export function hideLink(link: string): void {
  const params = new URLSearchParams(new URL(link).hash.slice(1))
  hide(link, params.get("code"), params.get("token"))
}

export function hidden(text: string): string {
  let out = text
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) out = out.replaceAll(secret, "***")
  return out.replace(/\b(code|token)=[^&\s"'`<>)]+/g, "$1=***")
}

for (const name of ["log", "info", "warn", "error"] as const) {
  const real = console[name].bind(console)
  console[name] = (...all: unknown[]) => real(hidden(all.map((one) => (typeof one === "string" ? one : inspect(one))).join(" ")))
}

for (const event of ["uncaughtException", "unhandledRejection"] as const)
  process.on(event, (err: unknown) => {
    console.error(err instanceof Error ? (err.stack ?? err.message) : String(err))
    process.exit(1)
  })
