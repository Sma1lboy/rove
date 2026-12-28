# Choose which bot answers

Lark and WeChat each belong to one bot. The **Connectors** switches in the [Bot panel](BOTS-PANEL.md) decide which one, and whether the bot may use GitHub.

![A dialog asks Move WeChat to Alfred, and says WeChat messages go to Yuzu now and will go to Alfred after this](assets/automation/bots-connector-move.png)

## WeChat and Lark

1. Open the bot that should answer, and click **Bot** in its top bar.
2. Under **Connectors**, turn on **Lark** or **WeChat**.
3. If another bot has it, confirm the move. That bot stops getting those messages.

The line under the name says where messages go now: **Comes here**, or **Goes to Yuzu**.

**With the switch off everywhere, nobody answers.** Messages sent there are not handled. The sender is told so, and you get one notice.

**Connectors → Lark → Answered by** and **Connectors → WeChat → Answered by** do the same.

## GitHub

GitHub is not tied to one bot, so its switch can be on for several. **Turning it off is an instruction, not a lock:** the bot is told to stop using GitHub, and the account stays signed in on your computer.

## See also

- [Lark](LARK.md) and [WeChat](WEIXIN.md): connect the app first
- [The Bot panel](BOTS-PANEL.md)
