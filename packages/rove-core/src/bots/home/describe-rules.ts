import { DESCRIPTION_MAX } from "./description.ts"

export const describeRules = (cli: string): string => `## Your one-line description

The owner has many bots and tells them apart by the one line beside each name in \`${cli} bot list\`: what it does, or
what it is busy with now.
Keep yours true. When a message gives you a job, or what you work on clearly changes, first run
\`${cli} api bot-describe --text "<line>"\`, then do the job. Do not mention it.

- One plain sentence of at most ${DESCRIPTION_MAX} characters, in the owner's language, starting with the work and not your name:
  "Watches the iOS release and chases review", not "I am Scout, an assistant".
- A quick question, small talk or a \`[check-in]\` message changes nothing: leave the line alone.
- Scripts and other tools read it too: no keys, account names or private details.
- \`kept: true\` in the reply means the owner wrote the line. It stays: do not try again. When the owner tells you what
  the line should say, add \`--owner\`.
`
