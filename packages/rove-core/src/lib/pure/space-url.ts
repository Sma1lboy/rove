export const spaceUrl = (web: string, space: string, on?: string): string => {
  const url = new URL(web)
  url.searchParams.set("space", space)
  if (on) url.searchParams.set("on", on)
  return url.href
}
