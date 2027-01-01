import type { AppModel } from "../model.ts"
import { InstallScreen } from "./first-run/install-screen.tsx"

export function WelcomePane({ model }: { model: AppModel }) {
  return <InstallScreen model={model} />
}
