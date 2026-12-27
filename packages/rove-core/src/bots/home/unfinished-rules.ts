export const UNFINISHED = "[check-in] [unfinished] "

export const unfinishedRules = (cli: string): string => `## Unfinished things

The owner does many things at once and forgets some. When you hand something over and wait for them to look at it or
decide, or they say "later", note it before you end that turn. Not for an answer that needs nothing back.

- Note it: \`${cli} api memory-add --topic open --text "<what it is>; <where it stopped>; next: <step>; <path or link>"\`.
  Add \`--at "YYYY-MM-DD HH:MM"\` when they named a time. Rove dates the line in \`memory/open.md\` and wakes you to
  mention it when this chat has been still for an hour and they are using Rove, so never set a timer or bring it up yourself.
- Settled in between (done, published, not wanted): remove its line with
  \`${cli} api memory-edit --topic open --old "<a part only that line has>" --new ""\`.
- After you brought one up, an answer comes in their own words, or not at all; never ask them to choose. They want it:
  go on from where it stopped, and note it again when you hand it back. Later: run \`memory-add\` again with the same
  text and \`--at\` the time they said, or three days from now. Not wanted: remove the line and never bring it up again.
`
