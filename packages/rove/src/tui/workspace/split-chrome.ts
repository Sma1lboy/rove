import type { BorderCharacters, BorderSides, RGBA } from "@opentui/core"
import type { SplitStyle } from "@sma1lboy/rove-core/state/prefs/split-style.ts"
import type { SplitNode } from "@sma1lboy/rove-core/tabs/split-core.ts"

export type SplitDivider = "left" | "top"

export type PaneChrome = {
  readonly border: boolean | BorderSides[]
  readonly borderStyle?: "rounded"
  readonly customBorderChars?: BorderCharacters
  readonly marginLeft?: number
  readonly marginTop?: number
  readonly nameOnRule: boolean
}

const RAIL_CHARS: BorderCharacters = {
  topLeft: "▎",
  topRight: "▎",
  bottomLeft: "▎",
  bottomRight: "▎",
  horizontal: " ",
  vertical: "▎",
  topT: "▎",
  bottomT: "▎",
  leftT: "▎",
  rightT: "▎",
  cross: "▎",
}

export function paneChrome(style: SplitStyle, divider: SplitDivider | undefined): PaneChrome {
  switch (style) {
    case "box":
      return { border: true, borderStyle: "rounded", nameOnRule: false }
    case "line":
      return { border: divider ? [divider] : false, nameOnRule: false }
    case "rail":
      return {
        border: ["left"],
        customBorderChars: RAIL_CHARS,
        marginTop: divider === "top" ? 1 : 0,
        nameOnRule: false,
      }
    case "rule":
      return { border: ["top"], marginLeft: divider === "left" ? 1 : 0, nameOnRule: true }
  }
}

export function groupChrome(style: SplitStyle, divider: SplitDivider | undefined): PaneChrome {
  if (style === "line") return paneChrome(style, divider)
  const { marginLeft, marginTop } = paneChrome(style, divider)
  return { border: false, marginLeft, marginTop, nameOnRule: false }
}

export function paneBoxProps(
  chrome: PaneChrome,
  ink: { readonly edge: RGBA; readonly name?: string; readonly nameInk?: RGBA },
) {
  const { nameOnRule, ...frame } = chrome
  return {
    ...frame,
    ...(frame.border === false ? {} : { borderColor: ink.edge }),
    ...(nameOnRule ? { title: ` ${ink.name ?? ""} `, titleAlignment: "right" as const, titleColor: ink.nameInk } : {}),
  }
}

export function leafOnEdge<T>(node: SplitNode<T>, orientation: "row" | "column", end: boolean, id: string): boolean {
  if (node.kind === "leaf") return node.id === id
  if (node.orientation !== orientation) return node.children.some((c) => leafOnEdge(c, orientation, end, id))
  const edge = end ? node.children[node.children.length - 1] : node.children[0]
  return edge !== undefined && leafOnEdge(edge, orientation, end, id)
}
