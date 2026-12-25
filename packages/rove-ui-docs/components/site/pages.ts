export const PAGES = [
  { text: "Docs", url: "/introduction", under: ["/introduction", "/installation", "/theming"] },
  { text: "Components", url: "/components", under: ["/components"] },
  { text: "Theme builder", url: "/theme-builder", under: ["/theme-builder"] },
] as const

export const pageAt = (path: string) =>
  PAGES.find((page) => page.under.some((url) => path === url || path.startsWith(`${url}/`)))
