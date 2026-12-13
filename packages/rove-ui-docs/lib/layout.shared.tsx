import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared"

export function baseOptions(): BaseLayoutProps {
  return {
    nav: { title: <span className="font-mono font-semibold tracking-tight">Rove UI</span> },
    githubUrl: "https://github.com/Sma1lboy/rove/tree/main/packages/rove-ui",
  }
}
