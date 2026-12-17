# iPhone widgets

A mod can draw a Home Screen or Lock Screen widget on your iPhone or Android phone. The content can have nothing to do with Rove: a checklist, a birthday, the plants that need water. A mod may be only a widget, with no page, pane or session.

You write three files. `rove-mod.toml` declares the widget, a command prints its data, and `layout.json` says how each size looks. The command runs on your computer. The phone only receives the fields you allowed and the layout.

## Try the to-do example

```bash
rove mod link packages/rove-mod-sdk/examples/todo
mkdir -p ~/.rove/mods/examples.todo/state
printf -- '- [ ] Pick up the parcel\n- [x] Take out the bins\n' > ~/.rove/mods/examples.todo/state/todo.md
rove mod widget examples.todo.today
```

The last command runs the widget once, checks its layout and its output, and prints the values. When something is wrong it names the file and the place.

More to copy from, all in `packages/rove-mod-sdk/examples`:

| Example | Draws |
|---|---|
| `todo` | A ring with what is left, beside the checklist |
| `next-meeting` | When it starts, what to bring and where it is, from a calendar file |
| `scoreboard` | Wins and losses on two solid panels |
| `signups` | This week's count against the same moment last week |
| `unread-mail` | Who wrote, with the subject under each name |
| `team-messages` | Messages that wait for your reply, up to four in `large` |
| `launch` | Days left, one dot per day, and the open tasks |
| `days-left` | A countdown with a setting for its date |

`node packages/rove-mod-sdk/examples/widget-samples.mjs` fills all but the last with made-up data, so they draw something at once. It leaves files that are already there alone.

To see it drawn, run `rove --web` and open Mods → Installed → ⋯ → iPhone widget. The preview follows your edits to the list, the layout and the script.

## Declare it

```toml
[[widgets]]
id = "today"
title = "My to-do"                # the name in the iPhone's widget list
command = ["node", "read-todo.mjs"]
layout = "layout.json"
watch = ["todo.md"]
max_age_minutes = 60

[widgets.fields]
done = { type = "number", visibility = "lock" }
total = { type = "number", visibility = "lock" }
items = { type = "list", visibility = "ask", label = "to-do titles" }
```

| Key | Meaning |
|---|---|
| `command` | Direct argv in the mod folder, any language. Prints one JSON object and exits. Stopped after 10 s, or `timeout_ms`. |
| `watch` | Up to 8 files. A change runs the command again. A plain path is in `ROVE_MOD_STATE_DIR`; `~/…` and absolute paths work too. |
| `every_minutes` | Also run on a timer, 5 to 1440. For data from the network. |
| `max_age_minutes` | 5 to 10080, default 60. Past this the phone says the data is old instead of showing it. |
| `fields` | Up to 12 fields, each `number`, `text`, `list` or `date`. |

`visibility` decides where a field may appear:

| Value | Where |
|---|---|
| `lock` | Home Screen, and the Lock Screen if you turn that on. Numbers and dates only. |
| `home` | Home Screen. The default for numbers and dates. |
| `ask` | Home Screen, after you allow that field by name. The default for text and lists. |

## Print the data

Print every declared field and nothing else, in at most 4 KB:

```json
{ "done": 2, "total": 5, "items": ["Pick up the parcel", "Water the mint"] }
```

A `date` is `"2027-05-01"` or an ISO time. A row of a `list` is a string, or `{ "text": "QA", "note": "To do" }` for one with a note beside it. Text over 48 characters is cut, and a list keeps its first 8 rows. Anything else that does not match is refused, and the phone keeps the last good result.

Exit non-zero when you could not read the source. "The file is missing" and "nothing to do" must not look the same: only the second is 0. What you write to stderr shows in `rove mod log <id>`, which never records the values.

## Lay it out

`layout.json` has one layout per size: `small`, `medium` and `large` for the Home Screen, and `lock` for the Lock Screen rectangle. It needs `small` or `medium`. A larger size you leave out shows the next smaller one.

```json
{
  "small": {
    "type": "stack",
    "children": [
      { "type": "text", "text": "My to-do", "bold": true },
      { "type": "progress", "value": "done", "max": "total" }
    ]
  },
  "lock": { "type": "metric", "value": "done", "unit": "done" },
  "empty": { "when": "items", "small": { "type": "text", "text": "All done for today" } }
}
```

