import type { ComponentType } from "react"

export const demos = (
  import.meta as unknown as {
    glob: (pattern: string, options: { eager: true; import: string }) => Record<string, ComponentType>
  }
).glob("./**/*.tsx", { eager: true, import: "default" })
