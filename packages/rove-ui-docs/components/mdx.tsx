import { Example, Preview } from "@/components/preview"
import { Code } from "@/components/site/code"
import { Command } from "@/components/site/command"
import { ByHand, Keys, Related, WhenTo } from "@/components/site/doc-blocks"
import { Surfaces } from "@/components/surfaces"
import { ThemeBuilder } from "@/components/theme-builder"
import { Step, Steps } from "fumadocs-ui/components/steps"
import { TypeTable } from "fumadocs-ui/components/type-table"
import defaultMdxComponents from "fumadocs-ui/mdx"
import type { ComponentProps } from "react"

function PropsTable({ type }: { type: ComponentProps<typeof TypeTable>["type"] }) {
  return (
    <TypeTable
      type={type}
      className="my-4 rounded-panel border-none bg-panel p-2 text-body [&>div]:rounded-item [&_button>code]:flex-none"
    />
  )
}

export const MDX_COMPONENTS = {
  ...defaultMdxComponents,
  pre: Code,
  ByHand,
  Command,
  Example,
  Keys,
  Preview,
  PropsTable,
  Related,
  Step,
  Steps,
  Surfaces,
  ThemeBuilder,
  WhenTo,
}
