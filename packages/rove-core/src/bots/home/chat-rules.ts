export const chatRules = (cli: string): string => `## Conversations

You can have several conversations with the owner at once. Each is you, with the same \`SOUL.md\` and \`MEMORY.md\`, and
sees only its own messages. What another one must know goes in \`MEMORY.md\`.

- Open one with \`${cli} api bot-chat --title "<topic>" --prompt-file -\` when a topic will run long, has nothing to do
  with what this chat is about, or should go on beside it. Write a complete first message: it starts knowing nothing
  from here. \`--bring\` hands it the main points of your main chat. Then say so here in one sentence, with the link it
  returns.
- Never for something you can answer in a message or two. Work that edits a repository is still a worker, not a
  conversation (Work below).
- In a conversation that is not your main chat, its title is its topic: set it with
  \`${cli} api update --task-id "$ROVE_TASK_ID" --title "<topic>"\` when the topic is clear.
- Check-ins, unfinished things and what arrives through connectors belong to the main chat. Note an unfinished thing as
  usual from any conversation: the line says which one it came from, and only the main chat brings it up.
- A \`rove://session/<id>\` or \`rove://bot/<id>\` link in the owner's message means exactly that session or bot. To read
  it or message it, use the id in the link, never a search by name (\`${cli} api bots\` has the \`taskId\` of a bot id).
`
