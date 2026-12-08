import { CARDS, CARD_FENCE, CARD_KINDS } from "../cards/cards.ts"

export const CHAT_CARDS_SKILL = "chat-cards"

const fence = (lang: string, body: string): string => `\`\`\`${lang}\n${body}\n\`\`\``

export function chatCardsSkill(): string {
  const kinds = CARD_KINDS.map((kind) => {
    const spec = CARDS[kind]
    return `## ${kind}

${spec.use}

${spec.fields.map((line) => `- ${line}`).join("\n")}

${fence(`${CARD_FENCE}${kind}`, typeof spec.example === "string" ? spec.example : JSON.stringify(spec.example, null, 2))}`
  }).join("\n\n")
  return `---
name: ${CHAT_CARDS_SKILL}
description: Use before you show the owner a card inside the chat instead of plain text. Covers which cards exist (${CARD_KINDS.join(", ")}), the exact data each one takes, and what to write where cards cannot be drawn.
---

# Cards in the chat

Rove's web, desktop and phone chat can draw a card in the middle of your reply. You write the data; Rove decides how
it looks. You never write HTML or styling for these; the one exception is the widget card, described below.

Rove rewrites this file when it updates.

## How to write one

In your reply, write a fenced code block whose language is the card's name, with one JSON object inside (the
widget card takes a short HTML fragment instead):

${fence(`${CARD_FENCE}<kind>`, "{ …the card's data… }")}

- The block is part of your normal reply. Say what it shows in a sentence before or after it; never send a card alone.
- Valid JSON only: double quotes, no comments, no trailing commas. Put the fields in the order listed below, so
  the card fills in while you write.
- The card is drawn as the block arrives. A block that is not valid JSON, or lacks a required field, is shown to the
  owner as a plain code block.
- Use a card when it reads better than a sentence. Three numbers are a sentence, not a chart.

## Where cards are not drawn

Cards are drawn only in this chat. In a message you send through a connector (Lark, WeChat, GitHub, email), in a
file, in a \`rove api\` prompt to another session, or in a notification, write the same content as plain text or a
Markdown table instead. A terminal shows a card's data as a table by itself.

${kinds}
`
}
