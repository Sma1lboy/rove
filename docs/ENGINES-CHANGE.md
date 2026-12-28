# Change a running session

Switch the model or effort of a conversation without losing it. The engine restarts and opens the same conversation again.

![The engine menu above the message box: Claude selected, effort set to high, and an Apply and restart button with the note that the conversation stays](assets/sessions/engine-change.png)

1. Click the engine button in the message box, or right-click the session and choose **Change engine**.
2. Pick a model and an effort.
3. Click **Apply and restart**.

In the TUI, right-click the session and choose **Change engine**.

## While the engine is answering

| Button | What happens |
|---|---|
| **Restart after this answer** | Waits first in the queue. Remove it there to cancel |
| **Restart now** | Asks, then stops the answer where it is |

Queued messages go out after the restart. The restart also waits for commands the session is still running.

Text you typed in the terminal and did not send is kept where Rove can read the engine's input box. Where it cannot, the menu says the text is lost.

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
