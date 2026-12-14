import icon from "@/app/icon.svg"
import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared"

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <span className="flex items-center gap-2 font-mono font-semibold tracking-tight">
          <img src={icon.src} alt="" width={20} height={20} className="size-5 rounded-sm outline outline-fd-border" />
          Rove UI{" "}
          <span className="font-normal text-fd-muted-foreground">{process.env.NEXT_PUBLIC_ROVE_UI_VERSION}</span>
        </span>
      ),
    },
    githubUrl: "https://github.com/Sma1lboy/rove/tree/main/packages/rove-ui",
  }
}
