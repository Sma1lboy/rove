---
"@sma1lboy/rove": patch
---

[web][cli][daemon] External messages are now called Webhooks (外部事件 in Chinese), and a channel can take a webhook. Pick **Receives → GitHub webhook** or **JSON link** under **New channel**, or `rove inbox token add --webhook github|json`, and paste the URL (and for GitHub the secret Rove makes) into the other app. No token or key to copy. GitHub deliveries must be signed; a JSON link is a private URL. Neither is end-to-end encrypted, and a webhook never starts an agent. `rove inbox token webhook <id> rotate|off` changes or stops it. Encrypted tokens and senders already running work as before.
