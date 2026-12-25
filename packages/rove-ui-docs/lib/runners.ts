import { stored } from "@/lib/stored"

export const RUNNERS = [
  { value: "pnpm", label: "pnpm", run: "pnpm dlx" },
  { value: "npm", label: "npm", run: "npx" },
  { value: "yarn", label: "yarn", run: "yarn dlx" },
  { value: "bun", label: "bun", run: "bunx --bun" },
] as const

const useName = stored("rove-ui-runner", ["pnpm", "npm", "yarn", "bun"])

export function useRunner() {
  const [name, pick] = useName()
  const runner = RUNNERS.find((r) => r.value === name) ?? RUNNERS[0]
  return { name, pick, run: runner.run }
}
