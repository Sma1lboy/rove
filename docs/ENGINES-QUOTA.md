# Quota across accounts

The bar at the bottom of the sidebar shows how much of your plan is used on the current session's engine, and when it resets.

![Three Claude accounts, the engine's own sign-in, a work profile and a Magpie account, listed with their five-hour and seven-day windows; the sidebar slot shows the tightest window of the account in use](assets/sessions/engine-quota.svg)

Click the bar to see every account Rove can read, for every engine:

- the account the engine is signed in to
- each [profile](ENGINES-PROFILES.md)'s account
- the accounts in [Magpie](https://usemagpie.ai), when it runs on this computer

The bar shows the window closest to its limit. With no session selected, it shows the first engine that has a reading.

The same list is on the **Usage** page in the browser and under **Settings → General** in the TUI.

## Accounts in Magpie

If an engine sends its requests through Magpie, the bar shows the pool's best account and says it runs through Magpie. If not, your own sign-in stays in the bar and the pool is listed below it.

| You see | It means |
|---|---|
| **old reading** | More than a day old, or Magpie is not running |
| **couldn't read** | Magpie could not read this account, or has not read it since its window restarted. Refresh it there |

A window that restarted and has not been read since shows no number. The account's other windows still show.

Rove reads the plan, the usage and the reset times. It never reads Magpie's credentials.

Accounts that report only a balance are not shown yet.

## Turn the Claude check off

Run `rove config` and set `"usage.claudeQuota": false`. Rove then stops asking Anthropic for your usage. It also stops resuming Claude sessions by itself when a limit resets.

## See also

- [Token use and cost](ENGINES-USAGE.md)
- [Automatic handoff](ENGINES-HANDOFF.md): switch engines when one runs out
