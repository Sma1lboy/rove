# Bot faces

A bot's face is a plush character that acts out what the bot is doing, so you can tell from the sidebar whether it needs you.

![The Change look dialog: a purple cloud character, fourteen shapes and a row of colors to pick from](assets/automation/bots-faces.png)

| The face | What it means |
|---|---|
| Dots over its head | Working |
| Wide eyes and a question mark | Waiting for you |
| A blue dot | A reply you have not read |
| A red warning mark | Failed |
| Asleep | Idle for 30 minutes, or out of usage |

## Change a face

Right-click the bot in the sidebar and choose **Change look**. Pick a shape and a color; the rainbow swatch takes any color. The expression comes with them.

A new bot gets a face your other bots do not wear, where possible. The **Rove** bot is always the orange character Nexo.

From a shell:

```bash
rove api bot-look                                   # every shape and color, and what each bot wears
rove api bot-look --id scout --look '{"shape":"cloud","color":"#3ecf8e"}'
rove api bot-create --name Fern --look '{"shape":"droplet","color":"#2fbfa0"}'
```

The new look replaces the old one whole. An open Rove page shows it after a reload.

## Use your own character

Put one image at `~/.rove/bots/<id>/avatar/idle.svg`. PNG, WebP, GIF and JPG work too, up to 512 KB. Rove moves it slightly in each state.

To draw a state yourself, add `working`, `waiting`, `done`, `failed` or `asleep` beside it, for example `avatar/working.svg`. An SVG can carry its own CSS animation.

You can also ask the bot to draw one.

The plush faces are [Bloub](https://github.com/meowsora/bloub) (MIT). When a face changes shape it melts into the new one; in Safari and on iPhone it turns over instead, because Safari paints Bloub's melting frames several times too large.

## See also

- [The Bot panel](BOTS-PANEL.md)
- [Rename, hide, or delete a bot](BOTS-MANAGE.md)
