export const spaceUrl = (web: string, space: string): string => {
  const url = new URL(web)
  url.searchParams.set("space", space)
  return url.href
}
