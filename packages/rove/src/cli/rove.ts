#!/usr/bin/env bun

const subcommand = process.argv[2]

if (subcommand === "--version" || subcommand === "-v" || subcommand === "version") {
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
  try {
    const { runApiSubcommand } = await import("@sma1lboy/rove-api/cli/api-run.ts")
    await runApiSubcommand(process.argv.slice(3))
    await new Promise<void>((resolve) => process.stdout.end(() => resolve()))
    process.exit()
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
  await import("./index.ts")
}
