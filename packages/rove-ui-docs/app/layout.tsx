import { Provider } from "@/components/provider"
import type { Metadata } from "next"
import "./global.css"

export const metadata: Metadata = {
  metadataBase: new URL("https://ui.rove.run"),
  title: { default: "Rove UI", template: "%s — Rove UI" },
  description:
    "Your first ADE UI components. The component source Rove's web client runs on, installed into your project with the shadcn CLI.",
  openGraph: { type: "website", siteName: "Rove UI", url: "https://ui.rove.run" },
  twitter: { card: "summary_large_image" },
}

export default function Layout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="flex min-h-screen flex-col">
        <Provider>{children}</Provider>
      </body>
    </html>
  )
}
