import { Example, Preview } from "@/components/preview"
import { Code } from "@/components/site/code"
import { Command } from "@/components/site/command"
import { Surfaces } from "@/components/surfaces"
import { ThemeBuilder } from "@/components/theme-builder"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Step, Steps } from "fumadocs-ui/components/steps"
import { TypeTable } from "fumadocs-ui/components/type-table"
import defaultMdxComponents from "fumadocs-ui/mdx"
import type { ComponentProps, ReactNode } from "react"

function PropsTable({ type }: { type: ComponentProps<typeof TypeTable>["type"] }) {
  return (
    <TypeTable
      type={type}
      className="my-4 rounded-panel border-none bg-panel p-2 text-body [&>div]:rounded-item [&_button>code]:flex-none"
    />
  )
}

function ByHand({ children }: { children: ReactNode }) {
  return (
    <details className="group fold-ease mt-2">
      <summary className="not-prose inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-control px-3 font-medium text-body text-muted-foreground transition-colors duration-120 hover:bg-control hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <Chevron right className="group-open:rotate-0" />
        Copy the files by hand
      </summary>
      <div className="pt-4 pl-2">{children}</div>
    </details>
  )
}

export const MDX_COMPONENTS = {
  ...defaultMdxComponents,
  pre: Code,
  ByHand,
  Command,
  Example,
  Preview,
  PropsTable,
  Step,
  Steps,
  Surfaces,
  ThemeBuilder,
}
