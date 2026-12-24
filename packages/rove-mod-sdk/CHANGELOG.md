# @sma1lboy/rove-mod-sdk

## 0.1.15

### Patch Changes

- [#4075](https://github.com/Sma1lboy/rove/pull/4075) [`6079cc8`](https://github.com/Sma1lboy/rove/commit/6079cc8f7ddc981644bffd3ac778a169e4df9b00) **cli** On Windows, a mod can call back into Rove when Rove was installed with npm, and a new space's `data.mjs` runs there too. — [@Sma1lboy](https://github.com/Sma1lboy)

## 0.1.14

### Patch Changes

- [#3604](https://github.com/Sma1lboy/rove/pull/3604) [`2176724`](https://github.com/Sma1lboy/rove/commit/217672438ae8ca8a1f5af570a6947a06cdbd5ecf) **cli** A mod can now declare an iPhone widget under `[[widgets]]`: a command that prints its data and one layout per size. `rove mod widget <mod-id.widget-id>` runs it once and says exactly what is wrong. Two examples, a to-do list and a countdown, ship with the SDK. Showing it on a phone comes with the next iPhone app. — [@Sma1lboy](https://github.com/Sma1lboy)

- [#3612](https://github.com/Sma1lboy/rove/pull/3612) [`49e65eb`](https://github.com/Sma1lboy/rove/commit/49e65ebc507fa0c12bb0d9104e8da13b71b9581d) **ios · web** A mod's iPhone widget can have its own colours, a large size, panels, dots that count days, longer lists and a note beside each row. Six more examples to copy: next meeting, scoreboard, signups, unread mail, team messages and launch countdown. — [@Sma1lboy](https://github.com/Sma1lboy)

## 0.1.13

### Patch Changes

- [#3257](https://github.com/Sma1lboy/rove/pull/3257) [`9b1c2a2`](https://github.com/Sma1lboy/rove/commit/9b1c2a2cb018b378b47b11500cdc9ea59d7dc6e1) **web · tui · daemon** Mods can offer popup menus with checked choices, disabled options and a custom text field without shifting the board. — [@Sma1lboy](https://github.com/Sma1lboy)
