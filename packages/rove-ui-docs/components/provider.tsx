"use client"
import SearchDialog from "@/components/search"
import type * as PageTree from "fumadocs-core/page-tree"
import { TreeContextProvider } from "fumadocs-ui/contexts/tree"
import { RootProvider } from "fumadocs-ui/provider/next"
import type { ReactNode } from "react"

export function Provider({ tree, children }: { tree: PageTree.Root; children: ReactNode }) {
  return (
    <RootProvider
      search={{ SearchDialog }}
      theme={{ defaultTheme: "light", enableSystem: false, disableTransitionOnChange: false }}
    >
      <TreeContextProvider tree={tree}>{children}</TreeContextProvider>
    </RootProvider>
  )
}
