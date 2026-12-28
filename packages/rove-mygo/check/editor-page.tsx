import { Documents } from "@web/gallery/documents.tsx"
import { createRoot } from "react-dom/client"

document.documentElement.setAttribute("data-theme", "claude")
createRoot(document.getElementById("root")!).render(<Documents />)
