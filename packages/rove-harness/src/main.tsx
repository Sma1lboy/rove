import "@fontsource/jetbrains-mono/latin-400.css"
import "@fontsource/jetbrains-mono/latin-500.css"
import "@fontsource/jetbrains-mono/latin-600.css"
import "@fontsource/jetbrains-mono/latin-700.css"
import ReactDOM from "react-dom/client"
import { ErrorBoundary } from "./components/ErrorBoundary.tsx"
import { PtyHarness } from "./routes/harness.tsx"
import "./styles.css"

const rootElement = document.getElementById("app")

if (!rootElement) {
  throw new Error("missing #app root element")
}

if (!rootElement.innerHTML) {
  ReactDOM.createRoot(rootElement).render(
    <ErrorBoundary>
      <PtyHarness />
    </ErrorBoundary>,
  )
}
