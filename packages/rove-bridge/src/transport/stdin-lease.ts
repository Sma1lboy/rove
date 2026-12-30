const STDIN_LEASE_ENV = "ROVE_WEB_STDIN_LEASE"

let held: string | undefined

export const stdinLeaseEnv = (): Record<string, string> => (held ? { [STDIN_LEASE_ENV]: held } : {})

export const holdsStdin = (): boolean => held !== undefined

export function exitWithStdinHolder(port: number): void {
  const lease = process.env[STDIN_LEASE_ENV]
  Reflect.deleteProperty(process.env, STDIN_LEASE_ENV)
  if (lease !== String(port)) return
  held = lease
  process.stdin.once("close", () => process.exit(0))
  process.stdin.resume()
}
