# Change a running session

Switch the model or effort of a conversation without losing it.

![The engine menu above the message box: Claude selected, with a Model row set to default and an Effort row set to high](assets/sessions/engine-change.png)

1. Click the engine button in the message box, or right-click the session and choose **Change engine**.
2. Open **Model** or **Effort** and pick one. That is all: there is nothing to confirm.

In the TUI, right-click the session, choose **Change engine**, and press `enter` on your choice.

## When it takes effect

| The engine is | The new choice is used |
|---|---|
| Idle | Within a few seconds |
| Answering | From the next answer. To use it sooner, press **Stop** |
| Running commands in the background, such as a dev server | Once those commands end. Until then the old choice answers your messages |
| Holding text you typed in the terminal and did not send | Once you send or clear that text. Messages wait too |
| Not running | When it next starts |

Otherwise, messages you send after picking go to the new choice. If you pick several times, the last one counts.

While the switch waits for commands or typed text, the queue above the message box says so. Remove that row to keep the old choice. Rove can read unsent terminal text in Claude Code, Codex and Antigravity; in other engines it is lost.

If the new choice does not work, the old one comes back and a message says so.

## Pick another engine

One engine cannot open another's conversation. Picking a different one starts a new conversation with a handoff you can edit first. In the TUI, it applies when the session next opens. Bots switch [in place](BOTS-ENGINES.md#switch-engine-model-or-reset-chat).

## From a shell

```bash
rove api tab-engine --task-id ID --tab tab-1 --effort high
```

`--when now` stops the running answer. `--when idle` refuses while the engine is answering.

## See also

- [Model and reasoning effort](ENGINES-EFFORT.md)
- [Automatic handoff](ENGINES-HANDOFF.md): continue on another engine at a limit
