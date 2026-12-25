import "@fontsource/jetbrains-mono/400.css"
import "@fontsource/jetbrains-mono/500.css"
import "@fontsource/jetbrains-mono/600.css"
import "@fontsource/jetbrains-mono/700.css"
import { createRoot } from "react-dom/client"
import "../tailwind.css"
import { Everything } from "./everything.tsx"
import { Gallery } from "./gallery.tsx"
import { PaperPage } from "./paper-page.tsx"

createRoot(document.getElementById("root") as HTMLElement).render(
  new URLSearchParams(location.search).has("paper") ? (
    <PaperPage />
  ) : location.pathname.includes("everything") ? (
    <Everything />
  ) : (
    <Gallery />
  ),
)
