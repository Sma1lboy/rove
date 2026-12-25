export const GUIDES = ["introduction", "installation", "theming", "dark-mode", "shadcn", "rove-web", "changelog"]

export const PAGES = [
  { text: "docs", url: "/introduction", under: GUIDES.map((slug) => `/${slug}`) },
  { text: "components", url: "/components", under: ["/components"] },
  { text: "themes", url: "/themes", under: ["/themes", "/theme-builder"] },
  { text: "showcase", url: "/showcase", under: ["/showcase"] },
] as const

export const pageAt = (path: string) =>
  PAGES.find((page) => page.under.some((url) => path === url || path.startsWith(`${url}/`)))
