import { claudeSlashCommands } from "../adapters/claude-code-local/slash-commands.ts"

export interface SlashCommand {
  readonly name: string
  readonly source: "builtin" | "project" | "user"
  readonly description?: string
}

const LISTERS: Readonly<Record<string, (o: { cwd?: string }) => SlashCommand[]>> = { claude: claudeSlashCommands }

export const slashCommands = (protocol: string | undefined, o: { cwd?: string }): SlashCommand[] =>
  (protocol && LISTERS[protocol]?.(o)) || []
