export function formatPtyHostLine(event: string, message: string, now: Date = new Date()): string {
  return `[${now.toISOString()}] pty-host [${event}]: ${message}`
}
