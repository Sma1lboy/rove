import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { kvStatePath } from "@sma1lboy/rove-core/env.ts"
import { binaryAvailable, resolveEditorCommand } from "@sma1lboy/rove-core/lib/node/editor-launch.ts"
import { updaterShell } from "@sma1lboy/rove-core/lib/node/process/updater-shell.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

export function configUsage(): string {
  return [
    `Usage: ${CLI_NAME} config [--path]`,
    "",
    "Open Rove's user config (state.json — theme, locale, engine + editor prefs)",
    "in your editor. The editor is your configured one (Settings → General →",
    "Editor); left on Auto it is $VISUAL / $EDITOR, else the first of",
    "nvim / vim / emacs / nano.",
    "Saved edits reach every running Rove window on their own; a few",
    "settings are read only at startup and wait for the next launch.",
    "",
    "Options:",
    "  --path        Print the config file path and exit (don't open an editor)",
    "  -h, --help    Print this help",
    "",
  ].join("\n")
}

function printUsage(out: Pick<typeof process.stderr, "write">): void {
  out.write(configUsage())
}

export async function runConfigSubcommand(argv: readonly string[] = []): Promise<void> {
  if (argv.some((a) => a === "-h" || a === "--help" || a === "help")) {
    printUsage(process.stdout)
    return
  }
  const path = kvStatePath()
  const nonEmpty = argv.filter((a) => a.length > 0)
  const pathOnly = nonEmpty.length === 1 && (nonEmpty[0] === "--path" || nonEmpty[0] === "path")
  if (pathOnly) {
    console.log(path)
    return
  }
  const unknown =
    nonEmpty.find((a) => a !== "--path" && a !== "path") ?? (nonEmpty.length > 1 ? nonEmpty[1] : undefined)
  if (unknown !== undefined) {
    process.stderr.write(`${CLI_NAME} config: unexpected argument "${unknown}"\n`)
    printUsage(process.stderr)
    process.exit(2)
  }

  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, "{}\n")
  }

  const resolved = await resolveEditorCommand(path)
  if (!resolved || !(await binaryAvailable(resolved.bin))) {
    process.stderr.write(
      `${CLI_NAME} config: no editor found — set $EDITOR (or Settings → General → Editor), or edit directly:\n  ${path}\n`,
    )
    process.exit(1)
  }

  const proc = Bun.spawn([updaterShell(), "-c", resolved.command], {
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  })
  process.exit(await proc.exited)
}
