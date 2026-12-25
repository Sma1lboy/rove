# Cards in the chat

A bot can answer with a card instead of a wall of text: a chart, a list of steps, a draft to send. Ask in plain words ("show me that as a chart"), or the bot picks one when it reads better.

![The bot writes a fenced rove-chart block of JSON rows on the left, and Rove draws it as a bar chart of builds per day on the right while the reply is still streaming; the other five cards are steps, draft, location, diagram and widget](assets/automation/bots-cards.svg)

## The six cards

| Card | What you get |
|---|---|
| Chart | A line or bar chart, with a switch to a table |
| Steps | One step at a time with **Back** and **Next**, or all at once |
| Draft | Up to three versions of text to send, with **Copy** |
| Location | A request to know where you are |
| Diagram | Layers from top to bottom, with an arrow between them |
| Widget | A small calculator: sliders, inputs, and a result that follows them |

Cards draw in the web, desktop, and phone chat, and start drawing while the bot is still writing. A terminal prints a card as plain Markdown (a table for charts, lists or quoted text for the others). Through Lark or WeChat the bot sends plain text instead. If Rove cannot read the bot's data, you see the block the bot wrote, with a line saying so.

## Send a draft

**Send via … to …** appears on a draft only when the connector the bot named is connected and [switched on for that bot](BOTS-PANEL.md#per-bot-connector-switches). For Lark and WeChat, the chat app must also be connected to that bot.

Pressing **Send via … to …** posts a message in the chat asking the bot to send that version. Nothing goes out before you press it, and the bot reports in the chat whether it went out.

## Share your location

**A bot cannot read your location by itself.** When your request depends on where you are (something nearby, the weather, your time zone), it shows a location card and waits.

- **Allow**: the page reads your position once and sends it to the bot as a message from you. The message holds latitude and longitude rounded to about 100 m, the accuracy, and your time zone. Rove stores the location nowhere else.
- **Don't allow**, or a browser that refuses: the bot is told and carries on without it.
- Every request asks again. There is no "always allow".

The card needs a page on https or `localhost`. In a terminal, Lark, or WeChat it cannot be pressed, and you get one line saying to allow it in Rove's web page or app.

## Widgets are sandboxed

A widget is the one card where the bot writes more than data. It runs in a sandboxed frame with no access to the page around it, your cookies, storage, or the network. Its button sends nothing into the chat until you press it.

## How a bot writes a card

The bot writes a fenced block named after the card, holding one JSON object (except `rove-widget`, which holds a short HTML fragment and `<script>`). Rove draws it.

````text
```rove-chart
{ "title": "Builds this week", "type": "bar", "x": "day",
  "rows": [{ "day": "Mon", "builds": 12, "failures": 2 }] }
```
````

The block names are `rove-chart`, `rove-steps`, `rove-draft`, `rove-location`, `rove-diagram`, and `rove-widget`. Every bot learns the format from the `chat-cards` skill in its home, which Rove rewrites when it updates.

## See also

- [Bots](BOTS.md)
- [Web sidebar, faces, and Bot panel](BOTS-PANEL.md): question cards and connector switches
