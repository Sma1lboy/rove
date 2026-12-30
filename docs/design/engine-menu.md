# The engine menu in rove-web

Status: the owner chose the list layout and the lowercase `default` in December 2026.

`EngineMenu` (`packages/rove-web/src/engine-pick/engine-menu.tsx`) is the one menu for choosing an engine, a model and
an effort. A new place that needs the choice opens this menu; it does not lay the options out in its own form.

## Layout

| Part | Rule |
| --- | --- |
| Engines | One per row: icon left, name, check on the right for the current one. What stops an engine from starting ("Sign in first") sits at the end of its row |
| Model, then Effort | Two rows under a line: name left, current value and `›` right. Each opens its own list, one value per row, with a way back |
| Missing settings | An engine without effort levels has no Effort row. One that takes no model has no Model row |
| Long model lists | A search field appears above 8 models. Below that, "Type a model ID…" is the last row |
| A running session or bot | A press on a model or an effort of its own engine applies it: no button, note or toast. A model closes the menu, an effort goes back to the first level. Only a failure says something |
| Hand-off to another engine | Its note and button are at the foot of the first level, once another engine is picked |
| Dialogs and forms | One button that shows the current choice and opens the menu |
| Bot chat | Max mode and Earlier conversations follow the settings rows |
| Phone | The same lists in a bottom sheet |

## How values are written

| Text | Written | Example |
| --- | --- | --- |
| Effort level | Exactly as the engine spells it. Never capitalised, translated or renamed | `low`, `xhigh`, `max` |
| Model | The label its engine gives; without one, a Claude ID gets its product name and any other ID stays as it is | `Opus 5.6`, `gpt-6-astra` |
| Nothing chosen | `default`, lowercase, in every list, row and button. Not "Default" or "Engine default". Chinese: 默认 | `default` |
| A default whose real value is known | `default`, then the value | `default · gpt-6-astra` |
| Engine name | The product's own name | `Claude`, `Codex` |
| Row names, headings and actions | Sentence case, because they are our words, not values | `Model`, `Compare engines` |
| A whole choice on one line | Engine, model, effort, joined with ` · `. A button drops a part left at default; a tooltip may spell it out (`Claude · default`) | `Codex · gpt-6-astra · high` |
