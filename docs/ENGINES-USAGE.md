# Token use and cost

The Usage page shows how many tokens your agents used, an estimate of what that costs, and what each merged session cost you.

![The Stats view of the Usage page: tokens, estimated cost and active days for the last 42 days, a daily heat map, the token mix, and use per engine and per day](assets/clients/web-usage-stats.png)

In the browser, click the quota bar at the bottom of the sidebar, then **Open usage**. You can also type "usage" in the command palette.

**All costs are estimates at public list prices.** They are not your bill. On a subscription you pay the plan price instead.

## Two views

| View | Covers | Shows |
|---|---|---|
| **Receipt** | Rove sessions, last 14 days | Tokens per day, model and session, and quota |
| **Stats** | Every engine log on this computer, last 42 days | Tokens, cost, active days, use per engine |

Stats reads the logs of Claude Code, Codex, OpenCode, Pi and OMP, including work you did outside Rove. It opens only in a browser on the same computer, not through a tunnel or the relay.

## Cost per merged session

This section of the Receipt adds up everything your finished sessions spent and divides it by the number that merged. Sessions you closed or gave up count too, so the figure goes up when work is thrown away.

The same numbers from a shell:

```bash
rove api digest --since-days 14 --pretty
```

Add `--repo "$PWD"` for one repository. Sessions still count after you delete them.

## What is left out

- Models without a known price are listed as unpriced. They are not counted as free.
- The Receipt covers Claude Code and Codex turns. Engines Rove cannot measure are named at the bottom.

## See also

- [Quota across accounts](ENGINES-QUOTA.md)
- [Read verbs](API-READ.md): every field of `digest` and `agent-turns`
