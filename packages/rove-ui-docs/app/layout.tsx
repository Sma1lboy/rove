import { Provider } from "@/components/provider"
import { SITE } from "@/lib/links"
import { source } from "@/lib/source"
import type { Metadata } from "next"
import "./global.css"

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: "Rove UI", template: "%s | Rove UI" },
  description:
    "Your first ADE UI components. The component source Rove's web client runs on, installed into your project with the shadcn CLI.",
  openGraph: { type: "website", siteName: "Rove UI", url: SITE },
  twitter: { card: "summary_large_image" },
}

export default function Layout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="flex min-h-screen flex-col">
        <Provider trees={{ en: source.getPageTree("en"), zh: source.getPageTree("zh") }}>{children}</Provider>
      </body>
    </html>
  )
}