| Piece | Keys |
|---|---|
| `stack` | `children`, `direction` (`column`, `row`), `gap` (0 to 3), `align` (`start`, `center`, `end`), `fill` (`soft`, `solid`) for a panel behind it |
| `spacer`, `divider` | none |
| `text` | `text` (fixed words) or `value` (a `text` field), `bold`, `lines` (1 or 2) |
| `metric` | `value` (a `number` field), `unit` |
| `symbol` | `name`: `check`, `star`, `heart`, `bell`, `calendar`, `clock`, `drop`, `leaf`, `flame`, `run`, `book`, `cart`, `gift`, `mail`, `chat`, `pin`, `trophy` |
| `date` | `value` (a `date` field), `style` (`date`, `time`, `relative`, `days`), `unit` with `days` |
| `list` | `value` (a `list` field), `max` (1 to 3, in `large` to 8), `marker` (`dot`, `circle`, `none`), `note` (`below`, `end`), `lines` (1 or 2) |
| `progress` | `value`, `max` (a field or a number), `shape` (`bar`, `ring`, `dots`), `label` and `unit` inside a ring. `dots` draws one per unit of `max`, up to 42 |

`text`, `metric`, `symbol` and `date` also take `size` (`small`, `body`, `title`, `large`) and `tone` (`accent`, `muted`, `success`, `warning`, `error`). `progress` takes `tone`.

- A size holds at most 24 pieces, 4 levels deep. `lock` holds 2 lines, with no rings or dots.
- In a row with a panel, every stack is as wide as the panel.
- `empty` replaces a size while its `when` field is 0 or empty.
- A piece whose field is not allowed is left out, so each size needs something that shows without the `ask` fields.
- Rove adds the sync time under every widget and draws the out-of-date state itself.

### Your own colours

Without colours a widget follows the phone's light or dark theme. To give it its own, add three to the top of `layout.json`:

```json
{ "colors": { "background": "#1a3fc4", "text": "#ffffff", "accent": "#ffd54a" } }
```

They stay the same in light and dark. Text and accent have to stand out from the background, and Rove refuses a pair that is too close, with the number. The only tones left are `accent` and `muted`. A `solid` panel swaps text and background, so it needs colours. The Lock Screen and a tinted Home Screen draw everything in one colour of their own.

A widget draws and opens; it has no buttons, pictures or fonts of its own.

## Put it on your iPhone

1. Pair the phone with this computer ([iOS client](IOS.md)).
2. In the Rove app, open Settings → Widgets and turn on **Sync to this iPhone** for the widget. The fields marked `ask` and the Lock Screen have their own switches.
3. Touch and hold the Home Screen → Edit → Add Widget → Rove → **From your mods**. For the Lock Screen, customize it and add the Rove rectangle.
4. With more than one, touch and hold the widget → Edit Widget to pick which one it shows.

The phone gets new data while the Rove app is open. After that the widget keeps the last content with its sync time, counts `days` down on its own, and past `max_age_minutes` says the data is out of date. Tapping it opens its switches.

## Put it on your Android phone

1. Pair the phone with this computer ([Android client](ANDROID.md)).
2. In the Rove app, open Settings → Widgets and turn on the sync switch for the widget. It says "iPhone" on Android too.
3. Touch and hold the Home screen → **Widgets** → **Rove** → **From your mods**, then pick which one it shows. **From your mods, two lines** is the small Lock screen layout; phones without Lock screen widgets can put it on the Home screen.

## What leaves your computer

You choose per phone: whether it keeps the widget, each `ask` field, and the Lock Screen. A field you did not allow is never sent. The rest travels over the connection Rove already uses for that phone.

- The command runs only while a phone that keeps the widget is connected, or while somebody has the preview open.
- If an update changes `command`, `watch` or the fields that need no asking, syncing stops until you turn it on again.
- Turning the switch off or removing the mod takes the content off the phone the next time it connects. Forgetting the computer in the app takes it off at once.
- Choices are stored in `~/.rove/bridge/widgets.json`, without any of the values.

## See also

- [Writing mods](MOD-AUTHORING.md)
- [Manifest and environment](MOD-MANIFEST.md)
