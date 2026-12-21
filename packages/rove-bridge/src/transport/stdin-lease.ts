const STDIN_LEASE_ENV = "ROVE_WEB_STDIN_LEASE"

export function exitWithStdinHolder(port: number): void {
  const lease = process.env[STDIN_LEASE_ENV]
  Reflect.deleteProperty(process.env, STDIN_LEASE_ENV)
  if (lease !== String(port)) return
  process.stdin.once("close", () => process.exit(0))
  process.stdin.resume()
}
