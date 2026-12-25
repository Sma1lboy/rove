export const PAGES = [
  { text: "Docs", url: "/introduction", under: ["/introduction", "/installation", "/theming"] },
  { text: "Components", url: "/components", under: ["/components"] },
  { text: "Themes", url: "/themes", under: ["/themes", "/theme-builder"] },
  { text: "Showcase", url: "/showcase", under: ["/showcase"] },
] as const

export const pageAt = (path: string) =>
  PAGES.find((page) => page.under.some((url) => path === url || path.startsWith(`${url}/`)))
