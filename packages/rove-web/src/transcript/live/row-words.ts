import { type ToolLine, namesFile, toolArgument, toolBrief } from "../transcript-data.ts"
import { type StepBrief, type TitleOf, stepBrief } from "./step-brief.ts"

const toolPath = (input: unknown): string | null => {
  const { text, kind } = toolArgument(input)
  return kind === "path" ? text.trim() : null
}

const withBrief = (tool: ToolLine, brief: StepBrief) => ({
  ...tool,
  ...brief,
  full: [brief.said, tool.full ?? tool.summary].filter(Boolean).join("\n"),
})

export function inWords(
  tool: ToolLine,
  titleOf: TitleOf,
  live: boolean,
  inProject: (path: string) => string | undefined,
) {
  const brief = stepBrief(tool, titleOf, false)
  const inside = inProject(toolPath(tool.input) ?? "")
  if (live || brief.whole) return { ...withBrief(tool, brief), ...(inside ? { full: inside } : {}) }
  if (inside) return { ...tool, full: undefined, name: brief.name, ...toolBrief({ path: inside }), file: true }
  if (brief.summary === "" || namesFile(tool.input)) return { ...tool, name: brief.name }
  const words = withBrief(tool, brief)
  return words.full === words.summary ? { ...words, full: tool.full } : words
}
