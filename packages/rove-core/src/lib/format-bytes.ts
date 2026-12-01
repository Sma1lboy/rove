export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  const units = ["KB", "MB", "GB", "TB"]
  let v = n / 1024
  let i = 0
  while (v >= 1023.5 && i < units.length - 1) {
    v /= 1024
    i++
  }
  const oneDecimal = v.toFixed(1)
  return `${Number(oneDecimal) >= 100 ? Math.round(v) : oneDecimal} ${units[i]}`
}
