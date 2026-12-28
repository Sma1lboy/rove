export async function launchTui(): Promise<void> {
  const { runPendingWelcomeInstalls: installWhatWelcomeQueued } = await import("./onboarding.ts")
  installWhatWelcomeQueued()
  const { startTui } = await import("../../tui/index.tsx")
  await startTui()
  process.once("exit", installWhatWelcomeQueued)
}
