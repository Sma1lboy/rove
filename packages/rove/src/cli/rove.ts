#!/usr/bin/env bun

const subcommand = process.argv[2]

async function ownHelp(): Promise<string | null> {
  if (!process.argv.slice(3).some((arg) => arg === "-h" || arg.startsWith("--help"))) return null
  const { commandHelp } = await import("./help/command-help.ts")
  return await commandHelp(process.argv.slice(2))
}

async function quietAppleGit(): Promise<void> {
  if (process.platform !== "darwin") return
  const { keepAppleGitQuiet } = await import("@sma1lboy/rove-core/lib/node/process/apple-git.ts")
  keepAppleGitQuiet()
}

async function flushAndExit(): Promise<void> {
  await new Promise<void>((resolve) => process.stdout.end(() => resolve()))
  process.exit()
}

const help = await ownHelp()

if (help !== null) {
  process.stdout.write(`${help.trimEnd()}\n`)
  await flushAndExit()
} else if (subcommand === "--version" || subcommand === "-v" || subcommand === "version") {
  const [{ ROVE_PRODUCT_NAME }, { CURRENT_VERSION }] = await Promise.all([
    import("@sma1lboy/rove-core/product.ts"),
    import("@sma1lboy/rove-core/version.ts"),
  ])
  console.log(`${ROVE_PRODUCT_NAME} ${CURRENT_VERSION}`)
} else if (subcommand === "--help" || subcommand === "-h" || subcommand === "help") {
  const { topLevelUsage } = await import("./usage.ts")
  process.stdout.write(`${topLevelUsage()}\n`)
} else if (subcommand === "api") {
  const { prepareCliStateLayout } = await import("./runtime/startup.ts")
  prepareCliStateLayout()
  await quietAppleGit()
  try {
    const { runApiSubcommand } = await import("@sma1lboy/rove-api/cli/api-run.ts")
    await runApiSubcommand(process.argv.slice(3))
    await flushAndExit()
  } catch (err) {
    const [{ ROVE_PRODUCT_NAME }, { formatCliFailure }] = await Promise.all([
      import("@sma1lboy/rove-core/product.ts"),
      import("./runtime/cli-failure.ts"),
    ])
    console.error(
      formatCliFailure(err, { cliName: ROVE_PRODUCT_NAME, argv: process.argv, cwd: process.cwd(), env: process.env }),
    )
    process.exit(1)
  }
} else {
  const { prepareCliStateLayout } = await import("./runtime/startup.ts")
  prepareCliStateLayout()
  await quietAppleGit()
  await import("./index.ts")
}
