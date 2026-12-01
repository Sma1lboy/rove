export function isThemeName(name: string | undefined): name is string {
  return !!name && /^[a-zA-Z0-9._-]+$/.test(name) && name !== "." && name !== ".."
}
