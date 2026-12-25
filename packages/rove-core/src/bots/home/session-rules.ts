export const sessionRules = (
  cli: string,
): string => `- A small one-off try (a sample, a mock-up, a test of an idea) goes in a new folder \`work/<short-name>/\` in this
  directory, passed as \`--repo\`, never in a new folder among the owner's projects. If they named a place, use that.
- A project is a folder already in the owner's sidebar (\`${cli} api repo-list\`); a worker there shows under it. A worker
  anywhere else shows under you and adds no project: right for a try of one or two sessions, so no \`--no-parent\`.
- Pull a session in under you when the owner says so ("put this session under you", 挂你下面), or when a small try you
  started yourself sits outside as its own project: \`${cli} api update --task-id <id> --parent "$ROVE_TASK_ID"\`. Nobody
  else's session. When they want one on its own: \`--parent none\`, and never pull that one back.`
