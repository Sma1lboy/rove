# Bots on Magpie

Run a bot on any chat model you have in [Magpie](https://usemagpie.ai), and keep Claude Code's tools and permissions.

![Claude Code stays around the bot with its tools, permissions, transcript and resume, while the model underneath switches from Claude to one from the Magpie gateway on this computer](assets/automation/bots-magpie.svg)

Magpie must be installed and running on this computer.

1. Open **Mods** and turn on **Magpie**, or run `rove mod install magpie`.
2. Open the bot's chat and click the engine icon in the message box.
3. Choose **Magpie**, then a model. The list is searchable.

Only that bot changes. Your sessions and other bots stay as they are.

## What changes and what stays

| | On Magpie |
|---|---|
| Tools, permissions, "ask before it acts" | Same as Claude |
| Resume and transcript | Same as Claude |
| Model | The one you picked, for background calls too |
| Where requests go | Only to Magpie on this computer |
| Your Claude sign-in and keys | Not passed to the bot |

## Switch back and forth

Moving a bot between Claude and Magpie works like any [engine switch](BOTS-ENGINES.md#switch-engine-model-or-reset-chat). The new side gets a summary of the recent chat. Going back resumes the conversation that side had.

Changing from one Magpie model to another keeps the conversation and asks nothing.

## If Magpie is not running

The bot's turn ends and says why. It never falls back to Claude or to another model. Start Magpie and send the message again.

## See also

- [Headless engines and endpoints](BOTS-ENGINES.md)
- [Quota across accounts](ENGINES-QUOTA.md): Magpie accounts in the quota list
