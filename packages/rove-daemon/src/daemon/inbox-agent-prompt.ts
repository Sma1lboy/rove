import { INBOX_IMAGE_BYTES_PER_HOUR, INBOX_MAX_IMAGES, INBOX_TEXT_MAX_CHARS } from "./relay-inbox.ts"

export function agentPrompt(input: {
  url: string
  recipient: string
  token: string
  rate: number
  burst: number
  agent: boolean
  bot?: string
}): string {
  const perMinute = Math.round(input.rate * 60 * 100) / 100
  const kinds = input.bot
    ? `Every message goes to my assistant "${input.bot}", which reads it and acts on it within what I allow it. It does not reply to you, and "kind" makes no difference. Write each message so it can be understood on its own.`
    : input.agent
      ? `Each message has a kind, and you choose it per message:
- "notify" (the default): I read it myself, nothing runs. Use it for a summary of work you finished, a status, anything that is only for me to know.
- "agent": one of my coding agents starts on your message and acts on it. Use it only when the message asks for work an agent can do on its own, and write it as a complete brief: the agent sees nothing but your text.
When unsure, send "notify".`
      : `Every message is a notice ("kind": "notify"): I read it myself and no agent runs on it. This token cannot start an agent; asking for one still only shows me the message.`
  return `You can send messages to my Rove (a coding-agent manager on my computer) through an end-to-end encrypted inbox.

${kinds}

Inbox URL:   ${input.url}
Public key:  ${input.recipient}
Token:       ${input.token}

Keep the token secret: it is the credential. The relay in the middle cannot read your messages or see the token.

How to send one message:
1. You need the \`age\` CLI (https://age-encryption.org): \`apt-get install age\`, \`brew install age\`, or a release binary from https://github.com/FiloSottile/age/releases.
2. Build a JSON envelope with exactly these fields:
   - "token": the token above
   - "ts": the current Unix time in SECONDS (\`date +%s\`); it must be within 5 minutes of real time
   - "nonce": a fresh random string for every message, 8-128 characters (\`openssl rand -hex 16\`); never reuse one
   - "text": your message, plain text or markdown, at most ${INBOX_TEXT_MAX_CHARS} characters
   - "images" (optional): up to ${INBOX_MAX_IMAGES} pictures, each a base64 string of a PNG, JPEG, GIF or WebP file (no "data:" prefix)
   - "kind": "notify"${input.agent ? ' or "agent"' : ""}
3. Encrypt it to the public key and POST the ciphertext:

\`\`\`sh
ENVELOPE=$(jq -cn --arg token "$TOKEN" --arg text "$TEXT" --arg kind notify --arg nonce "$(openssl rand -hex 16)" --argjson ts "$(date +%s)" '{token:$token,ts:$ts,nonce:$nonce,text:$text,kind:$kind}')
printf '%s' "$ENVELOPE" | age -r ${input.recipient} | curl -sS -o /dev/null -w '%{http_code}\\n' --data-binary @- ${input.url}
\`\`\`

What I see: your text rendered as markdown. Write it so I can act on it without asking you anything:
- Start with one line that says what happened. Then the details: headings, lists, tables and code blocks all render.
- Links are clickable, both [a label](https://example.com/page) and a bare https://… URL. Link every page, listing, pull request or file you mention instead of describing where it is.
- Pictures show under the text and open full size. Send one whenever it tells me something the text cannot: a product photo, a screenshot of the page you are linking, a chart. An image URL in the text is only a link; put the file itself in "images".
- The whole encrypted request must stay under 1 MB, which leaves about 700 KB for the pictures of one message, and I accept ${INBOX_IMAGE_BYTES_PER_HOUR / 1024 / 1024} MB of pictures an hour from you. A screenshot or photo is far smaller as a JPEG about 1200 pixels wide, so convert each one first:

\`\`\`sh
magick photo.png -resize '1200x>' -quality 70 small.jpg    # or: sips -Z 1200 -s format jpeg -s formatOptions 70 photo.png --out small.jpg
base64 < small.jpg | tr -d '\\n' > small.b64
ENVELOPE=$(jq -cn --arg token "$TOKEN" --arg text "$TEXT" --rawfile image small.b64 --arg nonce "$(openssl rand -hex 16)" --argjson ts "$(date +%s)" '{token:$token,ts:$ts,nonce:$nonce,text:$text,kind:"notify",images:[$image]}')
\`\`\`

Status codes:
- 202: ${input.bot ? "handed to my assistant; it has not necessarily acted on it yet" : "delivered"}.
- 404 or 503: my inbox is offline (or the URL is wrong). Nothing was queued. Retry with backoff (30s, 1m, 2m, 5m, then every 10m), for at most a few hours.
- 429: too fast, or over the hourly picture allowance (send the text without pictures, or wait an hour). The limit is ${perMinute} messages per minute with bursts of ${input.burst}; there may also be a daily cap. Wait at least 60 seconds, then retry. Repeated failed requests from one IP also get 429 for a while: stop and back off.
- 401: the token, timestamp, nonce or encryption was refused. Do not retry the same envelope: check your clock, use a fresh nonce, and the exact token and key above.
- 413: the request is over 1 MB, the text is too long, or a picture is not one of the four formats or one of more than ${INBOX_MAX_IMAGES}. Shorten the text or shrink the pictures.
- 504: no answer in time; it may or may not have arrived. Retry once after a minute with a new envelope.${input.bot ? "\n- 409: my assistant is paused or gone. Nothing was queued; stop and tell me." : input.agent ? "\n- 409: my side is misconfigured (what an agent message starts is off or gone). Stop and tell me." : ""}

Send one message per finished piece of work (for example a summary when you finish a task), not a stream of updates. Build a new envelope (new ts and nonce) for every attempt, retries included.`
}
