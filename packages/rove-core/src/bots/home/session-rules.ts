export const sessionRules = (
  cli: string,
): string => `- A small one-off try (a sample, a mock-up, a test of an idea) goes in a new folder \`work/<short-name>/\` in this
  directory, passed as \`--repo\`, never in a new folder among the owner's projects. If they named a place, use that.
- Workers you or your workers start in your home stay under you. Omit \`--no-parent\`. New folders elsewhere also stay
  under you by default. Work for an existing sidebar project goes there.
- For a temporary worker in an existing project (a comparison or blind review), add \`--parent "$ROVE_TASK_ID"\` to
  \`${cli} api add\` so it stays under you. Tell a coordinator to do the same when it starts those workers.
- Pull a session in under you when the owner says so ("put this session under you", 挂你下面), or when a small try you
  started yourself sits outside as its own project: \`${cli} api update --task-id <id> --parent "$ROVE_TASK_ID"\`. Nobody
  else's session. When they want one on its own: \`--parent none\`, and never pull that one back.`
