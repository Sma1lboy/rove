export function osc52Text(data: string): string | null {
  const payload = data.slice(data.indexOf(";") + 1)
  if (!data.includes(";") || payload === "?" || payload === "") return null
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(payload), (c) => c.charCodeAt(0)))
  } catch {
    return null
  }
}
